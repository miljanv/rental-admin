import type {
  DeleteSupplierResult,
  ListSuppliersQuery,
  PaginationMeta,
  SortOrder,
  SupplierDto,
  SupplierLedgerDto,
  SupplierLedgerEntryDto,
  SupplierLedgerQuery,
  SupplierLedgerSettlementDto,
  SupplierLedgerEntryType,
  SupplierSortField,
  SupplierWriteRequest,
} from '@rental-admin/shared';
import { AUTO_ALLOCATION_NOTE, defaultFinanceReportRange } from '@rental-admin/shared';

import { openingLedgerEntries } from './opening-balance.service';
import { prisma } from '../config/prisma';
import {
  canonicalBankAccount,
  isSharedTreasuryAccountNumber,
  uniqueStatementNameMatch,
} from '../utils/statement-matching';
import { buildPaginationMeta } from '../utils/api-response';
import { conflict, notFound } from '../utils/app-error';
import { logger } from '../utils/logger';
import { toSupplierDto, type SupplierRecord } from '../utils/supplier-mapper';
import { requireOrganizationId } from '../utils/tenant-context';

type SupplierOrderBy = Partial<Record<SupplierSortField, SortOrder>>;

const supplierInclude = {
  bankAccounts: {
    select: { id: true, accountNumber: true },
    orderBy: { accountNumber: 'asc' as const },
  },
} as const;

interface SupplierLedgerDraftEntry {
  id: string;
  type: SupplierLedgerEntryType;
  postedAt: Date;
  documentNumber: string | null;
  description: string;
  debit: number;
  credit: number;
  sourceId: string;
  settledBy?: SupplierLedgerSettlementDto[];
}

const toWriteData = (input: SupplierWriteRequest) => ({
  name: input.name,
  email: input.email,
  phone: input.phone,
  pib: input.pib,
  registrationNumber: input.registrationNumber,
  address: input.address,
  city: input.city,
  contactPerson: input.contactPerson,
  note: input.note,
});

const normalizeBankAccount = (value: string | null | undefined): string | null => {
  const normalized = value?.replace(/\s+/g, '').trim() ?? '';
  return normalized.length > 0 ? normalized : null;
};

const isUniqueConstraint = (error: unknown): boolean => {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return false;
  }

  return (error as { code: unknown }).code === 'P2002';
};

export const mergeSupplierNames = (names: string[]): string[] =>
  [...new Set(names.map((name) => name.trim()).filter(Boolean))].sort((left, right) =>
    left.localeCompare(right, 'sr'),
  );

export const listSupplierNames = async (): Promise<string[]> => {
  const rows = await prisma.supplier.findMany({
    select: { name: true },
    orderBy: { name: 'asc' },
  });

  return rows.map((row) => row.name);
};

const parseDate = (isoDate: string): Date => new Date(`${isoDate}T00:00:00.000Z`);

const toIsoDate = (date: Date): string => date.toISOString().slice(0, 10);

const roundMoney = (value: number): number => Math.round(value * 100) / 100;

/**
 * Rows of this supplier: linked to it, or older rows that only carry a typed name. A typed name
 * counts when it is the supplier's name or starts with it ("NIS a.d.", "OMV Lapovo") and the row
 * is not linked to another supplier. Matching it anywhere in the text put MINISTARSTVO and DENIS
 * on the card of a supplier called NIS.
 */
export const supplierTextWhere = (supplier: Pick<SupplierDto, 'id' | 'name'>) => {
  const name = supplier.name.trim();

  return {
    OR: [
      { supplierId: supplier.id },
      ...[
        { equals: name },
        { startsWith: `${name} ` },
        { startsWith: `${name},` },
        { startsWith: `${name}.` },
      ].map((match) => ({
        supplierId: null,
        supplier: { ...match, mode: 'insensitive' as const },
      })),
    ],
  };
};

export const findSupplierIdByName = async (
  name: string | null | undefined,
): Promise<string | null> => {
  const normalized = name?.trim();

  if (!normalized) {
    return null;
  }

  const record = await prisma.supplier.findFirst({
    where: { name: { equals: normalized, mode: 'insensitive' } },
    select: { id: true },
  });

  if (record) {
    return record.id;
  }

  const suppliers = await prisma.supplier.findMany({ select: { id: true, name: true } });
  return uniqueStatementNameMatch(suppliers, normalized, (supplier) => [supplier.name])?.id ?? null;
};

