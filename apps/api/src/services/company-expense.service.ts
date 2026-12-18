import {
  type CompanyExpenseDto,
  type CompanyExpenseSummaryDto,
  type CompanyExpenseSummaryQuery,
  type CompanyExpenseSuppliersDto,
  type CompanyExpenseWriteRequest,
  type DeleteCompanyExpenseResult,
  type ListCompanyExpensesQuery,
} from '@rental-admin/shared';

import { assertDocumentHasNoAllocations } from '../utils/settled-document';
import { assertAfterOpeningCutover } from '../utils/opening-cutover';
import { prisma } from '../config/prisma';
import { badRequest, conflict, notFound } from '../utils/app-error';
import { toCompanyExpenseDto, type CompanyExpenseRecord } from '../utils/company-expense-mapper';
import { logger } from '../utils/logger';
import { requireOrganizationId } from '../utils/tenant-context';
import { recordAuditEvent } from './audit.service';
import { findSupplierIdByName, listSupplierNames, mergeSupplierNames } from './supplier.service';
import { deleteOperationalPosting } from './finance-posting.service';
import { repostInvoiceCoveredSource } from './finance-reconciliation.service';
import { assertVatPeriodsOpen, expenseVatEffect } from './vat-period-lock.service';

const parseDate = (isoDate: string): Date => new Date(`${isoDate}T00:00:00.000Z`);

const companyExpenseInclude = {
  vehicle: { select: { id: true, make: true, model: true, licensePlate: true } },
} as const;

const assertVehicleExists = async (vehicleId: string | null): Promise<void> => {
  if (!vehicleId) {
    return;
  }

  const vehicle = await prisma.vehicle.findUnique({
    where: { id: vehicleId },
    select: { id: true },
  });

  if (!vehicle) {
    throw badRequest('Izabrano vozilo ne postoji.');
  }
};

const toWriteData = async (input: CompanyExpenseWriteRequest) => {
  const supplierId = await findSupplierIdByName(input.supplier);
  await assertAfterOpeningCutover(prisma, {
    supplierId,
    occurredAt: parseDate(input.issuedAt),
    paymentMethod: input.paymentMethod,
  });
  return {
    issuedAt: parseDate(input.issuedAt),
    supplyDate: parseDate(input.supplyDate),
    paidAt: null,
    invoiceNumber: input.invoiceNumber,
    dueDate: input.dueDate ? parseDate(input.dueDate) : null,
    supplier: input.supplier,
    supplierId,
    description: input.description,
    amount: input.amountWithVat,
    amountWithoutVat: input.amountWithoutVat,
    vatAmount: input.vatAmount,
    amountWithVat: input.amountWithVat,
    paymentMethod: input.paymentMethod,
    scope: input.scope,
    vehicleId: input.vehicleId,
    odometerKm: input.odometerKm,
  };
};

/**
 * The same supplier's invoice number twice in one year is the same bill entered again (a supplier
 * may restart numbering each year, so other years do not count). Comparison ignores case and
 * spaces at the ends; a bill without a number is never checked.
 */
const assertNotDuplicateInvoice = async (
  input: Pick<CompanyExpenseWriteRequest, 'invoiceNumber' | 'supplier' | 'issuedAt'>,
  exceptId?: string,
): Promise<void> => {
  const invoiceNumber = input.invoiceNumber?.trim();
  if (!invoiceNumber) return;

  const supplierId = await findSupplierIdByName(input.supplier);
  const year = input.issuedAt.slice(0, 4);
  const duplicate = await prisma.companyExpense.findFirst({
    where: {
      ...(exceptId ? { id: { not: exceptId } } : {}),
      invoiceNumber: { equals: invoiceNumber, mode: 'insensitive' },
      issuedAt: { gte: parseDate(`${year}-01-01`), lte: parseDate(`${year}-12-31`) },
      ...(supplierId
        ? { supplierId }
        : { supplier: { equals: input.supplier.trim(), mode: 'insensitive' } }),
    },
    select: { issuedAt: true, supplier: true },
  });

  if (duplicate) {
    throw conflict(
      `Račun broj ${invoiceNumber} dobavljača ${duplicate.supplier} je već unet (datum računa ${duplicate.issuedAt.toISOString().slice(0, 10)}).`,
    );
  }
};

const expensePeriodWhere = (query: ListCompanyExpensesQuery | CompanyExpenseSummaryQuery) => {
  if (!query.from && !query.to) {
    return {};
  }

  const range = {
    ...(query.from ? { gte: parseDate(query.from) } : {}),
    ...(query.to ? { lte: parseDate(query.to) } : {}),
  };

  // Older bills without a supply date are counted on their invoice date, as in the VAT report.
  return query.dateField === 'supplyDate'
    ? { OR: [{ supplyDate: range }, { supplyDate: null, issuedAt: range }] }
    : { issuedAt: range };
};

/**
 * An amount as people type it: "185.000,00", "185000", "185000.50". Null when the text is not a
 * number. Without decimals it matches the whole dinar.
 */
export const parseSearchAmount = (text: string): { gte: number; lt: number } | null => {
  const compact = text.replace(/\s|rsd|din\.?/giu, '');

  if (!/^\d[\d.,]*$/u.test(compact)) {
    return null;
  }

  // A comma is the decimal mark; dots before it (or dots followed by three digits) group thousands.
  const normalized = compact.includes(',')
    ? compact.replace(/\./gu, '').replace(',', '.')
    : /^\d{1,3}(\.\d{3})+$/u.test(compact)
      ? compact.replace(/\./gu, '')
      : compact;
  const value = Number(normalized);

  if (!Number.isFinite(value)) {
    return null;
  }

  return normalized.includes('.')
    ? { gte: value - 0.005, lt: value + 0.005 }
    : { gte: value, lt: value + 1 };
};

const expenseSearchWhere = (search: string | undefined) => {
  if (!search) {
    return [];
  }

  const amount = parseSearchAmount(search);

  return [
    {
      OR: [
        { supplier: { contains: search, mode: 'insensitive' as const } },
        { description: { contains: search, mode: 'insensitive' as const } },
        { invoiceNumber: { contains: search, mode: 'insensitive' as const } },
        ...(amount ? [{ amountWithVat: amount }, { amountWithoutVat: amount }] : []),
      ],
    },
  ];
};

const expenseListWhere = (query: ListCompanyExpensesQuery | CompanyExpenseSummaryQuery) => ({
  ...(query.vehicleId ? { vehicleId: query.vehicleId } : {}),
  ...(query.commonOnly ? { scope: 'COMMON' as const } : {}),
  ...(query.scope ? { scope: query.scope } : {}),
  ...(query.supplier
    ? { supplier: { contains: query.supplier, mode: 'insensitive' as const } }
    : {}),
  ...(query.paymentMethod ? { paymentMethod: query.paymentMethod } : {}),
  ...(query.missingSupplyDate ? { supplyDate: null } : {}),
  ...expensePeriodWhere(query),
  // In AND, so it does not clash with the period's own OR.
  AND: expenseSearchWhere(query.search),
});

const bumpVehicleMileage = async (
  vehicleId: string | null,
  odometerKm: number | null,
): Promise<void> => {
  if (!vehicleId || odometerKm === null) {
    return;
  }

  await prisma.vehicle.updateMany({
    where: { id: vehicleId, currentMileage: { lt: odometerKm } },
    data: { currentMileage: odometerKm },
  });
};

export const listCompanyExpenses = async (
  query: ListCompanyExpensesQuery,
): Promise<CompanyExpenseDto[]> => {
  await assertVehicleExists(query.vehicleId ?? null);

  const records = await prisma.companyExpense.findMany({
    where: expenseListWhere(query),
    include: companyExpenseInclude,
    orderBy:
      query.sortBy === 'supplyDate'
        ? [
            { supplyDate: { sort: query.sortOrder, nulls: 'last' as const } },
            { issuedAt: query.sortOrder },
            { createdAt: query.sortOrder },
          ]
        : [{ [query.sortBy]: query.sortOrder }, { createdAt: query.sortOrder }],
  });

  return records.map((record: CompanyExpenseRecord) => toCompanyExpenseDto(record));
};

export const getCompanyExpense = async (
  expenseId: string,
  vehicleId?: string,
): Promise<CompanyExpenseDto> => {
  const record = await prisma.companyExpense.findFirst({
    where: { id: expenseId, ...(vehicleId ? { vehicleId } : {}) },
    include: companyExpenseInclude,
  });

  if (!record) {
    throw notFound('Trošak nije pronađen.');
  }

  return toCompanyExpenseDto(record);
};

export const createCompanyExpense = async (
  input: CompanyExpenseWriteRequest,
  /** The incoming SEF invoice the expense is made from, if any, with its status. */
  source: {
    sefPurchaseInvoiceId: string;
    sefPurchaseStatus: string;
    /** A vehicle bill for the whole fleet ("Sva vozila"). */
    allVehicles?: boolean;
  } | null = null,
): Promise<CompanyExpenseDto> => {
  await assertNotDuplicateInvoice(input);
  await assertVatPeriodsOpen([{ before: null, after: expenseVatEffect(input) }]);
  await assertVehicleExists(input.vehicleId);

  const record = await prisma.companyExpense.create({
    data: {
      ...(await toWriteData(input)),
      organizationId: requireOrganizationId(),
      sefPurchaseInvoiceId: source?.sefPurchaseInvoiceId ?? null,
      sefPurchaseStatus: source?.sefPurchaseStatus ?? null,
      sefStatusCheckedAt: source ? new Date() : null,
      allVehicles: source?.allVehicles ?? false,
    },
    include: companyExpenseInclude,
  });

  await bumpVehicleMileage(input.vehicleId, input.odometerKm);

  logger.info('Company expense created', { expenseId: record.id, vehicleId: record.vehicleId });
  await recordAuditEvent({
    action: 'EXPENSE_CREATED',
    entityType: 'CompanyExpense',
    entityId: record.id,
    metadata: {
      amount: record.amount,
      vehicleId: record.vehicleId,
      ...(source ? { sefPurchaseInvoiceId: source.sefPurchaseInvoiceId } : {}),
    },
  });

  return toCompanyExpenseDto(record);
};