export const findSupplierByBankAccount = async (
  accountNumber: string | null | undefined,
): Promise<{ id: string; name: string } | null> => {
  const normalized = normalizeBankAccount(accountNumber);

  if (!normalized || isSharedTreasuryAccountNumber(normalized)) {
    return null;
  }

  const account = await prisma.supplierBankAccount.findFirst({
    where: { accountNumber: normalized },
    include: { supplier: { select: { id: true, name: true } } },
  });

  if (account) return account.supplier;
  const accounts = await prisma.supplierBankAccount.findMany({
    include: { supplier: { select: { id: true, name: true } } },
  });
  const matches = accounts.filter(
    (candidate) =>
      canonicalBankAccount(candidate.accountNumber) === canonicalBankAccount(normalized),
  );
  return new Set(matches.map((candidate) => candidate.supplierId)).size === 1
    ? matches[0]!.supplier
    : null;
};

export const rememberSupplierBankAccount = async (
  supplierId: string,
  accountNumber: string | null | undefined,
): Promise<void> => {
  const normalized = normalizeBankAccount(accountNumber);

  if (!normalized || isSharedTreasuryAccountNumber(normalized)) {
    return;
  }

  await prisma.supplierBankAccount
    .create({
      data: { organizationId: requireOrganizationId(), supplierId, accountNumber: normalized },
    })
    .catch(() => null);
};