export const updateCompanyExpense = async (
  expenseId: string,
  input: CompanyExpenseWriteRequest,
): Promise<CompanyExpenseDto> => {
  const existing = await prisma.companyExpense.findUnique({ where: { id: expenseId } });

  if (!existing) {
    throw notFound('Trošak nije pronađen.');
  }
  await assertDocumentHasNoAllocations([{ targetType: 'COMPANY_EXPENSE', targetId: expenseId }]);

  // Only a changed number or supplier is checked, so editing an old duplicate pair stays possible.
  if (
    (input.invoiceNumber ?? '').trim().toLowerCase() !==
      (existing.invoiceNumber ?? '').trim().toLowerCase() ||
    input.supplier.trim().toLowerCase() !== existing.supplier.trim().toLowerCase() ||
    input.issuedAt.slice(0, 4) !== existing.issuedAt.toISOString().slice(0, 4)
  ) {
    await assertNotDuplicateInvoice(input, expenseId);
  }
  await assertVatPeriodsOpen([
    { before: expenseVatEffect(existing), after: expenseVatEffect(input) },
  ]);
  await assertVehicleExists(input.vehicleId);

  const record = await prisma.companyExpense.update({
    where: { id: expenseId },
    data: await toWriteData(input),
    include: companyExpenseInclude,
  });

  await bumpVehicleMileage(input.vehicleId, input.odometerKm);
  await deleteOperationalPosting('COMPANY_EXPENSE', expenseId, { includeSettled: true });

  logger.info('Company expense updated', { expenseId, vehicleId: record.vehicleId });

  return toCompanyExpenseDto(record);
};

export const deleteCompanyExpense = async (
  expenseId: string,
): Promise<DeleteCompanyExpenseResult> => {
  const existing = await prisma.companyExpense.findUnique({ where: { id: expenseId } });

  if (!existing) {
    throw notFound('Trošak nije pronađen.');
  }
  await assertDocumentHasNoAllocations([{ targetType: 'COMPANY_EXPENSE', targetId: expenseId }]);
  await assertVatPeriodsOpen([{ before: expenseVatEffect(existing), after: null }]);

  await deleteOperationalPosting('COMPANY_EXPENSE', expenseId, { includeSettled: true });
  await prisma.companyExpense.delete({ where: { id: expenseId } });
  // The invoice stood for this fuel/maintenance row; without it the row is the expense again.
  if (existing.operationalSourceType && existing.operationalSourceId) {
    await repostInvoiceCoveredSource(existing.operationalSourceType, existing.operationalSourceId);
  }
  logger.info('Company expense deleted', { expenseId, vehicleId: existing.vehicleId });
  await recordAuditEvent({
    action: 'EXPENSE_DELETED',
    entityType: 'CompanyExpense',
    entityId: expenseId,
    metadata: { amount: existing.amount, vehicleId: existing.vehicleId },
  });

  return { id: expenseId, deleted: true };
};

export const listVehicleCompanyExpenses = async (
  vehicleId: string,
  query: ListCompanyExpensesQuery,
): Promise<CompanyExpenseDto[]> => {
  await assertVehicleExists(vehicleId);

  return listCompanyExpenses({ ...query, vehicleId, scope: undefined, commonOnly: undefined });
};

export const getCompanyExpenseSummary = async (
  query: CompanyExpenseSummaryQuery,
): Promise<CompanyExpenseSummaryDto> => {
  await assertVehicleExists(query.vehicleId ?? null);

  const records = await prisma.companyExpense.findMany({
    where: expenseListWhere(query),
    select: { amount: true, amountWithoutVat: true, vatAmount: true },
  });

  return records.reduce<CompanyExpenseSummaryDto>(
    (summary, record) => {
      summary.total += record.amount;
      summary.totalWithoutVat += record.amountWithoutVat;
      summary.totalVat += record.vatAmount;
      summary.count += 1;

      return summary;
    },
    {
      total: 0,
      totalWithoutVat: 0,
      totalVat: 0,
      count: 0,
    },
  );
};

export const listCompanyExpenseSuppliers = async (): Promise<CompanyExpenseSuppliersDto> => {
  const [registeredSuppliers, rows] = await Promise.all([
    listSupplierNames(),
    prisma.companyExpense.findMany({
      where: { supplier: { not: '' } },
      distinct: ['supplier'],
      select: { supplier: true },
      orderBy: { supplier: 'asc' },
    }),
  ]);

  return {
    suppliers: mergeSupplierNames([...registeredSuppliers, ...rows.map((row) => row.supplier)]),
  };
};