export const listSuppliers = async (
  query: ListSuppliersQuery,
): Promise<{ suppliers: SupplierDto[]; pagination: PaginationMeta }> => {
  const orderBy: SupplierOrderBy = { [query.sortBy]: query.sortOrder };
  const where = query.search
    ? {
        OR: [
          { name: { contains: query.search, mode: 'insensitive' as const } },
          { email: { contains: query.search, mode: 'insensitive' as const } },
          { phone: { contains: query.search, mode: 'insensitive' as const } },
          { pib: { contains: query.search } },
          { registrationNumber: { contains: query.search } },
          { city: { contains: query.search, mode: 'insensitive' as const } },
          { contactPerson: { contains: query.search, mode: 'insensitive' as const } },
        ],
      }
    : {};

  const [total, records] = await Promise.all([
    prisma.supplier.count({ where }),
    prisma.supplier.findMany({
      where,
      include: supplierInclude,
      orderBy,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
  ]);

  return {
    suppliers: records.map((record: SupplierRecord) => toSupplierDto(record)),
    pagination: buildPaginationMeta({ page: query.page, limit: query.limit, total }),
  };
};

/** Safety cap for picker lists; far above any firm's supplier register. */
const OPTIONS_MAX = 5_000;

/** Every supplier for pickers, by name. Paged lists stop at 100. */
export const listSupplierOptions = async (): Promise<SupplierDto[]> => {
  const records = await prisma.supplier.findMany({
    include: supplierInclude,
    orderBy: { name: 'asc' },
    take: OPTIONS_MAX,
  });

  return records.map((record: SupplierRecord) => toSupplierDto(record));
};

export const getSupplier = async (id: string): Promise<SupplierDto> => {
  const record = await prisma.supplier.findUnique({ where: { id }, include: supplierInclude });

  if (!record) {
    throw notFound('Dobavljač nije pronađen.');
  }

  return toSupplierDto(record);
};

/** Payments linked to each bill up to the period end, oldest first. */
const expenseSettlements = async (
  expenseIds: string[],
  toDate: Date,
): Promise<Map<string, SupplierLedgerSettlementDto[]>> => {
  const settlements = new Map<string, SupplierLedgerSettlementDto[]>();

  if (expenseIds.length === 0) {
    return settlements;
  }

  const allocations = await prisma.paymentAllocation.findMany({
    where: {
      targetType: 'COMPANY_EXPENSE',
      targetId: { in: expenseIds },
      transaction: { occurredAt: { lte: toDate } },
    },
    select: {
      targetId: true,
      transactionId: true,
      amount: true,
      note: true,
      transaction: { select: { occurredAt: true } },
    },
    orderBy: [{ transaction: { occurredAt: 'asc' } }, { transactionId: 'asc' }],
  });

  for (const allocation of allocations) {
    settlements.set(allocation.targetId, [
      ...(settlements.get(allocation.targetId) ?? []),
      {
        transactionId: allocation.transactionId,
        occurredAt: toIsoDate(allocation.transaction.occurredAt),
        amount: roundMoney(allocation.amount),
        automatic: allocation.note === AUTO_ALLOCATION_NOTE,
      },
    ]);
  }

  return settlements;
};

export const getSupplierLedger = async (
  id: string,
  query: SupplierLedgerQuery,
): Promise<SupplierLedgerDto> => {
  const supplier = await getSupplier(id);
  const defaults = defaultFinanceReportRange();
  const from = query.from ?? defaults.from;
  const to = query.to ?? defaults.to;
  const fromDate = parseDate(from);
  const toDate = parseDate(to);
  const matchWhere = supplierTextWhere(supplier);

  const [companyExpenses, allFuelLogs, allMaintenanceRecords, payments, invoiceCoveredSources] =
    await Promise.all([
      prisma.companyExpense.findMany({
        where: { ...matchWhere, paymentMethod: 'ACCOUNT' },
        select: {
          id: true,
          issuedAt: true,
          supplyDate: true,
          invoiceNumber: true,
          description: true,
          amountWithVat: true,
        },
      }),
      prisma.fuelLog.findMany({
        where: { ...matchWhere, cost: { not: null }, paymentMethod: 'ACCOUNT' },
        select: {
          id: true,
          fueledAt: true,
          fuelType: true,
          litersFilled: true,
          location: true,
          cost: true,
        },
      }),
      prisma.vehicleMaintenance.findMany({
        where: { ...matchWhere, paymentMethod: 'ACCOUNT' },
        select: {
          id: true,
          date: true,
          partName: true,
          mechanic: true,
          cost: true,
        },
      }),
      prisma.financeTransaction.findMany({
        where: {
          ...matchWhere,
          type: 'EXPENSE',
          sourceType: { in: ['MANUAL', 'BANK_STATEMENT'] },
          // A cash bill is never booked as a debt here, so paying one in cash must not lower
          // the balance either.
          paymentMethod: 'ACCOUNT',
        },
        select: {
          id: true,
          occurredAt: true,
          amount: true,
          note: true,
          statementNumber: true,
          bankReference: true,
          paymentMethod: true,
        },
      }),
      // Fuel/maintenance rows a supplier invoice stands for: the invoice is already the debt.
      prisma.companyExpense.findMany({
        where: { operationalSourceId: { not: null } },
        select: { operationalSourceType: true, operationalSourceId: true },
      }),
    ]);
  const covered = new Set(
    invoiceCoveredSources.map((row) => `${row.operationalSourceType}:${row.operationalSourceId}`),
  );
  const fuelLogs = allFuelLogs.filter((log) => !covered.has(`FUEL_LOG:${log.id}`));
  const maintenanceRecords = allMaintenanceRecords.filter(
    (record) => !covered.has(`MAINTENANCE:${record.id}`),
  );
  const settlementsByExpense = await expenseSettlements(
    companyExpenses.map((expense) => expense.id),
    toDate,
  );

  const entries: SupplierLedgerDraftEntry[] = [
    ...(await openingLedgerEntries({ partyType: 'SUPPLIER', partyId: id })).map((row) => ({
      ...row,
      type: 'OPENING' as const,
    })),
    ...companyExpenses.map((expense) => ({
      id: `company-expense:${expense.id}`,
      type: 'COMPANY_EXPENSE' as const,
      // Booked on the supply date; older bills without one use the invoice date.
      postedAt: expense.supplyDate ?? expense.issuedAt,
      documentNumber: expense.invoiceNumber,
      description: expense.description,
      debit: expense.amountWithVat,
      credit: 0,
      sourceId: expense.id,
      settledBy: settlementsByExpense.get(expense.id) ?? [],
    })),
    ...fuelLogs.map((log) => ({
      id: `fuel-log:${log.id}`,
      type: 'FUEL_LOG' as const,
      postedAt: log.fueledAt,
      documentNumber: null,
      description: `${log.fuelType} · ${log.litersFilled} l${log.location ? ` · ${log.location}` : ''}`,
      debit: log.cost ?? 0,
      credit: 0,
      sourceId: log.id,
    })),
    ...maintenanceRecords.map((record) => ({
      id: `maintenance:${record.id}`,
      type: 'MAINTENANCE' as const,
      postedAt: record.date,
      documentNumber: null,
      description: record.mechanic ? `${record.partName} · ${record.mechanic}` : record.partName,
      debit: record.cost,
      credit: 0,
      sourceId: record.id,
    })),
    ...payments.map((payment) => ({
      id: `payment:${payment.id}`,
      type: 'FINANCE_PAYMENT' as const,
      postedAt: payment.occurredAt,
      documentNumber:
        [payment.statementNumber, payment.bankReference].filter(Boolean).join(' · ') || null,
      description: payment.note ?? `Plaćanje dobavljaču (${payment.paymentMethod})`,
      debit: 0,
      credit: payment.amount,
      sourceId: payment.id,
    })),
  ].sort((left, right) => {
    const dateDiff = left.postedAt.getTime() - right.postedAt.getTime();

    if (dateDiff !== 0) {
      return dateDiff;
    }

    return left.credit - right.credit;
  });

  const openingBalance = roundMoney(
    entries
      .filter((entry) => entry.postedAt < fromDate)
      .reduce((sum, entry) => sum + entry.debit - entry.credit, 0),
  );
  let balance = openingBalance;
  let periodDebit = 0;
  let periodCredit = 0;
  const periodEntries: SupplierLedgerEntryDto[] = [];

  for (const entry of entries) {
    if (entry.postedAt < fromDate || entry.postedAt > toDate) {
      continue;
    }

    periodDebit += entry.debit;
    periodCredit += entry.credit;
    balance = roundMoney(balance + entry.debit - entry.credit);
    periodEntries.push({
      ...entry,
      postedAt: toIsoDate(entry.postedAt),
      debit: roundMoney(entry.debit),
      credit: roundMoney(entry.credit),
      balance,
    });
  }

  return {
    supplier,
    from,
    to,
    summary: {
      openingBalance,
      periodDebit: roundMoney(periodDebit),
      periodCredit: roundMoney(periodCredit),
      endingBalance: balance,
    },
    entries: periodEntries,
  };
};

export const createSupplier = async (input: SupplierWriteRequest): Promise<SupplierDto> => {
  try {
    const organizationId = requireOrganizationId();
    const record = await prisma.supplier.create({
      data: {
        ...toWriteData(input),
        organizationId,
        bankAccounts: {
          create: input.bankAccounts.map((account) => ({
            organizationId,
            accountNumber: account.accountNumber,
          })),
        },
      },
      include: supplierInclude,
    });
    logger.info('Supplier created', { supplierId: record.id });

    return toSupplierDto(record);
  } catch (error) {
    if (isUniqueConstraint(error)) {
      throw conflict('Dobavljač sa tim nazivom ili PIB-om već postoji.');
    }

    throw error;
  }
};

export const updateSupplier = async (
  id: string,
  input: SupplierWriteRequest,
): Promise<SupplierDto> => {
  await getSupplier(id);

  const organizationId = requireOrganizationId();

  try {
    const record = await prisma.$transaction(async (tx) => {
      await tx.supplierBankAccount.deleteMany({ where: { supplierId: id } });

      return tx.supplier.update({
        where: { id },
        data: {
          ...toWriteData(input),
          bankAccounts: {
            create: input.bankAccounts.map((account) => ({
              organizationId,
              accountNumber: account.accountNumber,
            })),
          },
        },
        include: supplierInclude,
      });
    });
    logger.info('Supplier updated', { supplierId: record.id });

    return toSupplierDto(record);
  } catch (error) {
    if (isUniqueConstraint(error)) {
      throw conflict('Dobavljač sa tim nazivom ili PIB-om već postoji.');
    }

    throw error;
  }
};

export const deleteSupplier = async (id: string): Promise<DeleteSupplierResult> => {
  if (await prisma.openingBalance.count({ where: { supplierId: id } }))
    throw conflict('Stranka ima početno stanje i ne može se obrisati.');
  await getSupplier(id);

  await prisma.supplier.delete({ where: { id } });
  logger.info('Supplier deleted', { supplierId: id });

  return { id, deleted: true };
};
