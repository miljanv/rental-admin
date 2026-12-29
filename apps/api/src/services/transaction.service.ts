import { createHash } from 'node:crypto';

import type {
  BankStatementEntryWriteRequest,
  BankStatementImportResult,
  BankStatementPreviewResult,
  BankStatementXmlImportInput,
  BankStatementXmlImportRequest,
  Currency,
  DeleteTransactionResult,
  FinanceExportQueryRequest,
  FinanceBusinessResult,
  FinanceCashFlow,
  FinanceReportDto,
  FinanceReportQueryRequest,
  ListTransactionsQuery,
  ListSettlementTargetsQuery,
  MissingBankStatementsDto,
  MissingSupplyDatesDto,
  OpenItemsTotalsDto,
  PaginationMeta,
  PaymentAllocationDto,
  PaymentAllocationWriteRequest,
  SettleAdvancesRequest,
  SettleAdvancesResult,
  SettlementTargetDto,
  SettlementTargetsDto,
  SettlementTargetType,
  VatReportDto,
  TransactionCategory,
  TransactionDto,
  TransactionType,
  TransactionSourceType,
  TransactionWriteRequest,
  UnsettledAdvanceGroupDto,
  UnsettledAdvancesDto,
  ReceivablesAgingDto,
  UnsettledAdvancesQuery,
} from '@rental-admin/shared';
import {
  AUTO_ALLOCATION_NOTE,
  buildFinanceReport,
  bankStatementXmlImportSchema,
  companyExpenseFinanceCategory,
  defaultFinanceReportRange,
  invoiceDueDate,
  isUnallocatableCategory,
  toDinars,
} from '@rental-admin/shared';

import { prisma, type TransactionClient } from '../config/prisma';
import { financeWrite } from '../utils/finance-write';
import { assertAfterOpeningCutover } from '../utils/opening-cutover';
import { recordFinanceAudit } from '../utils/finance-audit';
import {
  hasPaymentReference,
  planStatementAllocations,
  type StatementAllocationTarget,
} from '../utils/statement-allocation';
import {
  canonicalBankAccount,
  isSharedTreasuryAccountNumber,
  uniqueStatementNameMatch,
} from '../utils/statement-matching';
import { buildPaginationMeta } from '../utils/api-response';
import { badRequest, conflict, notFound } from '../utils/app-error';
import { logger } from '../utils/logger';
import { parseSearchAmount } from '../utils/search-amount';
import { findStatementGaps } from '../utils/statement-gaps';
import { buildXlsx } from '../utils/xlsx';
import {
  paymentSideAmount,
  toTransactionDto,
  type FinanceTransactionRecord,
} from '../utils/transaction-mapper';
import { belgradeToday, buildReceivablesAging } from '../utils/receivables-aging';
import { requireOrganizationId } from '../utils/tenant-context';
import { getInvoicePaymentDays } from './payment-terms.service';
import {
  FINANCE_EXPORT_LEDGER_LIMIT,
  buildFinanceExportDocument,
  financeExportSheets,
} from './finance-export-document';
import { getCompanyDisplayName } from './company-profile.service';
import { buildFinanceReportPdf } from './pdf/finance-report-pdf';
import {
  listVatReturnsByMonth,
  settledByVatReturn,
  vatReturnLabel,
  vatReturnMonthKey,
  vatReturnPeriodEnd,
} from './vat-return.service';
import {
  findSupplierByBankAccount,
  findSupplierIdByName,
  rememberSupplierBankAccount,
} from './supplier.service';

type TransactionSortField = ListTransactionsQuery['sortBy'];
type SortOrder = ListTransactionsQuery['sortOrder'];
type TransactionOrderBy = Partial<Record<TransactionSortField, SortOrder>>;

const parseDate = (isoDate: string): Date => new Date(`${isoDate}T00:00:00.000Z`);

const toIsoDate = (value: Date): string => value.toISOString().slice(0, 10);

const retiredFinanceSourceTypes: TransactionSourceType[] = [
  'COMPANY_EXPENSE',
  'TRIP_REVENUE',
  'OPENING_BALANCE',
  // Trip costs stay on the trip; the office books fuel, tolls and other bills itself.
  'TRIP_EXPENSE',
];
const MONEY_EPSILON = 0.005;

type TransactionListFilters = Omit<
  ListTransactionsQuery,
  'page' | 'limit' | 'sortBy' | 'sortOrder'
>;

/** The whole statement number ("157" or "IZV-03"); "0157" finds 157 too. */
const statementNumberSearch = (search: string) => {
  const value = search.trim();
  const withoutZeros = value.replace(/^0+(?=\d)/, '');

  return [...new Set([value, withoutZeros])].map((number) => ({
    statementNumber: { equals: number, mode: 'insensitive' as const },
  }));
};

/** "185.000,00" or "185000" also finds rows of that amount, in any of the given columns. */
const amountSearch = <TField extends string>(
  search: string,
  fields: readonly TField[],
): Array<Record<TField, { gte: number; lt: number }>> => {
  const range = parseSearchAmount(search);

  return range
    ? fields.map((field) => ({ [field]: range }) as Record<TField, { gte: number; lt: number }>)
    : [];
};

const transactionListWhere = (query: TransactionListFilters) => ({
  ...(query.type ? { type: query.type } : {}),
  ...(query.category ? { category: query.category } : {}),
  ...(query.paymentMethod ? { paymentMethod: query.paymentMethod } : {}),
  ...(query.sourceType
    ? { sourceType: query.sourceType }
    : { sourceType: { notIn: retiredFinanceSourceTypes } }),
  ...(query.status ? { status: query.status } : {}),
  ...(query.isAdvance !== undefined ? { isAdvance: query.isAdvance } : {}),
  ...(query.supplier
    ? { supplier: { contains: query.supplier, mode: 'insensitive' as const } }
    : {}),
  ...(query.partnerId ? { partnerId: query.partnerId } : {}),
  ...(query.vehicleId ? { vehicleId: query.vehicleId } : {}),
  ...(query.driverId ? { driverId: query.driverId } : {}),
  ...(query.from || query.to
    ? {
        occurredAt: {
          ...(query.from ? { gte: parseDate(query.from) } : {}),
          ...(query.to ? { lte: parseDate(query.to) } : {}),
        },
      }
    : {}),
  ...(query.search
    ? {
        OR: [
          { note: { contains: query.search, mode: 'insensitive' as const } },
          { supplier: { contains: query.search, mode: 'insensitive' as const } },
          { partner: { contains: query.search, mode: 'insensitive' as const } },
          { route: { contains: query.search, mode: 'insensitive' as const } },
          { contractId: { contains: query.search, mode: 'insensitive' as const } },
          ...statementNumberSearch(query.search),
          { bankReference: { contains: query.search, mode: 'insensitive' as const } },
          ...amountSearch(query.search, ['amount', 'currencyAmount']),
        ],
      }
    : {}),
});

export const transactionInclude = {
  vehicle: { select: { id: true, make: true, model: true, licensePlate: true } },
  driver: { select: { id: true, firstName: true, lastName: true } },
  partnerRef: {
    select: {
      id: true,
      type: true,
      companyName: true,
      firstName: true,
      lastName: true,
      nickname: true,
    },
  },
  paymentAllocations: { select: { amount: true, currencyAmount: true, exchangeDifference: true } },
} as const;

interface MatchableSupplier {
  id: string;
  name: string;
}

interface MatchablePartner {
  id: string;
  type: string;
  companyName: string | null;
  firstName: string | null;
  lastName: string | null;
  nickname: string | null;
}

const decodeXmlText = (value: string): string =>
  value
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&')
    .trim();

const tagText = (xml: string, tag: string): string | null => {
  const match = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(xml);
  return match ? decodeXmlText(match[1] ?? '') : null;
};

const childText = (xml: string, parent: string, tag: string): string | null => {
  const block = tagText(xml, parent);
  return block ? tagText(block, tag) : null;
};

const normalizeMatchText = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/Đ/g, 'DJ')
    .replace(/đ/g, 'dj')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '');

const acronymAlias = (value: string): string | null => {
  const words = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/Đ/g, 'DJ')
    .replace(/đ/g, 'dj')
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((word) => word.length > 1);

  if (words.length < 2) {
    return null;
  }

  return `${words.map((word) => word[0]).join('')}${words.at(-1)}`;
};

const findPartnerByStatementName = async (rawName: string | null) => {
  const normalizedRaw = rawName ? normalizeMatchText(rawName) : '';

  if (!normalizedRaw) {
    return null;
  }

  const partners = await prisma.partner.findMany({
    select: {
      id: true,
      type: true,
      companyName: true,
      firstName: true,
      lastName: true,
      nickname: true,
    },
  });

  return uniqueStatementNameMatch(partners, rawName, (partner) => [
    partner.companyName ?? '',
    partner.nickname ?? '',
    `${partner.firstName ?? ''} ${partner.lastName ?? ''}`.trim(),
  ]);
};

const resolveFinancePartnerLabel = (
  record: {
    partner: string | null;
    partnerId?: string | null;
    partnerRef?: {
      id: string;
      type: string;
      companyName: string | null;
      firstName: string | null;
      lastName: string | null;
      nickname: string | null;
    } | null;
  },
  partners: Array<{
    id: string;
    type: string;
    companyName: string | null;
    firstName: string | null;
    lastName: string | null;
    nickname: string | null;
  }>,
): string | null => {
  if (record.partnerRef) {
    return partnerDisplayName(record.partnerRef);
  }

  if (record.partnerId) {
    const partner = partners.find((candidate) => candidate.id === record.partnerId);
    return partner ? partnerDisplayName(partner) : record.partner;
  }

  const rawPartner = record.partner?.trim();

  if (!rawPartner) {
    return null;
  }

  const normalizedRaw = normalizeMatchText(rawPartner);
  const match = partners.find((partner) => {
    const names = [
      partner.companyName,
      partner.nickname,
      `${partner.firstName ?? ''} ${partner.lastName ?? ''}`.trim(),
    ].filter((value): value is string => Boolean(value));

    return names.some((name) => {
      const normalized = normalizeMatchText(name);
      const acronym = acronymAlias(name);

      return (
        (normalized.length >= 5 && normalizedRaw.includes(normalized)) ||
        (acronym !== null && acronym.length >= 4 && normalizedRaw.includes(acronym))
      );
    });
  });

  return match ? partnerDisplayName(match) : rawPartner;
};

const resolveFinanceSupplierLabel = (
  record: { supplier: string | null; supplierId?: string | null },
  suppliers: MatchableSupplier[],
): string | null => {
  if (record.supplierId) {
    const supplier = suppliers.find((candidate) => candidate.id === record.supplierId);
    return supplier?.name ?? record.supplier;
  }

  const rawSupplier = record.supplier?.trim();

  if (!rawSupplier) {
    return null;
  }

  const normalizedRaw = normalizeMatchText(rawSupplier);
  const match = suppliers.find((supplier) => {
    const normalizedSupplier = normalizeMatchText(supplier.name);

    return (
      normalizedSupplier.length >= 3 &&
      (normalizedRaw.includes(normalizedSupplier) || normalizedSupplier.includes(normalizedRaw))
    );
  });

  return match?.name ?? rawSupplier;
};

const normalizeBankAccount = (value: string | null | undefined): string | null => {
  const normalized = value?.replace(/\s+/g, '').trim() ?? '';
  return normalized.length > 0 ? normalized : null;
};

const partnerDisplayName = (partner: {
  type: string;
  companyName: string | null;
  firstName: string | null;
  lastName: string | null;
  nickname: string | null;
}): string => {
  const legalName =
    partner.type === 'INDIVIDUAL'
      ? `${partner.firstName ?? ''} ${partner.lastName ?? ''}`.trim()
      : (partner.companyName ?? '');

  return partner.nickname ? `${legalName} (${partner.nickname})` : legalName;
};

const findPartnerByBankAccount = async (accountNumber: string | null) => {
  const normalized = normalizeBankAccount(accountNumber);

  if (!normalized || isSharedTreasuryAccountNumber(normalized)) {
    return null;
  }

  const account = await prisma.partnerBankAccount.findFirst({
    where: { accountNumber: normalized },
    include: {
      partner: {
        select: {
          id: true,
          type: true,
          companyName: true,
          firstName: true,
          lastName: true,
          nickname: true,
        },
      },
    },
  });

  if (account) return account.partner;
  const accounts = await prisma.partnerBankAccount.findMany({ include: { partner: true } });
  const matches = accounts.filter(
    (candidate) =>
      canonicalBankAccount(candidate.accountNumber) === canonicalBankAccount(normalized),
  );
  const ids = new Set(matches.map((candidate) => candidate.partnerId));
  return ids.size === 1 ? matches[0]!.partner : null;
};

interface StatementMatchResolution<T> {
  counterparty: T | null;
  matchedByAccount: boolean;
  conflictReason: string | null;
}

const resolvePartnerForStatementEntry = async (
  payeeName: string | null,
  accountNumber: string | null,
): Promise<StatementMatchResolution<MatchablePartner>> => {
  const [accountMatch, nameMatch] = await Promise.all([
    findPartnerByBankAccount(accountNumber),
    findPartnerByStatementName(payeeName),
  ]);

  if (accountMatch && nameMatch && accountMatch.id !== nameMatch.id) {
    return {
      counterparty: null,
      matchedByAccount: false,
      conflictReason: `Račun je povezan sa „${partnerDisplayName(accountMatch)}“, a naziv sa izvoda sa „${partnerDisplayName(nameMatch)}“. Stavka zahteva ručnu proveru.`,
    };
  }

  return {
    counterparty: accountMatch ?? nameMatch,
    matchedByAccount: accountMatch !== null,
    conflictReason: null,
  };
};

const findSupplierForStatementEntry = async (
  payeeName: string | null,
  accountNumber: string | null,
): Promise<StatementMatchResolution<MatchableSupplier>> => {
  const [accountMatch, supplierId] = await Promise.all([
    findSupplierByBankAccount(accountNumber),
    findSupplierIdByName(payeeName),
  ]);
  const nameMatch =
    supplierId && supplierId !== accountMatch?.id
      ? await prisma.supplier.findUnique({
          where: { id: supplierId },
          select: { id: true, name: true },
        })
      : accountMatch;

  if (accountMatch && nameMatch && accountMatch.id !== nameMatch.id) {
    return {
      counterparty: null,
      matchedByAccount: false,
      conflictReason: `Račun je povezan sa „${accountMatch.name}“, a naziv sa izvoda sa „${nameMatch.name}“. Stavka zahteva ručnu proveru.`,
    };
  }

  return {
    counterparty: accountMatch ?? nameMatch,
    matchedByAccount: accountMatch !== null,
    conflictReason: null,
  };
};

const TAX_AUTHORITY_MARKERS = ['PORESK', 'BUDZET', 'TREZOR', 'JAVNIPRIHOD'];
const CURRENCY_EXCHANGE_MARKERS = ['KONVERZ', 'PRODAJADEVIZ', 'OTKUPDEVIZ', 'KUPOPRODAJADEVIZ'];

const inferStatementCategory = (
  type: TransactionType,
  payeeName: string | null,
  purpose: string | null,
): TransactionCategory => {
  const text = normalizeMatchText(`${payeeName ?? ''} ${purpose ?? ''}`);

  if (CURRENCY_EXCHANGE_MARKERS.some((marker) => text.includes(marker))) {
    return 'TRANSFER';
  }

  // "PDV" alone also appears on ordinary invoices, so require the tax authority as well.
  if (text.includes('PDV') && TAX_AUTHORITY_MARKERS.some((marker) => text.includes(marker))) {
    return 'VAT';
  }

  if (type === 'INCOME') {
    return 'CONTRACT';
  }

  if (text.includes('GORIVO') || text.includes('NIS') || text.includes('OMV')) {
    return 'FUEL';
  }

  if (text.includes('TAHOGRAF')) {
    return 'TACHOGRAPH';
  }

  return 'OTHER';
};

interface ParsedStatementEntry {
  type: TransactionType;
  amount: number;
  occurredAt: string;
  payeeName: string | null;
  payeeAccountNumber: string | null;
  purpose: string | null;
  purposeCode: string | null;
  payeeReferenceNumber: string | null;
  fitId: string | null;
}

interface ParsedBankStatementXml {
  accountNumber: string | null;
  statementNumber: string | null;
  /** Statement currency when the file states it (OFX `curdef`). */
  currency: string | null;
  entries: ParsedStatementEntry[];
}

const parseBankStatementXml = (xml: string): ParsedBankStatementXml => {
  const entries = [...xml.matchAll(/<stmttrn>([\s\S]*?)<\/stmttrn>/gi)].map((match) => {
    const block = match[1] ?? '';
    const benefit = tagText(block, 'benefit')?.toLowerCase();
    const type: TransactionType = benefit === 'credit' ? 'INCOME' : 'EXPENSE';
    const amount = Math.abs(Number(tagText(block, 'trnamt') ?? '0'));
    const occurredAt = (tagText(block, 'dtposted') ?? tagText(block, 'dtavail') ?? '').slice(0, 10);

    return {
      type,
      amount,
      occurredAt,
      payeeName: childText(block, 'payeeinfo', 'name'),
      payeeAccountNumber: childText(block, 'payeeaccountinfo', 'acctid'),
      purpose: tagText(block, 'purpose'),
      purposeCode: tagText(block, 'purposecode'),
      payeeReferenceNumber: tagText(block, 'payeerefnumber') || tagText(block, 'refnumber'),
      fitId: tagText(block, 'fitid'),
    };
  });

  return {
    accountNumber: tagText(xml, 'acctid'),
    statementNumber: tagText(xml, 'stmtnumber'),
    currency: tagText(xml, 'curdef') ?? tagText(xml, 'currency'),
    entries,
  };
};

const DINAR_CURRENCY_CODES = ['RSD', '941', 'DIN'];

/** Statement amounts are booked as dinars, so a foreign-currency statement must not be read. */
const assertDinarStatement = (parsed: ParsedBankStatementXml): void => {
  const currency = parsed.currency?.trim().toUpperCase();

  if (currency && !DINAR_CURRENCY_CODES.includes(currency)) {
    throw badRequest(
      `Izvod je u valuti ${currency}. Uvoze se samo dinarski izvodi; uplatu u EUR unesite ručno kao transakciju u EUR.`,
    );
  }
};

const isValidStatementEntry = (entry: ParsedStatementEntry): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(entry.occurredAt) &&
  !Number.isNaN(parseDate(entry.occurredAt).getTime()) &&
  toIsoDate(parseDate(entry.occurredAt)) === entry.occurredAt &&
  Number.isFinite(entry.amount) &&
  entry.amount > 0;

const statementEntryIdentity = (
  parsed: ParsedBankStatementXml,
  entry: ParsedStatementEntry,
  occurrence: number,
): { bankReference: string; sourceId: string } => {
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        account: canonicalBankAccount(parsed.accountNumber),
        statement: parsed.statementNumber,
        entry,
      }),
    )
    .digest('hex');
  const bankReference = entry.fitId ?? `xml:${fingerprint}:${occurrence}`;

  return {
    bankReference,
    sourceId: `bank:${canonicalBankAccount(parsed.accountNumber)}:${bankReference}`,
  };
};

/**
 * The row this statement entry was already imported as, if any. Banks reuse some FITIDs (Intesa
 * books every overdraft interest as "801ODMKRSD000001"), so a FITID only marks a repeat when the
 * date and amount match too; a new entry under a taken FITID gets a date/amount suffix instead.
 */
const findImportedStatementEntry = async (
  tx: TransactionClient,
  entry: ParsedStatementEntry,
  sourceId: string,
): Promise<{
  existing: { id: string; partnerId: string | null; supplierId: string | null } | null;
  storedSourceId: string;
}> => {
  const alternateSourceId = `${sourceId}:${entry.occurredAt}:${entry.amount.toFixed(2)}`;
  const existing = await tx.financeTransaction.findFirst({
    where: {
      sourceType: 'BANK_STATEMENT',
      OR: [
        { sourceId },
        { sourceId: alternateSourceId },
        ...(entry.fitId
          ? [{ sourceId: entry.fitId }, { sourceId: null, bankReference: entry.fitId }]
          : []),
      ],
      // Without a FITID the source id already hashes the whole entry.
      ...(entry.fitId
        ? {
            occurredAt: parseDate(entry.occurredAt),
            amount: { gte: entry.amount - MONEY_EPSILON, lte: entry.amount + MONEY_EPSILON },
          }
        : {}),
    },
    select: { id: true, partnerId: true, supplierId: true },
  });

  if (existing || !entry.fitId) {
    return { existing, storedSourceId: sourceId };
  }

  const taken = await tx.financeTransaction.findFirst({
    where: { sourceType: 'BANK_STATEMENT', sourceId },
    select: { id: true },
  });

  return { existing: null, storedSourceId: taken ? alternateSourceId : sourceId };
};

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

const assertDriverExists = async (driverId: string | null): Promise<void> => {
  if (!driverId) {
    return;
  }

  const driver = await prisma.driver.findUnique({ where: { id: driverId }, select: { id: true } });

  if (!driver) {
    throw badRequest('Izabrani vozač ne postoji.');
  }
};

const assertPartnerExists = async (partnerId: string | null | undefined): Promise<void> => {
  if (!partnerId) {
    return;
  }

  const partner = await prisma.partner.findUnique({
    where: { id: partnerId },
    select: { id: true },
  });

  if (!partner) {
    throw badRequest('Izabrani partner ne postoji.');
  }
};

const assertContractExists = async (contractId: string | null | undefined): Promise<void> => {
  if (!contractId) {
    return;
  }

  const contract = await prisma.contract.findUnique({
    where: { id: contractId },
    select: { id: true },
  });

  if (!contract) {
    throw badRequest('Izabrani ugovor ne postoji.');
  }
};

/**
 * Every id a transaction write takes from the request must be looked up first:
 * the lookups are limited to the caller's organization, which is what stops a
 * foreign vehicle, driver, partner or contract from being attached.
 */
const assertReferencesExist = async (input: {
  vehicleId: string | null;
  driverId: string | null;
  partnerId?: string | null | undefined;
  contractId?: string | null | undefined;
}): Promise<void> => {
  await assertVehicleExists(input.vehicleId);
  await assertDriverExists(input.driverId);
  await assertPartnerExists(input.partnerId);
  await assertContractExists(input.contractId);
};

const foreignCurrencyFields = (input: TransactionWriteRequest) =>
  input.currency !== 'RSD' && input.currencyAmount !== null && input.exchangeRate !== null
    ? {
        currency: input.currency,
        currencyAmount: input.currencyAmount,
        exchangeRate: input.exchangeRate,
        amount: toDinars(input.currencyAmount, input.exchangeRate),
      }
    : { currency: 'RSD' as const, currencyAmount: null, exchangeRate: null, amount: input.amount };

const toManualWriteData = async (input: TransactionWriteRequest) => ({
  type: input.type,
  category: input.category,
  ...foreignCurrencyFields(input),
  occurredAt: parseDate(input.occurredAt),
  paymentMethod: input.paymentMethod,
  note: input.note,
  supplier: input.supplier,
  supplierId: await findSupplierIdByName(input.supplier),
  partner: input.partner,
  partnerId: input.partnerId,
  route: input.route,
  vehicleId: input.vehicleId,
  driverId: input.driverId,
  contractId: input.contractId,
  isAdvance: input.isAdvance,
  advanceType: input.isAdvance ? ('SUPPLIER_ADVANCE' as const) : null,
  status: input.isAdvance ? ('OPEN' as const) : ('OPEN' as const),
  sourceType: 'MANUAL' as const,
  sourceId: null,
  statementNumber: null,
  bankReference: null,
  linkedTransactionId: null,
});

const toBankStatementWriteData = async (input: BankStatementEntryWriteRequest) => ({
  type: input.type,
  category: input.category,
  amount: input.amount,
  occurredAt: parseDate(input.occurredAt),
  paymentMethod: 'ACCOUNT' as const,
  note: input.note,
  supplier: input.supplier,
  supplierId: await findSupplierIdByName(input.supplier),
  partner: input.partner,
  partnerId: input.partnerId ?? (await findPartnerByStatementName(input.partner))?.id ?? null,
  route: input.route,
  vehicleId: input.vehicleId,
  driverId: input.driverId,
  contractId: input.contractId,
  isAdvance: false,
  advanceType: null,
  status: 'SETTLED' as const,
  sourceType: 'BANK_STATEMENT' as const,
  sourceId: null,
  statementNumber: input.statementNumber,
  bankReference: input.bankReference,
  linkedTransactionId: null,
});

export const listTransactions = async (
  query: ListTransactionsQuery,
): Promise<{ transactions: TransactionDto[]; pagination: PaginationMeta }> => {
  const orderBy: TransactionOrderBy = { [query.sortBy]: query.sortOrder };

  const unresolved = query.unallocatedOnly
    ? await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT t.id FROM transactions t
    LEFT JOIN payment_allocations a ON a."transactionId" = t.id
    WHERE t."sourceType" = 'BANK_STATEMENT'
      AND t."organizationId" = ${requireOrganizationId()}
      -- UNALLOCATABLE_TRANSACTION_CATEGORIES: own-account transfers are never linked.
      AND t.category::text NOT IN ('TRANSFER')
    GROUP BY t.id
    HAVING t.amount - COALESCE(SUM(a.amount + COALESCE(a."exchangeDifference", 0)), 0) > 0.005
  `
    : null;
  const where = {
    ...transactionListWhere(query),
    ...(unresolved ? { id: { in: unresolved.map((row) => row.id) } } : {}),
  };

  const [total, records] = await Promise.all([
    prisma.financeTransaction.count({ where }),
    prisma.financeTransaction.findMany({
      where,
      include: transactionInclude,
      orderBy,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
  ]);

  return {
    transactions: records.map((record: FinanceTransactionRecord) => toTransactionDto(record)),
    pagination: buildPaginationMeta({ page: query.page, limit: query.limit, total }),
  };
};

export const getTransaction = async (id: string): Promise<TransactionDto> => {
  const record = await prisma.financeTransaction.findUnique({
    where: { id },
    include: transactionInclude,
  });

  if (!record) {
    throw notFound('Transakcija nije pronađena.');
  }

  return toTransactionDto(record);
};

export const createTransaction = async (
  input: TransactionWriteRequest,
): Promise<TransactionDto> => {
  await assertReferencesExist(input);

  const data = { ...(await toManualWriteData(input)), organizationId: requireOrganizationId() };
  const record = await financeWrite(async (tx) => {
    await assertAfterOpeningCutover(tx, data);
    return tx.financeTransaction.create({ data, include: transactionInclude });
  });

  logger.info('Transaction created', { transactionId: record.id, isAdvance: record.isAdvance });

  return toTransactionDto(record);
};

export const createBankStatementEntry = async (
  input: BankStatementEntryWriteRequest,
): Promise<TransactionDto> => {
  await assertReferencesExist(input);

  const data = {
    ...(await toBankStatementWriteData(input)),
    organizationId: requireOrganizationId(),
  };
  const record = await financeWrite(async (tx) => {
    await assertAfterOpeningCutover(tx, data);
    const created = await tx.financeTransaction.create({ data, include: transactionInclude });
    await reconcileStatement(tx, created);
    return tx.financeTransaction.findUniqueOrThrow({
      where: { id: created.id },
      include: transactionInclude,
    });
  });

  logger.info('Bank statement entry created', {
    transactionId: record.id,
    statementNumber: record.statementNumber,
  });

  return toTransactionDto(record);
};

/**
 * The firm's own accounts, canonical: the one printed on its SEF invoices and every account a
 * statement was imported for (an imported row keeps it as `bank:<account>:<reference>`).
 */
const listOwnBankAccounts = async (): Promise<Set<string>> => {
  const organizationId = requireOrganizationId();
  const [organization, imported] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: organizationId },
      select: { sefBankAccount: true },
    }),
    prisma.$queryRaw<Array<{ account: string }>>`
      SELECT DISTINCT split_part("sourceId", ':', 2) AS account
      FROM transactions
      WHERE "organizationId" = ${organizationId}
        AND "sourceType" = 'BANK_STATEMENT'
        AND "sourceId" LIKE 'bank:%'
    `,
  ]);

  return new Set(
    [
      canonicalBankAccount(organization?.sefBankAccount),
      ...imported.map((row) => row.account),
    ].filter(Boolean),
  );
};

/** Whether a statement row only moves money to or from another account of the same firm. */
const ownTransferCheck = async (
  statementAccount: string | null,
): Promise<(counterpartyAccount: string | null) => boolean> => {
  const own = await listOwnBankAccounts();
  own.delete(canonicalBankAccount(statementAccount));

  return (counterpartyAccount) => own.has(canonicalBankAccount(counterpartyAccount));
};

/** One statement row may settle many invoices; see financeWrite. */
const STATEMENT_ROW_WRITE_OPTIONS = { timeout: 120_000 };

export const importBankStatementXml = async (
  rawInput: BankStatementXmlImportInput,
): Promise<BankStatementImportResult> => {
  const input: BankStatementXmlImportRequest = bankStatementXmlImportSchema.parse(rawInput);
  const parsed = parseBankStatementXml(input.xml);
  assertDinarStatement(parsed);

  if (parsed.entries.length === 0) {
    throw badRequest('XML ne sadrži stavke izvoda.');
  }

  const imported: FinanceTransactionRecord[] = [];
  const decisions = new Map(input.decisions.map((decision) => [decision.rowId, decision]));
  let duplicateSkipped = 0;
  let invalidSkipped = 0;
  let userSkipped = 0;
  let matchedPartners = 0;
  let matchedSuppliers = 0;
  let allocated = 0;
  let unallocated = 0;

  const isOwnTransfer = await ownTransferCheck(parsed.accountNumber);
  const occurrences = new Map<string, number>();
  for (const entry of parsed.entries) {
    if (!isValidStatementEntry(entry)) {
      invalidSkipped += 1;
      continue;
    }

    // Some banks omit FITID. Keep every row, including identical rows in one
    // statement, while making a repeat import of that statement idempotent.
    const occurrenceKey = JSON.stringify(entry);
    const occurrence = occurrences.get(occurrenceKey) ?? 0;
    occurrences.set(occurrenceKey, occurrence + 1);
    const { bankReference, sourceId } = statementEntryIdentity(parsed, entry, occurrence);
    const decision = decisions.get(sourceId);

    if (decision?.action === 'SKIP') {
      userSkipped += 1;
      continue;
    }

    const accountNumber = normalizeBankAccount(entry.payeeAccountNumber);
    const isIncome = entry.type === 'INCOME';
    let matchedPartner: MatchablePartner | null = null;
    let matchedSupplier: MatchableSupplier | null = null;
    let matchedByAccount = false;
    let conflictReason: string | null = null;
    const hasCounterpartyOverride = decision?.counterpartyId !== undefined;
    const manuallySelected = typeof decision?.counterpartyId === 'string';
    // A party the office picked by hand wins over the account.
    const ownTransfer = !manuallySelected && isOwnTransfer(accountNumber);

    if (ownTransfer) {
      // Nobody owes or is owed anything, so there is no party and no bill to look for.
    } else if (isIncome) {
      if (manuallySelected) {
        matchedPartner = await prisma.partner.findUnique({
          where: { id: decision.counterpartyId! },
          select: {
            id: true,
            type: true,
            companyName: true,
            firstName: true,
            lastName: true,
            nickname: true,
          },
        });
        if (!matchedPartner) throw badRequest('Izabrani kupac za stavku izvoda ne postoji.');
      } else if (!hasCounterpartyOverride) {
        const resolution = await resolvePartnerForStatementEntry(entry.payeeName, accountNumber);
        matchedPartner = resolution.counterparty;
        matchedByAccount = resolution.matchedByAccount;
        conflictReason = resolution.conflictReason;
      }

      if (matchedPartner) {
        matchedPartners += 1;
      }
    } else {
      if (manuallySelected) {
        matchedSupplier = await prisma.supplier.findUnique({
          where: { id: decision.counterpartyId! },
          select: { id: true, name: true },
        });
        if (!matchedSupplier) throw badRequest('Izabrani dobavljač za stavku izvoda ne postoji.');
      } else if (!hasCounterpartyOverride) {
        const resolution = await findSupplierForStatementEntry(entry.payeeName, accountNumber);
        matchedSupplier = resolution.counterparty;
        matchedByAccount = resolution.matchedByAccount;
        conflictReason = resolution.conflictReason;
      }

      if (matchedSupplier) {
        matchedSuppliers += 1;
      }
    }

    const partnerName = matchedPartner ? partnerDisplayName(matchedPartner) : entry.payeeName;
    const supplierName = matchedSupplier?.name ?? entry.payeeName;
    const noteParts = [
      entry.purpose,
      entry.purposeCode ? `Šifra ${entry.purposeCode}` : null,
      entry.payeeReferenceNumber ? `Poziv ${entry.payeeReferenceNumber}` : null,
      accountNumber ? `Račun ${accountNumber}` : null,
      !matchedByAccount && matchedPartner && !manuallySelected ? 'Kupac povezan po nazivu' : null,
      !matchedByAccount && matchedSupplier && !manuallySelected
        ? 'Dobavljač povezan po nazivu'
        : null,
      manuallySelected ? 'Stranka ručno potvrđena pri uvozu' : null,
      hasCounterpartyOverride && !manuallySelected
        ? 'Povezivanje sa strankom isključeno pri uvozu'
        : null,
      decision?.allocate === false ? 'Zatvaranje računa isključeno pri uvozu' : null,
      conflictReason,
    ].filter(Boolean);

    const outcome = await financeWrite(async (tx) => {
      await assertAfterOpeningCutover(tx, {
        partnerId: matchedPartner?.id,
        supplierId: matchedSupplier?.id,
        occurredAt: parseDate(entry.occurredAt),
      });
      const { existing, storedSourceId } = await findImportedStatementEntry(tx, entry, sourceId);

      if (existing) {
        if (isIncome && matchedPartner && !existing.partnerId) {
          await tx.financeTransaction.update({
            where: { id: existing.id },
            data: {
              partner: partnerName ?? null,
              partnerId: matchedPartner.id,
            },
          });
        }

        if (!isIncome && matchedSupplier && !existing.supplierId) {
          await tx.financeTransaction.update({
            where: { id: existing.id },
            data: {
              supplier: supplierName ?? null,
              supplierId: matchedSupplier.id,
            },
          });
        }

        const record = await tx.financeTransaction.findUniqueOrThrow({
          where: { id: existing.id },
          include: transactionInclude,
        });
        if (!ownTransfer) await reconcileStatement(tx, record, entry.payeeReferenceNumber);
        return {
          duplicate: true,
          record: await tx.financeTransaction.findUniqueOrThrow({
            where: { id: existing.id },
            include: transactionInclude,
          }),
        };
      }

      const record = await tx.financeTransaction.create({
        data: {
          organizationId: requireOrganizationId(),
          type: entry.type,
          category: ownTransfer
            ? 'TRANSFER'
            : inferStatementCategory(entry.type, entry.payeeName, entry.purpose),
          amount: entry.amount,
          occurredAt: parseDate(entry.occurredAt),
          paymentMethod: 'ACCOUNT',
          note: noteParts.join(' · ') || null,
          supplier: isIncome ? null : (supplierName ?? null),
          supplierId: isIncome ? null : (matchedSupplier?.id ?? null),
          partner: isIncome ? (partnerName ?? null) : null,
          partnerId: isIncome ? (matchedPartner?.id ?? null) : null,
          route: null,
          vehicleId: null,
          driverId: null,
          contractId: null,
          isAdvance: false,
          advanceType: null,
          status: 'SETTLED',
          sourceType: 'BANK_STATEMENT',
          sourceId: storedSourceId,
          statementNumber: parsed.statementNumber,
          bankReference,
          linkedTransactionId: null,
        },
        include: transactionInclude,
      });

      // The office may keep a row off the proposed invoices and link it by hand later.
      if (decision?.allocate !== false && !ownTransfer) {
        await reconcileStatement(tx, record, entry.payeeReferenceNumber);
      }
      return {
        duplicate: false,
        record: await tx.financeTransaction.findUniqueOrThrow({
          where: { id: record.id },
          include: transactionInclude,
        }),
      };
    }, STATEMENT_ROW_WRITE_OPTIONS);
    const shouldRememberAccount =
      decision?.rememberAccount === true &&
      !matchedByAccount &&
      accountNumber !== null &&
      !isSharedTreasuryAccountNumber(accountNumber);

    if (shouldRememberAccount && accountNumber && matchedPartner) {
      await prisma.partnerBankAccount
        .create({
          data: {
            organizationId: requireOrganizationId(),
            partnerId: matchedPartner.id,
            accountNumber,
          },
        })
        .catch(() => null);
    } else if (shouldRememberAccount && accountNumber && matchedSupplier) {
      await rememberSupplierBankAccount(matchedSupplier.id, accountNumber);
    }
    const dto = toTransactionDto(outcome.record);
    if (dto.allocatedAmount > MONEY_EPSILON) allocated += 1;
    if (dto.unallocatedAmount > MONEY_EPSILON && !isUnallocatableCategory(dto.category)) {
      unallocated += 1;
    }
    if (outcome.duplicate) duplicateSkipped += 1;
    else imported.push(outcome.record);
  }

  logger.info('Bank statement XML imported', {
    statementNumber: parsed.statementNumber,
    imported: imported.length,
    duplicateSkipped,
    invalidSkipped,
    matchedSuppliers,
  });

  return {
    statementNumber: parsed.statementNumber,
    accountNumber: normalizeBankAccount(parsed.accountNumber),
    imported: imported.length,
    skipped: duplicateSkipped + invalidSkipped + userSkipped,
    userSkipped,
    duplicateSkipped,
    invalidSkipped,
    matchedPartners,
    matchedSuppliers,
    allocated,
    unallocated,
    transactions: imported.map((record) => toTransactionDto(record)),
  };
};

export const loadStatementAllocationTargets = async (
  tx: TransactionClient,
  input: {
    type: TransactionType;
    supplierId: string | null;
    partnerId: string | null;
    occurredAt: Date;
  },
): Promise<StatementAllocationTarget[]> => {
  const targets: StatementAllocationTarget[] = [];
  const opening =
    input.partnerId || input.supplierId
      ? await tx.openingBalance.findMany({
          where: {
            status: 'CONFIRMED',
            kind: 'DEBT',
            asOfDate: { lt: input.occurredAt },
            ...(input.type === 'INCOME'
              ? { partnerId: input.partnerId }
              : { supplierId: input.supplierId }),
          },
        })
      : [];
  const openingAllocated = await allocatedByTarget(
    'OPENING_BALANCE',
    opening.map((row) => row.id),
    tx,
  );
  for (const row of opening)
    targets.push({
      targetType: 'OPENING_BALANCE',
      targetId: row.id,
      reference: null,
      issuedAt: row.asOfDate,
      remainingAmount: roundMoney(row.amount - (openingAllocated.get(row.id) ?? 0)),
    });

  if (input.type === 'EXPENSE' && input.supplierId) {
    const supplier = await tx.supplier.findUniqueOrThrow({ where: { id: input.supplierId } });
    const expenses = await tx.companyExpense.findMany({
      where: {
        OR: [
          { supplierId: supplier.id },
          { supplierId: null, supplier: { equals: supplier.name, mode: 'insensitive' } },
        ],
        paidAt: null,
        paymentMethod: 'ACCOUNT',
        issuedAt: { lte: input.occurredAt },
      },
    });
    const allocated = await allocatedByTarget(
      'COMPANY_EXPENSE',
      expenses.map((expense) => expense.id),
      tx,
    );
    for (const expense of expenses) {
      targets.push({
        targetType: 'COMPANY_EXPENSE',
        targetId: expense.id,
        reference: expense.invoiceNumber,
        issuedAt: expense.issuedAt,
        remainingAmount: roundMoney(expense.amountWithVat - (allocated.get(expense.id) ?? 0)),
      });
    }
  } else if (input.type === 'INCOME' && input.partnerId) {
    const partner = await tx.partner.findUniqueOrThrow({ where: { id: input.partnerId } });
    const names = [
      partner.companyName,
      partner.nickname,
      `${partner.firstName ?? ''} ${partner.lastName ?? ''}`.trim(),
    ].filter((name): name is string => Boolean(name));
    const trips = await tx.trip.findMany({
      where: {
        OR: [
          { partnerId: partner.id },
          ...names.map((name) => ({
            partnerId: null,
            clientName: { equals: name, mode: 'insensitive' as const },
          })),
        ],
        invoicedAt: { not: null, lte: input.occurredAt },
        invoiceVoidedAt: null,
        paymentMethod: 'ACCOUNT',
        // Statements are in dinars; EUR invoices are closed only by EUR payments.
        invoiceCurrency: 'RSD',
      },
    });
    const groups = new Map<string, typeof trips>();
    for (const trip of trips) {
      const key = trip.invoiceGroupId ?? trip.id;
      const group = groups.get(key) ?? [];
      group.push(trip);
      groups.set(key, group);
    }
    const singleAllocated = await allocatedByTarget(
      'TRIP_INVOICE',
      trips.filter((trip) => !trip.invoiceGroupId).map((trip) => trip.id),
      tx,
    );
    const seriesAllocated = await allocatedByTarget('TRIP_SERIES_INVOICE', [...groups.keys()], tx);
    const invoiceNumbers = new Map(
      (
        await tx.tripBillingDocument.findMany({
          where: { tripId: { in: trips.map((trip) => trip.id) }, type: 'RACUN', voidedAt: null },
          select: { tripId: true, documentNumber: true },
        })
      ).map((document) => [document.tripId, document.documentNumber]),
    );
    for (const [targetId, group] of groups) {
      const first = group[0]!;
      if (group.some((trip) => trip.paidAt !== null)) continue;
      if (first.invoiceGroupId) {
        const count = await tx.trip.count({ where: { invoiceGroupId: first.invoiceGroupId } });
        if (count !== group.length) continue;
      }
      const allocated =
        (first.invoiceGroupId ? seriesAllocated : singleAllocated).get(targetId) ?? 0;
      targets.push({
        targetType: first.invoiceGroupId ? 'TRIP_SERIES_INVOICE' : 'TRIP_INVOICE',
        targetId,
        reference: first.referenceNumber,
        // A series month goes to SEF under its earliest trip's RC number.
        invoiceNumber:
          [...group]
            .sort((left, right) => left.departureDate.getTime() - right.departureDate.getTime())
            .map((trip) => invoiceNumbers.get(trip.id))
            .find(Boolean) ?? null,
        issuedAt: first.invoicedAt!,
        remainingAmount: roundMoney(
          group.reduce((sum, trip) => sum + (trip.invoiceGrossAmount ?? trip.price ?? 0), 0) -
            allocated,
        ),
      });
    }
  }

  return targets;
};

/**
 * Whether the customer or supplier has an earlier statement payment that is still not fully
 * linked. A later payment without a reference must then not pay the oldest bill on its own: that
 * bill may be the one the earlier payment was for.
 */
const hasOlderUnallocatedPayment = async (
  tx: TransactionClient,
  input: {
    id?: string;
    type: TransactionType;
    supplierId: string | null;
    partnerId: string | null;
    occurredAt: Date;
  },
): Promise<boolean> => {
  const counterpartyId = input.type === 'INCOME' ? input.partnerId : input.supplierId;
  if (!counterpartyId) return false;
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT t.id FROM transactions t
    LEFT JOIN payment_allocations a ON a."transactionId" = t.id
    WHERE t."organizationId" = ${requireOrganizationId()}
      AND t."sourceType" = 'BANK_STATEMENT'
      AND t.type::text = ${input.type}
      AND t.currency::text = 'RSD'
      AND t.category::text NOT IN ('TRANSFER', 'VAT')
      AND (t."partnerId" = ${counterpartyId} OR t."supplierId" = ${counterpartyId})
      AND t."occurredAt" < ${input.occurredAt}
      AND t.id <> ${input.id ?? ''}
    GROUP BY t.id
    HAVING t.amount - COALESCE(SUM(a.amount + COALESCE(a."exchangeDifference", 0)), 0) > 0.005
    LIMIT 1
  `;
  return rows.length > 0;
};

const reconcileStatement = async (
  tx: TransactionClient,
  transaction: FinanceTransactionRecord,
  reference: string | null = transaction.note?.match(/(?:^| · )Poziv ([^·]+)/)?.[1]?.trim() ?? null,
): Promise<void> => {
  const available = toTransactionDto(transaction).unallocatedAmount;
  if (available <= MONEY_EPSILON) return;
  const targets = await loadStatementAllocationTargets(tx, transaction);
  const oldestFirst =
    hasPaymentReference(reference) || !(await hasOlderUnallocatedPayment(tx, transaction));
  for (const allocation of planStatementAllocations(available, targets, reference, {
    oldestFirst,
  })) {
    await tx.paymentAllocation.upsert({
      where: {
        transactionId_targetType_targetId: {
          transactionId: transaction.id,
          targetType: allocation.targetType,
          targetId: allocation.targetId,
        },
      },
      create: {
        transactionId: transaction.id,
        targetType: allocation.targetType,
        targetId: allocation.targetId,
        amount: allocation.amount,
        note: AUTO_ALLOCATION_NOTE,
      },
      update: { amount: { increment: allocation.amount } },
    });
    await recordFinanceAudit(tx, transaction.id, 'ALLOCATION_CREATED', {
      ...allocation,
      origin: 'BANK_STATEMENT',
    });
    // Attach legacy documents to the same master record as the payment.
    if (allocation.targetType === 'COMPANY_EXPENSE') {
      await tx.companyExpense.updateMany({
        where: { id: allocation.targetId, supplierId: null },
        data: { supplierId: transaction.supplierId },
      });
    } else if (allocation.targetType !== 'OPENING_BALANCE') {
      await tx.trip.updateMany({
        where: {
          ...(allocation.targetType === 'TRIP_INVOICE'
            ? { id: allocation.targetId }
            : { invoiceGroupId: allocation.targetId }),
          partnerId: null,
        },
        data: { partnerId: transaction.partnerId },
      });
    }
    await refreshTargetPaidAt(
      allocation.targetType,
      allocation.targetId,
      transaction.occurredAt,
      tx,
    );
  }
};

export const previewBankStatementXml = async (
  rawInput: BankStatementXmlImportInput,
): Promise<BankStatementPreviewResult> => {
  const input: BankStatementXmlImportRequest = bankStatementXmlImportSchema.parse(rawInput);
  const parsed = parseBankStatementXml(input.xml);
  assertDinarStatement(parsed);

  if (parsed.entries.length === 0) {
    throw badRequest('XML ne sadrži stavke izvoda.');
  }

  // Preview only reads data; do not hold an interactive transaction open for the
  // whole statement. Import rechecks duplicates and allocations inside financeWrite.
  const rows: BankStatementPreviewResult['rows'] = [];
  const occurrences = new Map<string, number>();
  const seenSourceIds = new Set<string>();
  const plannedByTarget = new Map<string, number>();
  // Earliest date of a row in this statement left not fully linked, per customer or supplier.
  const leftUnallocatedSince = new Map<string, number>();

  const isOwnTransfer = await ownTransferCheck(parsed.accountNumber);

  for (const [index, entry] of parsed.entries.entries()) {
    const accountNumber = normalizeBankAccount(entry.payeeAccountNumber);
    const ownTransfer = isOwnTransfer(accountNumber);
    const category = ownTransfer
      ? 'TRANSFER'
      : inferStatementCategory(entry.type, entry.payeeName, entry.purpose);

    if (!isValidStatementEntry(entry)) {
      rows.push({
        id: `invalid-${index + 1}`,
        type: entry.type,
        category,
        amount: entry.amount,
        occurredAt: entry.occurredAt,
        payeeName: entry.payeeName,
        accountNumber,
        reference: entry.payeeReferenceNumber,
        purpose: entry.purpose,
        counterpartyId: null,
        counterpartyName: null,
        matchMethod: 'NONE',
        matchReason: 'Stavka nema ispravan datum ili pozitivan iznos.',
        willRememberAccount: false,
        allocations: [],
        allocatedAmount: 0,
        unallocatedAmount: Number.isFinite(entry.amount) ? entry.amount : 0,
        status: 'INVALID',
      });
      continue;
    }

    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          account: canonicalBankAccount(parsed.accountNumber),
          statement: parsed.statementNumber,
          entry,
        }),
      )
      .digest('hex');
    const occurrence = occurrences.get(fingerprint) ?? 0;
    occurrences.set(fingerprint, occurrence + 1);
    const bankReference = entry.fitId ?? `xml:${fingerprint}:${occurrence}`;
    const sourceId = `bank:${canonicalBankAccount(parsed.accountNumber)}:${bankReference}`;
    const duplicate =
      seenSourceIds.has(sourceId) ||
      Boolean((await findImportedStatementEntry(prisma, entry, sourceId)).existing);
    seenSourceIds.add(sourceId);

    let counterpartyId: string | null = null;
    let counterpartyName: string | null = null;
    let matchMethod: BankStatementPreviewResult['rows'][number]['matchMethod'] = 'NONE';
    let conflictReason: string | null = null;

    if (ownTransfer) {
      // Left without a party, as the import leaves it.
    } else if (entry.type === 'INCOME') {
      const resolution = await resolvePartnerForStatementEntry(entry.payeeName, accountNumber);
      const partner = resolution.counterparty;
      conflictReason = resolution.conflictReason;
      if (partner) matchMethod = resolution.matchedByAccount ? 'BANK_ACCOUNT' : 'NAME';
      counterpartyId = partner?.id ?? null;
      counterpartyName = partner ? partnerDisplayName(partner) : null;
    } else {
      const resolution = await findSupplierForStatementEntry(entry.payeeName, accountNumber);
      const supplier = resolution.counterparty;
      conflictReason = resolution.conflictReason;
      counterpartyId = supplier?.id ?? null;
      counterpartyName = supplier?.name ?? null;
      if (supplier) matchMethod = resolution.matchedByAccount ? 'BANK_ACCOUNT' : 'NAME';
    }

    if (duplicate) {
      rows.push({
        id: sourceId,
        type: entry.type,
        category,
        amount: entry.amount,
        occurredAt: entry.occurredAt,
        payeeName: entry.payeeName,
        accountNumber,
        reference: entry.payeeReferenceNumber,
        purpose: entry.purpose,
        counterpartyId,
        counterpartyName,
        matchMethod,
        matchReason: 'Stavka sa istom bankarskom referencom je već u evidenciji.',
        willRememberAccount: false,
        allocations: [],
        allocatedAmount: 0,
        unallocatedAmount: 0,
        status: 'DUPLICATE',
      });
      continue;
    }

    if (ownTransfer) {
      rows.push({
        id: sourceId,
        type: entry.type,
        category,
        amount: entry.amount,
        occurredAt: entry.occurredAt,
        payeeName: entry.payeeName,
        accountNumber,
        reference: entry.payeeReferenceNumber,
        purpose: entry.purpose,
        counterpartyId,
        counterpartyName,
        matchMethod,
        matchReason: 'Prenos između sopstvenih računa: ne ulazi u prihode i troškove.',
        willRememberAccount: false,
        allocations: [],
        allocatedAmount: 0,
        unallocatedAmount: 0,
        status: 'READY',
      });
      continue;
    }

    const targets = conflictReason
      ? []
      : await loadStatementAllocationTargets(prisma, {
          type: entry.type,
          supplierId: entry.type === 'EXPENSE' ? counterpartyId : null,
          partnerId: entry.type === 'INCOME' ? counterpartyId : null,
          occurredAt: parseDate(entry.occurredAt),
        });
    const adjustedTargets = targets.map((target) => ({
      ...target,
      remainingAmount: roundMoney(
        target.remainingAmount -
          (plannedByTarget.get(`${target.targetType}:${target.targetId}`) ?? 0),
      ),
    }));
    const occurredAt = parseDate(entry.occurredAt);
    const counterpartyKey = `${entry.type}:${counterpartyId ?? ''}`;
    const oldestFirst =
      hasPaymentReference(entry.payeeReferenceNumber) ||
      !(
        (leftUnallocatedSince.get(counterpartyKey) ?? Infinity) < occurredAt.getTime() ||
        (await hasOlderUnallocatedPayment(prisma, {
          type: entry.type,
          supplierId: entry.type === 'EXPENSE' ? counterpartyId : null,
          partnerId: entry.type === 'INCOME' ? counterpartyId : null,
          occurredAt,
        }))
      );
    const plan = planStatementAllocations(
      entry.amount,
      adjustedTargets,
      entry.payeeReferenceNumber,
      { oldestFirst },
    );
    const allocations = [];

    for (const allocation of plan) {
      const key = `${allocation.targetType}:${allocation.targetId}`;
      plannedByTarget.set(key, (plannedByTarget.get(key) ?? 0) + allocation.amount);
      const target = await getSettlementTarget(allocation.targetType, allocation.targetId);
      allocations.push({
        targetType: allocation.targetType,
        targetId: allocation.targetId,
        label: target.label,
        counterparty: target.counterparty,
        amount: allocation.amount,
      });
    }

    const allocatedAmount = roundMoney(
      allocations.reduce((sum, allocation) => sum + allocation.amount, 0),
    );
    const unallocatedAmount = roundMoney(entry.amount - allocatedAmount);
    if (counterpartyId && unallocatedAmount > MONEY_EPSILON) {
      leftUnallocatedSince.set(
        counterpartyKey,
        Math.min(leftUnallocatedSince.get(counterpartyKey) ?? Infinity, occurredAt.getTime()),
      );
    }
    const status = conflictReason
      ? 'REVIEW'
      : allocatedAmount <= MONEY_EPSILON
        ? 'UNALLOCATED'
        : unallocatedAmount > MONEY_EPSILON
          ? 'PARTIAL'
          : matchMethod === 'NAME'
            ? 'REVIEW'
            : 'READY';
    // Preview never promises to learn a name match. The user confirms account learning per row.
    const canRememberAccount = false;
    const counterpartyReason = conflictReason
      ? conflictReason
      : matchMethod === 'BANK_ACCOUNT'
        ? 'Partner je pronađen po bankovnom računu.'
        : matchMethod === 'NAME'
          ? 'Partner je pronađen samo po nazivu.'
          : 'Partner ili dobavljač nije pronađen.';
    const matchReason =
      !conflictReason && !oldestFirst && allocatedAmount <= MONEY_EPSILON
        ? `${counterpartyReason} Uplata nema poziv na broj, a ranija uplata iste stranke još nije povezana: povežite je ručno.`
        : counterpartyReason;

    rows.push({
      id: sourceId,
      type: entry.type,
      category,
      amount: entry.amount,
      occurredAt: entry.occurredAt,
      payeeName: entry.payeeName,
      accountNumber,
      reference: entry.payeeReferenceNumber,
      purpose: entry.purpose,
      counterpartyId,
      counterpartyName,
      matchMethod,
      matchReason,
      willRememberAccount: canRememberAccount,
      allocations,
      allocatedAmount,
      unallocatedAmount,
      status,
    });
  }

  return {
    statementNumber: parsed.statementNumber,
    accountNumber: normalizeBankAccount(parsed.accountNumber),
    rows,
    summary: {
      total: rows.length,
      ready: rows.filter((row) => row.status === 'READY').length,
      review: rows.filter((row) => row.status === 'REVIEW').length,
      partial: rows.filter((row) => row.status === 'PARTIAL').length,
      unallocated: rows.filter((row) => row.status === 'UNALLOCATED').length,
      duplicates: rows.filter((row) => row.status === 'DUPLICATE').length,
      invalid: rows.filter((row) => row.status === 'INVALID').length,
    },
  };
};

export const updateTransaction = async (
  id: string,
  input: TransactionWriteRequest,
): Promise<TransactionDto> => {
  const existing = await prisma.financeTransaction.findUnique({ where: { id } });

  if (!existing) {
    throw notFound('Transakcija nije pronađena.');
  }

  if (existing.sourceType !== 'MANUAL') {
    throw conflict('Automatska transakcija se menja izvornim zapisom, ne ručno.');
  }

  if (existing.status === 'SETTLED') {
    throw conflict('Razdužena transakcija se ne može menjati.');
  }

  if (await prisma.paymentAllocation.count({ where: { transactionId: id } }))
    throw conflict('Prvo poništite povezivanja ove uplate sa računima.');

  await assertReferencesExist(input);

  const data = await toManualWriteData(input);
  const record = await financeWrite(async (tx) => {
    await assertAfterOpeningCutover(tx, data);
    return tx.financeTransaction.update({ where: { id }, data, include: transactionInclude });
  });

  logger.info('Transaction updated', { transactionId: id });

  return toTransactionDto(record);
};

export const updateBankStatementEntry = async (
  id: string,
  input: BankStatementEntryWriteRequest,
): Promise<TransactionDto> => {
  await assertReferencesExist(input);
  const data = await toBankStatementWriteData(input);
  return financeWrite(async (tx) => {
    await assertAfterOpeningCutover(tx, data);
    const existing = await tx.financeTransaction.findUnique({
      where: { id },
      include: transactionInclude,
    });
    if (!existing) throw notFound('Stavka izvoda nije pronađena.');
    if (existing.sourceType !== 'BANK_STATEMENT')
      throw conflict('Samo stavke izvoda se menjaju iz ovog dela finansija.');
    if (
      existing.paymentAllocations.length > 0 &&
      (existing.amount !== data.amount ||
        existing.type !== data.type ||
        existing.partnerId !== data.partnerId ||
        existing.supplierId !== data.supplierId ||
        toIsoDate(existing.occurredAt) !== input.occurredAt)
    )
      throw conflict('Rasknjiženoj stavci nije moguće menjati iznos, smer, datum ili stranku.');
    const record = await tx.financeTransaction.update({
      where: { id },
      data: {
        ...data,
        sourceId: existing.sourceId,
        linkedTransactionId: existing.linkedTransactionId,
      },
      include: transactionInclude,
    });
    await reconcileStatement(tx, record);
    return toTransactionDto(
      await tx.financeTransaction.findUniqueOrThrow({ where: { id }, include: transactionInclude }),
    );
  });
};

export const deleteTransaction = async (id: string): Promise<DeleteTransactionResult> =>
  financeWrite(async (tx) => {
    const existing = await tx.financeTransaction.findUnique({
      where: { id },
      select: { id: true, sourceType: true, isAdvance: true, status: true },
    });

    if (!existing) {
      throw notFound('Transakcija nije pronađena.');
    }

    if (existing.sourceType !== 'MANUAL' && existing.sourceType !== 'BANK_STATEMENT') {
      throw conflict('Automatska transakcija se briše brisanjem izvornog zapisa.');
    }

    const linkedAdvances = await tx.financeTransaction.count({
      where: { linkedTransactionId: id },
    });

    if (linkedAdvances > 0) {
      await tx.financeTransaction.updateMany({
        where: { linkedTransactionId: id },
        data: { linkedTransactionId: null, status: 'OPEN' },
      });
    }

    const allocations = await tx.paymentAllocation.findMany({ where: { transactionId: id } });
    await recordFinanceAudit(tx, id, 'PAYMENT_DELETED', { existing, allocations });
    await tx.financeTransaction.delete({ where: { id } });
    for (const allocation of allocations) {
      await refreshTargetPaidAt(allocation.targetType, allocation.targetId, new Date(), tx);
    }
    logger.info('Transaction deleted', { transactionId: id, reopenedAdvances: linkedAdvances });

    return { id, deleted: true };
  });

export const listUnsettledAdvances = async (
  query: UnsettledAdvancesQuery,
): Promise<UnsettledAdvancesDto> => {
  const records = await prisma.financeTransaction.findMany({
    where: {
      advanceType: 'SUPPLIER_ADVANCE',
      status: 'OPEN',
      ...(query.supplier
        ? { supplier: { equals: query.supplier, mode: 'insensitive' as const } }
        : { supplier: { not: null } }),
    },
    include: transactionInclude,
    orderBy: [{ supplier: 'asc' }, { occurredAt: 'asc' }],
  });

  const bySupplier = new Map<string, FinanceTransactionRecord[]>();

  for (const record of records) {
    const key = record.supplier?.trim() || 'Bez dobavljača';
    const group = bySupplier.get(key) ?? [];
    group.push(record);
    bySupplier.set(key, group);
  }

  const groups: UnsettledAdvanceGroupDto[] = [...bySupplier.entries()].map(
    ([supplier, advances]) => ({
      supplier,
      total: advances.reduce((sum, row) => sum + row.amount, 0),
      count: advances.length,
      advances: advances.map((row) => toTransactionDto(row)),
    }),
  );

  return { groups };
};

export const settleAdvances = async (
  input: SettleAdvancesRequest,
): Promise<SettleAdvancesResult> => {
  const where = {
    advanceType: 'SUPPLIER_ADVANCE' as const,
    status: 'OPEN' as const,
    supplier: { equals: input.supplier, mode: 'insensitive' as const },
    ...(input.advanceIds ? { id: { in: input.advanceIds } } : {}),
    ...(input.from || input.to
      ? {
          occurredAt: {
            ...(input.from ? { gte: parseDate(input.from) } : {}),
            ...(input.to ? { lte: parseDate(input.to) } : {}),
          },
        }
      : {}),
  };

  const advances = await prisma.financeTransaction.findMany({
    where,
    orderBy: { occurredAt: 'asc' },
  });

  if (advances.length === 0) {
    throw badRequest('Nema nerazduženih avansa za ovog dobavljača u izabranom periodu.');
  }

  if (
    advances.some(
      (advance) =>
        advance.advanceType !== 'SUPPLIER_ADVANCE' ||
        !advance.isAdvance ||
        !advance.supplier?.trim(),
    )
  ) {
    throw badRequest('Vozačke akontacije se ne razdužuju kroz avanse dobavljača.');
  }

  if (input.advanceIds && input.advanceIds.length !== advances.length) {
    throw badRequest('Neki od izabranih avansa nisu nerazduženi ili ne pripadaju dobavljaču.');
  }

  const settledTotal = advances.reduce((sum, row) => sum + row.amount, 0);
  const amount = input.amount ?? settledTotal;
  const note = input.note ?? `${input.supplier.toUpperCase()} ISPLAĆENO`;
  const supplierId = await findSupplierIdByName(input.supplier);

  const settlement = await prisma.$transaction(async (tx) => {
    const created = await tx.financeTransaction.create({
      data: {
        organizationId: requireOrganizationId(),
        type: 'EXPENSE',
        category: 'FUEL',
        amount,
        occurredAt: parseDate(input.occurredAt),
        paymentMethod: input.paymentMethod,
        note,
        supplier: input.supplier,
        supplierId,
        isAdvance: false,
        advanceType: null,
        status: 'SETTLED',
        sourceType: 'MANUAL',
        sourceId: null,
      },
      include: transactionInclude,
    });

    await tx.financeTransaction.updateMany({
      where: { id: { in: advances.map((row) => row.id) } },
      data: { linkedTransactionId: created.id, status: 'SETTLED' },
    });

    return created;
  });

  logger.info('Advances settled', {
    settlementId: settlement.id,
    supplier: input.supplier,
    settledCount: advances.length,
    settledTotal,
  });

  return {
    settlement: toTransactionDto(settlement),
    settledCount: advances.length,
    settledTotal,
  };
};

const roundMoney = (value: number): number => Math.round(value * 100) / 100;

export const toPaymentAllocationDto = (record: {
  id: string;
  transactionId: string;
  targetType: SettlementTargetType;
  targetId: string;
  amount: number;
  currencyAmount: number | null;
  exchangeDifference: number | null;
  note: string | null;
  createdAt: Date;
  updatedAt: Date;
}): PaymentAllocationDto => ({
  id: record.id,
  transactionId: record.transactionId,
  targetType: record.targetType,
  targetId: record.targetId,
  amount: record.amount,
  currencyAmount: record.currencyAmount,
  exchangeDifference: record.exchangeDifference,
  note: record.note,
  createdAt: record.createdAt.toISOString(),
  updatedAt: record.updatedAt.toISOString(),
});

const targetTypeForTransactionType = (type: 'INCOME' | 'EXPENSE'): SettlementTargetType[] =>
  type === 'EXPENSE'
    ? ['COMPANY_EXPENSE', 'OPENING_BALANCE', 'VAT_RETURN']
    : ['TRIP_INVOICE', 'TRIP_SERIES_INVOICE', 'OPENING_BALANCE', 'VAT_RETURN'];

/** A VAT payment pays a "za uplatu" return; a VAT refund closes a "za povraćaj" return. */
const vatReturnKindForTransactionType = (type: TransactionType) =>
  type === 'EXPENSE' ? ('PAYABLE' as const) : ('REFUND' as const);

const listVatReturnTargets = async (
  type: TransactionType,
  search: string | undefined,
): Promise<SettlementTargetDto[]> => {
  const records = await prisma.vatReturn.findMany({
    where: { kind: vatReturnKindForTransactionType(type) },
    orderBy: [{ year: 'asc' }, { month: 'asc' }],
  });
  const settled = await settledByVatReturn(records.map((record) => record.id));
  const needle = search ? normalizeMatchText(search) : '';

  return records
    .map((record): SettlementTargetDto => {
      const allocatedAmount = roundMoney(settled.get(record.id) ?? 0);

      return {
        targetType: 'VAT_RETURN',
        targetId: record.id,
        counterpartyId: null,
        recommended: false,
        label: vatReturnLabel(record),
        counterparty: 'Poreska uprava',
        issuedAt: toIsoDate(record.filedAt ?? vatReturnPeriodEnd(record)),
        dueDate: null,
        totalAmount: record.amount,
        allocatedAmount,
        remainingAmount: roundMoney(record.amount - allocatedAmount),
        ...DINAR_TARGET,
      };
    })
    .filter(
      (target) =>
        target.remainingAmount > MONEY_EPSILON &&
        (!needle || normalizeMatchText(`${target.label} ${target.counterparty}`).includes(needle)),
    );
};

const allocatedByTarget = async (
  targetType: SettlementTargetType,
  targetIds: string[],
  tx: TransactionClient = prisma,
): Promise<Map<string, number>> => {
  if (targetIds.length === 0) {
    return new Map();
  }

  const rows = await tx.paymentAllocation.groupBy({
    by: ['targetId'],
    where: { targetType, targetId: { in: targetIds } },
    _sum: { amount: true },
  });

  return new Map(rows.map((row) => [row.targetId, row._sum.amount ?? 0]));
};

const allocatedCurrencyByTarget = async (
  targetType: SettlementTargetType,
  targetIds: string[],
  tx: TransactionClient = prisma,
): Promise<Map<string, number>> => {
  if (targetIds.length === 0) {
    return new Map();
  }

  const rows = await tx.paymentAllocation.groupBy({
    by: ['targetId'],
    where: { targetType, targetId: { in: targetIds } },
    _sum: { currencyAmount: true },
  });

  return new Map(rows.map((row) => [row.targetId, row._sum.currencyAmount ?? 0]));
};

type TargetCurrencyFields = Pick<
  SettlementTargetDto,
  'currency' | 'exchangeRate' | 'currencyTotalAmount' | 'currencyRemainingAmount'
>;

const DINAR_TARGET: TargetCurrencyFields = {
  currency: 'RSD',
  exchangeRate: null,
  currencyTotalAmount: null,
  currencyRemainingAmount: null,
};

const tripTargetCurrency = (
  trip: {
    invoiceCurrency: Currency;
    invoiceExchangeRate: number | null;
    invoiceCurrencyGrossAmount: number | null;
  },
  allocatedCurrency: number,
): TargetCurrencyFields =>
  trip.invoiceCurrency === 'RSD'
    ? DINAR_TARGET
    : {
        currency: trip.invoiceCurrency,
        exchangeRate: trip.invoiceExchangeRate,
        currencyTotalAmount: trip.invoiceCurrencyGrossAmount,
        currencyRemainingAmount: roundMoney(
          (trip.invoiceCurrencyGrossAmount ?? 0) - allocatedCurrency,
        ),
      };

const settlementTargetSearch = (query: string | undefined): string | undefined =>
  query?.trim() ? query.trim() : undefined;

interface PreferredSettlementCounterparty {
  id: string | null;
  name: string | null;
}

const matchesPreferredCounterparty = (
  candidateId: string | null,
  candidateName: string,
  preferred: PreferredSettlementCounterparty | null,
): boolean => {
  if (!preferred) return false;
  if (preferred.id && candidateId === preferred.id) return true;

  return Boolean(
    preferred.name && normalizeMatchText(candidateName) === normalizeMatchText(preferred.name),
  );
};

const listCompanyExpenseSettlementTargets = async (
  query: ListSettlementTargetsQuery,
  preferred: PreferredSettlementCounterparty | null,
  resultLimit: number | null = query.limit,
): Promise<SettlementTargetDto[]> => {
  const search = settlementTargetSearch(query.search);
  const records = await prisma.companyExpense.findMany({
    where: {
      paidAt: null,
      paymentMethod: 'ACCOUNT',
      ...(preferred?.id
        ? {
            AND: [
              {
                OR: [
                  { supplierId: preferred.id },
                  ...(preferred.name
                    ? [
                        {
                          supplierId: null,
                          supplier: { equals: preferred.name, mode: 'insensitive' as const },
                        },
                      ]
                    : []),
                ],
              },
            ],
          }
        : {}),
      ...(search
        ? {
            OR: [
              { supplier: { contains: search, mode: 'insensitive' } },
              { description: { contains: search, mode: 'insensitive' } },
              { invoiceNumber: { contains: search, mode: 'insensitive' } },
              ...amountSearch(search, ['amountWithVat']),
            ],
          }
        : {}),
    },
    orderBy: [{ issuedAt: 'desc' }, { createdAt: 'desc' }],
    ...(resultLimit === null ? {} : { take: Math.max(resultLimit * 4, resultLimit) }),
  });
  const allocated = await allocatedByTarget(
    'COMPANY_EXPENSE',
    records.map((record) => record.id),
  );

  const targets = records
    .map((record): SettlementTargetDto => {
      const allocatedAmount = roundMoney(allocated.get(record.id) ?? 0);
      const remainingAmount = roundMoney(record.amountWithVat - allocatedAmount);

      return {
        targetType: 'COMPANY_EXPENSE',
        targetId: record.id,
        counterpartyId: record.supplierId,
        recommended: matchesPreferredCounterparty(record.supplierId, record.supplier, preferred),
        label: [record.invoiceNumber ? `Račun ${record.invoiceNumber}` : null, record.description]
          .filter(Boolean)
          .join(' · '),
        counterparty: record.supplier,
        issuedAt: toIsoDate(record.issuedAt),
        dueDate: record.dueDate ? toIsoDate(record.dueDate) : null,
        totalAmount: record.amountWithVat,
        allocatedAmount,
        remainingAmount,
        ...DINAR_TARGET,
      };
    })
    .filter((target) => target.remainingAmount > MONEY_EPSILON)
    .sort((left, right) => Number(right.recommended) - Number(left.recommended));

  return resultLimit === null ? targets : targets.slice(0, resultLimit);
};

const tripCounterparty = (record: {
  clientName: string | null;
  partner: {
    type: string;
    companyName: string | null;
    firstName: string | null;
    lastName: string | null;
  } | null;
}): string => {
  if (record.clientName?.trim()) {
    return record.clientName.trim();
  }

  if (!record.partner) {
    return 'Bez kupca';
  }

  if (record.partner.type === 'INDIVIDUAL') {
    return (
      `${record.partner.firstName ?? ''} ${record.partner.lastName ?? ''}`.trim() || 'Bez kupca'
    );
  }

  return record.partner.companyName?.trim() || 'Bez kupca';
};

const tripLabel = (record: {
  referenceNumber: string | null;
  origin: string;
  destination: string;
  invoiceDescription: string | null;
}): string => {
  const route = `${record.origin} – ${record.destination}`;

  return [
    record.referenceNumber ? `RN ${record.referenceNumber}` : null,
    record.invoiceDescription?.trim() || route,
  ]
    .filter(Boolean)
    .join(' · ');
};

/** Saved due date of a trip invoice, or its invoice date plus the firm's payment days. */
const tripInvoiceDueDate = (
  trip: { invoicedAt: Date | null; invoiceDueDate: Date | null; departureDate: Date },
  paymentDays: number,
): string =>
  invoiceDueDate(
    toIsoDate(trip.invoicedAt ?? trip.departureDate),
    trip.invoiceDueDate ? toIsoDate(trip.invoiceDueDate) : null,
    paymentDays,
  );

const listTripInvoiceSettlementTargets = async (
  query: ListSettlementTargetsQuery,
  preferred: PreferredSettlementCounterparty | null,
  resultLimit: number | null = query.limit,
  /** Only invoices a payment in this currency can close; all when omitted. */
  currency?: Currency,
): Promise<SettlementTargetDto[]> => {
  const search = settlementTargetSearch(query.search);
  const trips = await prisma.trip.findMany({
    where: {
      invoicedAt: { not: null },
      invoiceVoidedAt: null,
      paidAt: null,
      paymentMethod: 'ACCOUNT',
      ...(currency ? { invoiceCurrency: currency } : {}),
      ...(preferred?.id
        ? {
            AND: [
              {
                OR: [
                  { partnerId: preferred.id },
                  ...(preferred.name
                    ? [
                        {
                          partnerId: null,
                          clientName: { equals: preferred.name, mode: 'insensitive' as const },
                        },
                      ]
                    : []),
                ],
              },
            ],
          }
        : {}),
      ...(search
        ? {
            OR: [
              { referenceNumber: { contains: search, mode: 'insensitive' } },
              { origin: { contains: search, mode: 'insensitive' } },
              { destination: { contains: search, mode: 'insensitive' } },
              { clientName: { contains: search, mode: 'insensitive' } },
              { invoiceDescription: { contains: search, mode: 'insensitive' } },
              { partner: { companyName: { contains: search, mode: 'insensitive' } } },
              ...amountSearch(search, ['invoiceGrossAmount', 'invoiceCurrencyGrossAmount']),
            ],
          }
        : {}),
    },
    include: {
      partner: { select: { type: true, companyName: true, firstName: true, lastName: true } },
    },
    orderBy: [{ invoicedAt: 'desc' }, { departureDate: 'desc' }],
    ...(resultLimit === null ? {} : { take: Math.max(resultLimit * 8, resultLimit) }),
  });

  const standalone = trips.filter((trip) => !trip.invoiceGroupId);
  const seriesGroups = new Map<string, typeof trips>();

  for (const trip of trips) {
    if (!trip.invoiceGroupId) {
      continue;
    }

    const group = seriesGroups.get(trip.invoiceGroupId) ?? [];
    group.push(trip);
    seriesGroups.set(trip.invoiceGroupId, group);
  }

  const paymentDays = await getInvoicePaymentDays();
  const standaloneAllocated = await allocatedByTarget(
    'TRIP_INVOICE',
    standalone.map((trip) => trip.id),
  );
  const standaloneCurrencyAllocated = await allocatedCurrencyByTarget(
    'TRIP_INVOICE',
    standalone.filter((trip) => trip.invoiceCurrency !== 'RSD').map((trip) => trip.id),
  );
  const seriesAllocated = await allocatedByTarget('TRIP_SERIES_INVOICE', [...seriesGroups.keys()]);

  const tripTargets = standalone.map((trip): SettlementTargetDto => {
    const totalAmount = trip.invoiceGrossAmount ?? trip.price ?? 0;
    const allocatedAmount = roundMoney(standaloneAllocated.get(trip.id) ?? 0);

    return {
      targetType: 'TRIP_INVOICE',
      targetId: trip.id,
      counterpartyId: trip.partnerId,
      recommended: matchesPreferredCounterparty(trip.partnerId, tripCounterparty(trip), preferred),
      label: tripLabel(trip),
      counterparty: tripCounterparty(trip),
      issuedAt: toIsoDate(trip.invoicedAt ?? trip.departureDate),
      dueDate: tripInvoiceDueDate(trip, paymentDays),
      totalAmount,
      allocatedAmount,
      remainingAmount: roundMoney(totalAmount - allocatedAmount),
      ...tripTargetCurrency(trip, standaloneCurrencyAllocated.get(trip.id) ?? 0),
    };
  });

  const seriesTargets = [...seriesGroups.entries()].map(([groupId, group]): SettlementTargetDto => {
    const first = group[0];
    const totalAmount = roundMoney(
      group.reduce((sum, trip) => sum + (trip.invoiceGrossAmount ?? trip.price ?? 0), 0),
    );
    const allocatedAmount = roundMoney(seriesAllocated.get(groupId) ?? 0);

    return {
      targetType: 'TRIP_SERIES_INVOICE',
      targetId: groupId,
      counterpartyId: first?.partnerId ?? null,
      recommended: first
        ? matchesPreferredCounterparty(first.partnerId, tripCounterparty(first), preferred)
        : false,
      dueDate: first ? tripInvoiceDueDate(first, paymentDays) : null,
      label: first
        ? `${tripLabel(first)} · serija ${group.length} dana`
        : `Serijska faktura ${groupId}`,
      counterparty: first ? tripCounterparty(first) : 'Bez kupca',
      issuedAt: first ? toIsoDate(first.invoicedAt ?? first.departureDate) : '',
      totalAmount,
      allocatedAmount,
      remainingAmount: roundMoney(totalAmount - allocatedAmount),
      ...DINAR_TARGET,
    };
  });

  const targets = [...tripTargets, ...seriesTargets]
    .filter((target) => target.totalAmount > MONEY_EPSILON)
    .filter((target) => target.remainingAmount > MONEY_EPSILON)
    .sort(
      (left, right) =>
        Number(right.recommended) - Number(left.recommended) ||
        right.issuedAt.localeCompare(left.issuedAt),
    );

  return resultLimit === null ? targets : targets.slice(0, resultLimit);
};

export const listAllSettlementTargets = async (
  type: 'INCOME' | 'EXPENSE',
): Promise<SettlementTargetDto[]> => {
  const query: ListSettlementTargetsQuery = { type, search: undefined, limit: 100 };

  const invoices =
    type === 'INCOME'
      ? await listTripInvoiceSettlementTargets(query, null, null)
      : await listCompanyExpenseSettlementTargets(query, null, null);
  return [...(await listOpeningDebtTargets(type, null)), ...invoices];
};

/** Bills and account invoices that have no supply date yet, oldest first. */
/** Statement numbers skipped between two imported statements: a statement nobody imported. */
export const getMissingBankStatements = async (): Promise<MissingBankStatementsDto> => {
  const rows = await prisma.$queryRaw<
    Array<{ account: string | null; statementNumber: string; firstDate: Date; lastDate: Date }>
  >`
    SELECT
      CASE WHEN "sourceId" LIKE 'bank:%' THEN NULLIF(split_part("sourceId", ':', 2), '') END AS account,
      "statementNumber",
      MIN("occurredAt") AS "firstDate",
      MAX("occurredAt") AS "lastDate"
    FROM transactions
    WHERE "organizationId" = ${requireOrganizationId()}
      AND "sourceType" = 'BANK_STATEMENT'
      AND "statementNumber" IS NOT NULL
    GROUP BY 1, 2, EXTRACT(YEAR FROM "occurredAt")
  `;

  return {
    gaps: findStatementGaps(
      rows.map((row) => ({
        account: row.account,
        statementNumber: row.statementNumber,
        firstDate: toIsoDate(row.firstDate),
        lastDate: toIsoDate(row.lastDate),
      })),
    ),
  };
};

export const getMissingSupplyDates = async (): Promise<MissingSupplyDatesDto> => {
  const [expenses, trips] = await Promise.all([
    prisma.companyExpense.findMany({
      where: { supplyDate: null },
      select: {
        id: true,
        issuedAt: true,
        invoiceNumber: true,
        supplier: true,
        description: true,
        amountWithVat: true,
      },
      orderBy: [{ issuedAt: 'asc' }, { createdAt: 'asc' }],
    }),
    prisma.trip.findMany({
      where: {
        invoicedAt: { not: null },
        invoiceVoidedAt: null,
        invoiceSupplyDate: null,
        paymentMethod: 'ACCOUNT',
      },
      include: {
        partner: { select: { type: true, companyName: true, firstName: true, lastName: true } },
      },
      orderBy: [{ invoicedAt: 'asc' }, { departureDate: 'asc' }],
    }),
  ]);
  const seenGroups = new Set<string>();
  const invoices: MissingSupplyDatesDto['invoices'] = [];

  for (const trip of trips) {
    if (trip.invoiceGroupId) {
      if (seenGroups.has(trip.invoiceGroupId)) continue;
      seenGroups.add(trip.invoiceGroupId);
    }

    invoices.push({
      tripId: trip.id,
      invoicedAt: toIsoDate(trip.invoicedAt!),
      referenceNumber: trip.referenceNumber,
      client: tripCounterparty(trip),
      route: `${trip.origin} – ${trip.destination}`,
      amount: trip.invoiceGroupId
        ? roundMoney(
            trips
              .filter((row) => row.invoiceGroupId === trip.invoiceGroupId)
              .reduce((sum, row) => sum + (row.invoiceGrossAmount ?? row.price ?? 0), 0),
          )
        : (trip.invoiceGrossAmount ?? trip.price ?? 0),
      isSeriesInvoice: Boolean(trip.invoiceGroupId),
    });
  }

  return {
    expenses: expenses.map((expense) => ({ ...expense, issuedAt: toIsoDate(expense.issuedAt) })),
    invoices,
  };
};

const openItemsTotal = (targets: SettlementTargetDto[]) => ({
  total: roundMoney(targets.reduce((sum, target) => sum + target.remainingAmount, 0)),
  count: targets.length,
});

/** Totals of every open customer invoice and supplier bill, across all periods. */
export const getOpenItemsTotals = async (): Promise<OpenItemsTotalsDto> => {
  const [receivables, payables] = await Promise.all([
    listAllSettlementTargets('INCOME'),
    listAllSettlementTargets('EXPENSE'),
  ]);

  return { receivables: openItemsTotal(receivables), payables: openItemsTotal(payables) };
};

/** Open customer invoices by buyer and by days past due, as of today. */
export const getReceivablesAging = async (): Promise<ReceivablesAgingDto> =>
  buildReceivablesAging(await listAllSettlementTargets('INCOME'), belgradeToday());

const listOpeningDebtTargets = async (
  type: TransactionType,
  preferred: PreferredSettlementCounterparty | null,
  search?: string,
): Promise<SettlementTargetDto[]> => {
  const rows = await prisma.openingBalance.findMany({
    where: {
      status: 'CONFIRMED',
      kind: 'DEBT',
      ...(type === 'INCOME'
        ? { partnerId: preferred?.id ?? { not: null } }
        : { supplierId: preferred?.id ?? { not: null } }),
    },
  });
  const targets = await Promise.all(
    rows.map((row) => getSettlementTarget('OPENING_BALANCE', row.id)),
  );
  return targets.filter(
    (target) =>
      target.remainingAmount > MONEY_EPSILON &&
      (!search ||
        normalizeMatchText(target.counterparty + ' ' + target.label).includes(
          normalizeMatchText(search),
        )),
  );
};

export const listSettlementTargets = async (
  query: ListSettlementTargetsQuery,
): Promise<SettlementTargetsDto> => {
  let type = query.type;
  let preferred: PreferredSettlementCounterparty | null = null;
  let currency: Currency | undefined;

  if (query.transactionId) {
    const transaction = await prisma.financeTransaction.findUnique({
      where: { id: query.transactionId },
      select: {
        type: true,
        supplierId: true,
        supplier: true,
        partnerId: true,
        partner: true,
        currency: true,
        category: true,
      },
    });

    if (!transaction) {
      throw notFound('Transakcija nije pronađena.');
    }

    type = transaction.type;
    currency = transaction.currency;

    // A VAT payment or refund is settled only against a filed VAT return.
    if (transaction.category === 'VAT') {
      return { targets: await listVatReturnTargets(transaction.type, query.search) };
    }

    // An EUR payment can only close an EUR trip invoice.
    if (currency !== 'RSD') {
      return {
        targets:
          type === 'INCOME'
            ? await listTripInvoiceSettlementTargets(
                query,
                { id: transaction.partnerId, name: transaction.partner },
                query.limit,
                currency,
              )
            : [],
      };
    }

    preferred =
      transaction.type === 'EXPENSE'
        ? { id: transaction.supplierId, name: transaction.supplier }
        : { id: transaction.partnerId, name: transaction.partner };
  }

  if (type === 'EXPENSE') {
    return {
      targets: [
        ...(await listOpeningDebtTargets(type, preferred, query.search)),
        ...(await listCompanyExpenseSettlementTargets(query, preferred)),
      ],
    };
  }

  if (type === 'INCOME') {
    return {
      targets: [
        ...(await listOpeningDebtTargets(type, preferred, query.search)),
        ...(await listTripInvoiceSettlementTargets(query, preferred, query.limit, currency)),
      ],
    };
  }

  return { targets: [] };
};

export const getSettlementTarget = async (
  targetType: SettlementTargetType,
  targetId: string,
  tx: TransactionClient = prisma,
): Promise<SettlementTargetDto> => {
  const allocated = await allocatedByTarget(targetType, [targetId], tx);
  const allocatedAmount = roundMoney(allocated.get(targetId) ?? 0);

  if (targetType === 'VAT_RETURN') {
    const record = await tx.vatReturn.findUnique({ where: { id: targetId } });
    if (!record) throw notFound('PDV prijava nije pronađena.');
    return {
      targetType,
      targetId,
      counterpartyId: null,
      recommended: false,
      label: vatReturnLabel(record),
      counterparty: 'Poreska uprava',
      issuedAt: toIsoDate(record.filedAt ?? vatReturnPeriodEnd(record)),
      dueDate: null,
      totalAmount: record.amount,
      allocatedAmount,
      remainingAmount: roundMoney(record.amount - allocatedAmount),
      ...DINAR_TARGET,
    };
  }

  if (targetType === 'OPENING_BALANCE') {
    const record = await tx.openingBalance.findUnique({
      where: { id: targetId },
      include: { partner: true, supplier: true },
    });
    if (!record) throw notFound('Početni dug nije pronađen.');
    if (record.status !== 'CONFIRMED' || record.kind !== 'DEBT')
      throw conflict('Stanje nije otvoren potvrđeni dug.');
    return {
      targetType,
      targetId,
      counterpartyId: record.partnerId ?? record.supplierId,
      recommended: true,
      label: 'Početni dug',
      counterparty: record.partner ? partnerDisplayName(record.partner) : record.supplier!.name,
      issuedAt: toIsoDate(record.asOfDate),
      dueDate: null,
      totalAmount: record.amount,
      allocatedAmount,
      remainingAmount: roundMoney(record.amount - allocatedAmount),
      ...DINAR_TARGET,
    };
  }

  if (targetType === 'COMPANY_EXPENSE') {
    const record = await tx.companyExpense.findUnique({ where: { id: targetId } });

    if (!record) {
      throw notFound('Račun dobavljača nije pronađen.');
    }

    if (record.paymentMethod !== 'ACCOUNT') {
      throw conflict('Keš trošak se ne rasknjižava kroz zvanične finansije.');
    }

    if (record.paidAt && allocatedAmount <= MONEY_EPSILON)
      throw conflict('Račun je već označen kao plaćen.');

    return {
      targetType,
      targetId,
      counterpartyId: record.supplierId,
      recommended: false,
      label: [record.invoiceNumber ? `Račun ${record.invoiceNumber}` : null, record.description]
        .filter(Boolean)
        .join(' · '),
      counterparty: record.supplier,
      issuedAt: toIsoDate(record.issuedAt),
      dueDate: record.dueDate ? toIsoDate(record.dueDate) : null,
      totalAmount: record.amountWithVat,
      allocatedAmount,
      remainingAmount: roundMoney(record.amountWithVat - allocatedAmount),
      ...DINAR_TARGET,
    };
  }

  if (targetType === 'TRIP_INVOICE') {
    const record = await tx.trip.findUnique({
      where: { id: targetId },
      include: {
        partner: { select: { type: true, companyName: true, firstName: true, lastName: true } },
      },
    });

    if (!record || !record.invoicedAt) {
      throw notFound('Faktura vožnje nije pronađena.');
    }

    if (record.paymentMethod !== 'ACCOUNT') {
      throw conflict('Keš vožnja se naplaćuje samo kroz keš evidenciju.');
    }

    if (record.invoiceVoidedAt) {
      throw conflict('Faktura je odbijena ili stornirana na SEF-u i ne zatvara se uplatom.');
    }

    if (record.invoiceGroupId) throw conflict('Koristite mesečnu fakturu serije.');
    if (record.paidAt && allocatedAmount <= MONEY_EPSILON)
      throw conflict('Faktura je već označena kao plaćena.');
    const totalAmount = record.invoiceGrossAmount ?? record.price ?? 0;
    const allocatedCurrency =
      record.invoiceCurrency === 'RSD'
        ? 0
        : ((await allocatedCurrencyByTarget(targetType, [targetId], tx)).get(targetId) ?? 0);

    return {
      targetType,
      targetId,
      counterpartyId: record.partnerId,
      recommended: false,
      label: tripLabel(record),
      counterparty: tripCounterparty(record),
      issuedAt: toIsoDate(record.invoicedAt),
      dueDate: tripInvoiceDueDate(record, await getInvoicePaymentDays()),
      totalAmount,
      allocatedAmount,
      remainingAmount: roundMoney(totalAmount - allocatedAmount),
      ...tripTargetCurrency(record, allocatedCurrency),
    };
  }

  const rows = await tx.trip.findMany({
    where: {
      invoiceGroupId: targetId,
      invoicedAt: { not: null },
      invoiceVoidedAt: null,
      paymentMethod: 'ACCOUNT',
    },
    include: {
      partner: { select: { type: true, companyName: true, firstName: true, lastName: true } },
    },
    orderBy: { departureDate: 'asc' },
  });
  const first = rows[0];

  if (!first) {
    throw notFound('Mesečna faktura serije nije pronađena.');
  }

  if (rows.some((row) => row.paidAt !== null) && allocatedAmount <= MONEY_EPSILON)
    throw conflict('Faktura je već označena kao plaćena.');
  const totalAmount = roundMoney(
    rows.reduce((sum, row) => sum + (row.invoiceGrossAmount ?? row.price ?? 0), 0),
  );

  return {
    targetType,
    targetId,
    counterpartyId: first.partnerId,
    recommended: false,
    label: `${tripLabel(first)} · serija ${rows.length} dana`,
    counterparty: tripCounterparty(first),
    issuedAt: toIsoDate(first.invoicedAt ?? first.departureDate),
    dueDate: tripInvoiceDueDate(first, await getInvoicePaymentDays()),
    totalAmount,
    allocatedAmount,
    remainingAmount: roundMoney(totalAmount - allocatedAmount),
    ...DINAR_TARGET,
  };
};

export const refreshTargetPaidAt = async (
  targetType: SettlementTargetType,
  targetId: string,
  paidAt: Date,
  tx: TransactionClient = prisma,
): Promise<void> => {
  if (targetType === 'OPENING_BALANCE' || targetType === 'VAT_RETURN') return;
  const allocated = await allocatedByTarget(targetType, [targetId], tx);
  const allocatedAmount = allocated.get(targetId) ?? 0;
  const latest = await tx.paymentAllocation.findFirst({
    where: { targetType, targetId },
    orderBy: { transaction: { occurredAt: 'desc' } },
    select: { transaction: { select: { occurredAt: true } } },
  });
  const settlementDate = latest?.transaction.occurredAt ?? paidAt;

  if (targetType === 'COMPANY_EXPENSE') {
    const record = await tx.companyExpense.findUnique({
      where: { id: targetId },
      select: { amountWithVat: true },
    });
    const isPaid = record ? allocatedAmount + MONEY_EPSILON >= record.amountWithVat : false;

    await tx.companyExpense.updateMany({
      where: { id: targetId },
      data: { paidAt: isPaid ? settlementDate : null },
    });
    return;
  }

  if (targetType === 'TRIP_INVOICE') {
    const record = await tx.trip.findUnique({
      where: { id: targetId },
      select: { invoiceGrossAmount: true, price: true },
    });
    const totalAmount = record ? (record.invoiceGrossAmount ?? record.price ?? 0) : 0;
    const isPaid = allocatedAmount + MONEY_EPSILON >= totalAmount;

    await tx.trip.updateMany({
      where: { id: targetId },
      data: { paidAt: isPaid ? settlementDate : null },
    });
    return;
  }

  const rows = await tx.trip.findMany({
    where: { invoiceGroupId: targetId },
    select: { invoiceGrossAmount: true, price: true },
  });
  const totalAmount = rows.reduce(
    (sum, row) => sum + (row.invoiceGrossAmount ?? row.price ?? 0),
    0,
  );
  const isPaid = allocatedAmount + MONEY_EPSILON >= totalAmount;

  await tx.trip.updateMany({
    where: { invoiceGroupId: targetId },
    data: { paidAt: isPaid ? settlementDate : null },
  });
};

/**
 * How an EUR payment closes an EUR invoice: the invoice side is valued at the invoice rate and
 * the payment side at the payment rate. The difference is the exchange gain (+) or loss (-).
 * Covering the last euro of either side uses its exact remaining dinars, so no para is left open.
 */
const foreignAllocationSplit = (input: {
  transaction: FinanceTransactionRecord;
  target: SettlementTargetDto;
  requestedCurrency: number | null;
  availableOnTransaction: number;
}): { invoiceSide: number; currencyAmount: number; exchangeDifference: number } | null => {
  const { transaction, target, requestedCurrency } = input;

  if (target.currency === 'RSD') {
    return null;
  }

  if (requestedCurrency === null) {
    throw badRequest('Unesite koliko evra ova uplata pokriva.');
  }

  if (target.exchangeRate === null || transaction.exchangeRate === null) {
    throw conflict('Kurs nije unet na fakturi ili na uplati.');
  }

  const freeOnTransaction = toTransactionDto(transaction).unallocatedCurrencyAmount ?? 0;
  const freeOnTarget = target.currencyRemainingAmount ?? 0;

  if (requestedCurrency > freeOnTransaction + MONEY_EPSILON) {
    throw badRequest('Iznos je veći od nerasporedjenog dela uplate u EUR.');
  }

  if (requestedCurrency > freeOnTarget + MONEY_EPSILON) {
    throw badRequest('Iznos je veći od otvorenog dela fakture u EUR.');
  }

  const invoiceSide =
    Math.abs(requestedCurrency - freeOnTarget) <= MONEY_EPSILON
      ? roundMoney(target.remainingAmount)
      : toDinars(requestedCurrency, target.exchangeRate);
  const paymentSide =
    Math.abs(requestedCurrency - freeOnTransaction) <= MONEY_EPSILON
      ? input.availableOnTransaction
      : toDinars(requestedCurrency, transaction.exchangeRate);

  return {
    invoiceSide,
    currencyAmount: requestedCurrency,
    exchangeDifference: roundMoney(paymentSide - invoiceSide),
  };
};

export const applyPaymentAllocation = async (
  tx: TransactionClient,
  transactionId: string,
  input: PaymentAllocationWriteRequest,
): Promise<{ allocation: PaymentAllocationDto; transaction: TransactionDto }> => {
  const transaction = await tx.financeTransaction.findUnique({
    where: { id: transactionId },
    include: transactionInclude,
  });

  if (!transaction) {
    throw notFound('Transakcija nije pronađena.');
  }

  if (!['MANUAL', 'BANK_STATEMENT', 'OPENING_BALANCE'].includes(transaction.sourceType)) {
    throw conflict('Rasknjižavanje je dozvoljeno samo za ručne transakcije i stavke izvoda.');
  }

  if (transaction.paymentMethod !== 'ACCOUNT') {
    throw conflict('Keš transakcije se vode samo u odvojenoj keš evidenciji.');
  }

  if (isUnallocatableCategory(transaction.category)) {
    throw conflict('Prenos između računa se ne povezuje sa računima.');
  }

  if ((transaction.category === 'VAT') !== (input.targetType === 'VAT_RETURN')) {
    throw conflict(
      input.targetType === 'VAT_RETURN'
        ? 'PDV prijava se zatvara samo transakcijom kategorije PDV.'
        : 'Transakcija kategorije PDV se povezuje samo sa PDV prijavom.',
    );
  }

  if (!targetTypeForTransactionType(transaction.type).includes(input.targetType)) {
    throw badRequest('Izabrano zaduženje ne odgovara smeru transakcije.');
  }

  if (input.targetType === 'VAT_RETURN') {
    const vatReturn = await tx.vatReturn.findUnique({ where: { id: input.targetId } });
    if (!vatReturn) throw notFound('PDV prijava nije pronađena.');
    if (vatReturn.kind !== vatReturnKindForTransactionType(transaction.type))
      throw conflict(
        vatReturn.kind === 'PAYABLE'
          ? 'Prijava za uplatu se zatvara rashodom (uplatom državi).'
          : 'Prijava za povraćaj se zatvara prihodom (povraćajem od države).',
      );
  } else if (input.targetType === 'OPENING_BALANCE') {
    const opening = await tx.openingBalance.findUnique({ where: { id: input.targetId } });
    if (!opening || opening.status !== 'CONFIRMED' || opening.kind !== 'DEBT')
      throw conflict('Početni dug nije dostupan.');
    if (
      transaction.type === 'INCOME'
        ? !transaction.partnerId || opening.partnerId !== transaction.partnerId
        : !transaction.supplierId || opening.supplierId !== transaction.supplierId
    )
      throw conflict('Početni dug pripada drugoj stranci.');
    if (transaction.occurredAt <= opening.asOfDate)
      throw conflict('Uplata mora biti posle datuma preseka početnog duga.');
  } else if (input.targetType === 'COMPANY_EXPENSE') {
    const expense = await tx.companyExpense.findUnique({ where: { id: input.targetId } });
    if (!expense) throw notFound('Račun dobavljača nije pronađen.');
    const supplierId = expense.supplierId ?? (await findSupplierIdByName(expense.supplier));
    if (transaction.supplierId && supplierId !== transaction.supplierId)
      throw conflict('Račun pripada drugom dobavljaču.');
    if (supplierId) {
      if (transaction.sourceType !== 'OPENING_BALANCE') {
        await assertAfterOpeningCutover(tx, { supplierId, occurredAt: transaction.occurredAt });
      }
      await tx.financeTransaction.update({
        where: { id: transactionId },
        data: { supplierId, supplier: expense.supplier },
      });
      await tx.companyExpense.update({ where: { id: expense.id }, data: { supplierId } });
    }
  } else {
    const trips = await tx.trip.findMany({
      where:
        input.targetType === 'TRIP_INVOICE'
          ? { id: input.targetId }
          : { invoiceGroupId: input.targetId },
      include: { partner: true },
    });
    const first = trips[0];
    if (!first) throw notFound('Faktura nije pronađena.');
    if (trips.some((trip) => trip.paymentMethod !== 'ACCOUNT'))
      throw conflict('Keš vožnja se naplaćuje samo kroz keš evidenciju.');
    if (trips.some((trip) => trip.partnerId !== first.partnerId))
      throw conflict('Faktura sadrži različite kupce.');
    const partner = first.partner ?? (await findPartnerByStatementName(first.clientName));
    if (transaction.partnerId && partner?.id !== transaction.partnerId)
      throw conflict('Faktura pripada drugom kupcu.');
    if (partner) {
      if (transaction.sourceType !== 'OPENING_BALANCE') {
        await assertAfterOpeningCutover(tx, {
          partnerId: partner.id,
          occurredAt: transaction.occurredAt,
        });
      }
      await tx.financeTransaction.update({
        where: { id: transactionId },
        data: { partnerId: partner.id, partner: partnerDisplayName(partner) },
      });
      await tx.trip.updateMany({
        where: { id: { in: trips.map((trip) => trip.id) }, partnerId: null },
        data: { partnerId: partner.id },
      });
    }
  }

  const allocatedOnTransaction = transaction.paymentAllocations.reduce(
    (sum, allocation) => sum + paymentSideAmount(allocation),
    0,
  );
  const availableOnTransaction = roundMoney(transaction.amount - allocatedOnTransaction);
  const target = await getSettlementTarget(input.targetType, input.targetId, tx);
  const availableOnTarget = roundMoney(target.remainingAmount);

  if (transaction.currency !== target.currency) {
    throw conflict(
      transaction.currency === 'RSD'
        ? 'Faktura je u EUR i zatvara se samo uplatom u EUR.'
        : 'Uplata u EUR se povezuje samo sa fakturom u EUR.',
    );
  }

  const split = foreignAllocationSplit({
    transaction,
    target,
    requestedCurrency: input.currencyAmount ?? null,
    availableOnTransaction,
  });
  const amount = split ? split.invoiceSide : input.amount;

  if (!split && amount > availableOnTransaction + MONEY_EPSILON) {
    throw badRequest('Iznos je veći od nerasknjiženog dela transakcije.');
  }

  if (!split && amount > availableOnTarget + MONEY_EPSILON) {
    throw badRequest('Iznos je veći od otvorenog zaduženja.');
  }

  const allocation = await tx.paymentAllocation.upsert({
    where: {
      transactionId_targetType_targetId: {
        transactionId,
        targetType: input.targetType,
        targetId: input.targetId,
      },
    },
    create: {
      transactionId,
      targetType: input.targetType,
      targetId: input.targetId,
      amount,
      currencyAmount: split?.currencyAmount ?? null,
      exchangeDifference: split?.exchangeDifference ?? null,
      note: input.note,
    },
    update: {
      amount: { increment: amount },
      ...(split
        ? {
            currencyAmount: { increment: split.currencyAmount },
            exchangeDifference: { increment: split.exchangeDifference },
          }
        : {}),
      note: input.note,
    },
  });

  await recordFinanceAudit(tx, transactionId, 'ALLOCATION_CREATED', {
    allocationId: allocation.id,
    ...input,
    amount,
    ...(split ?? {}),
  });
  await refreshTargetPaidAt(input.targetType, input.targetId, transaction.occurredAt, tx);

  const updated = await tx.financeTransaction.findUniqueOrThrow({
    where: { id: transactionId },
    include: transactionInclude,
  });

  logger.info('Payment allocation saved', {
    transactionId,
    allocationId: allocation.id,
    targetType: input.targetType,
    targetId: input.targetId,
  });

  return {
    allocation: toPaymentAllocationDto(allocation),
    transaction: toTransactionDto(updated),
  };
};

export const createPaymentAllocation = async (
  transactionId: string,
  input: PaymentAllocationWriteRequest,
) => financeWrite((tx) => applyPaymentAllocation(tx, transactionId, input));

/** Payments that close documents: their amount is already counted through the document. */
const RESULT_CLOSED_INCOME_TARGETS = new Set([
  'TRIP_INVOICE',
  'TRIP_SERIES_INVOICE',
  'OPENING_BALANCE',
]);
const RESULT_CLOSED_EXPENSE_TARGETS = new Set(['COMPANY_EXPENSE', 'OPENING_BALANCE']);

/**
 * Business result by supply date: issued invoices minus received bills, plus income and costs
 * that have no document. A payment counts only for the part not closing an invoice or a debt
 * from before the opening balance, so a bill is never counted again when it is paid.
 */
const buildBusinessResult = (
  records: Array<{
    type: string;
    amount: number;
    paymentAllocations: Array<{ targetType: string; amount: number }>;
  }>,
  companyExpenses: Array<{ amountWithVat: number }>,
  invoicedTrips: Array<{ invoiceGrossAmount: number | null; price: number | null }>,
): FinanceBusinessResult => {
  let income = invoicedTrips.reduce(
    (sum, trip) => sum + (trip.invoiceGrossAmount ?? trip.price ?? 0),
    0,
  );
  let expense = companyExpenses.reduce((sum, bill) => sum + bill.amountWithVat, 0);

  for (const record of records) {
    const closed =
      record.type === 'INCOME' ? RESULT_CLOSED_INCOME_TARGETS : RESULT_CLOSED_EXPENSE_TARGETS;
    const closing = record.paymentAllocations
      .filter((allocation) => closed.has(allocation.targetType))
      .reduce((sum, allocation) => sum + allocation.amount, 0);
    const rest = record.amount - closing;
    if (rest <= MONEY_EPSILON) continue;
    if (record.type === 'INCOME') income += rest;
    else expense += rest;
  }

  return {
    income: roundMoney(income),
    expense: roundMoney(expense),
    result: roundMoney(income - expense),
  };
};

const buildCashFlow = (rows: Array<{ type: string; amount: number }>): FinanceCashFlow => {
  const inflow = rows
    .filter((row) => row.type === 'INCOME')
    .reduce((sum, row) => sum + row.amount, 0);
  const outflow = rows
    .filter((row) => row.type === 'EXPENSE')
    .reduce((sum, row) => sum + row.amount, 0);
  return {
    inflow: roundMoney(inflow),
    outflow: roundMoney(outflow),
    net: roundMoney(inflow - outflow),
  };
};

export const getFinanceReport = async (
  query: FinanceReportQueryRequest,
): Promise<FinanceReportDto> => {
  const defaults = defaultFinanceReportRange();
  const from = query.from ?? defaults.from;
  const to = query.to ?? defaults.to;

  const [records, companyExpenses, partners, suppliers, invoicedTrips, statementRows] =
    await Promise.all([
      prisma.financeTransaction.findMany({
        where: {
          occurredAt: { gte: parseDate(from), lte: parseDate(to) },
          ...(query.paymentMethod ? { paymentMethod: query.paymentMethod } : {}),
          sourceType: { notIn: retiredFinanceSourceTypes },
          // Advances are cash held for a later justification, never a final
          // business expense. They remain visible in the transaction ledger.
          isAdvance: false,
          // Money moved between own accounts is neither revenue nor cost.
          category: { not: 'TRANSFER' },
        },
        select: {
          type: true,
          category: true,
          amount: true,
          occurredAt: true,
          paymentMethod: true,
          supplier: true,
          supplierId: true,
          partner: true,
          partnerId: true,
          partnerRef: {
            select: {
              id: true,
              type: true,
              companyName: true,
              firstName: true,
              lastName: true,
              nickname: true,
            },
          },
          route: true,
          vehicle: { select: { id: true, make: true, model: true, licensePlate: true } },
          paymentAllocations: { select: { targetType: true, amount: true } },
        },
      }),
      prisma.companyExpense.findMany({
        where: {
          // Supply date is the main date; older bills without one fall back to the invoice date.
          OR: [
            { supplyDate: { gte: parseDate(from), lte: parseDate(to) } },
            { supplyDate: null, issuedAt: { gte: parseDate(from), lte: parseDate(to) } },
          ],
          ...(query.paymentMethod ? { paymentMethod: query.paymentMethod } : {}),
        },
        include: {
          vehicle: { select: { id: true, make: true, model: true, licensePlate: true } },
        },
      }),
      prisma.partner.findMany({
        select: {
          id: true,
          type: true,
          companyName: true,
          firstName: true,
          lastName: true,
          nickname: true,
        },
      }),
      prisma.supplier.findMany({
        select: {
          id: true,
          name: true,
        },
      }),
      // Issued trip invoices (business result), by supply date like received bills.
      query.paymentMethod === 'CASH'
        ? Promise.resolve([])
        : prisma.trip.findMany({
            where: {
              invoicedAt: { not: null },
              invoiceVoidedAt: null,
              paymentMethod: 'ACCOUNT',
              OR: [
                { invoiceSupplyDate: { gte: parseDate(from), lte: parseDate(to) } },
                {
                  invoiceSupplyDate: null,
                  invoicedAt: { gte: parseDate(from), lte: parseDate(to) },
                },
              ],
            },
            select: { invoiceGrossAmount: true, price: true },
          }),
      // Money that really moved on the bank account (cash flow). Advances count: the money left.
      query.paymentMethod === 'CASH'
        ? Promise.resolve([])
        : prisma.financeTransaction.findMany({
            where: {
              sourceType: 'BANK_STATEMENT',
              paymentMethod: 'ACCOUNT',
              occurredAt: { gte: parseDate(from), lte: parseDate(to) },
              category: { not: 'TRANSFER' },
            },
            select: { type: true, amount: true },
          }),
    ]);

  const ledger = buildFinanceReport(
    [
      ...records
        .map((record) => {
          const invoiceAllocations =
            record.type === 'EXPENSE'
              ? record.paymentAllocations
                  .filter((allocation) => allocation.targetType === 'COMPANY_EXPENSE')
                  .reduce((sum, allocation) => sum + allocation.amount, 0)
              : 0;

          return {
            type: record.type,
            category: record.category,
            amount: roundMoney(record.amount - invoiceAllocations),
            occurredAt: toIsoDate(record.occurredAt),
            paymentMethod: record.paymentMethod,
            vehicle: record.vehicle,
            partner: resolveFinancePartnerLabel(record, partners),
            supplier: resolveFinanceSupplierLabel(record, suppliers),
            route: record.route,
          };
        })
        .filter((record) => record.amount > MONEY_EPSILON),
      ...companyExpenses.map((expense) => ({
        type: 'EXPENSE' as const,
        category: companyExpenseFinanceCategory(expense.description, expense.scope),
        amount: expense.amountWithVat,
        occurredAt: toIsoDate(expense.supplyDate ?? expense.issuedAt),
        paymentMethod: expense.paymentMethod,
        vehicle: expense.vehicle,
        partner: null,
        supplier: resolveFinanceSupplierLabel(expense, suppliers),
        route: null,
      })),
    ],
    from,
    to,
  );

  return {
    ...ledger,
    businessResult: buildBusinessResult(records, companyExpenses, invoicedTrips),
    cashFlow: buildCashFlow(statementRows),
  };
};

const monthKey = (value: Date): string => value.toISOString().slice(0, 7);

const listVatMonthsInclusive = (
  from: string,
  to: string,
): Array<{ key: string; year: number; month: number }> => {
  const start = new Date(`${from.slice(0, 7)}-01T00:00:00.000Z`);
  const end = new Date(`${to.slice(0, 7)}-01T00:00:00.000Z`);
  const months: Array<{ key: string; year: number; month: number }> = [];
  const cursor = new Date(start);

  while (cursor.getTime() <= end.getTime()) {
    const year = cursor.getUTCFullYear();
    const month = cursor.getUTCMonth() + 1;
    months.push({ key: `${year}-${String(month).padStart(2, '0')}`, year, month });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }

  return months;
};

export const getVatReport = async (query: FinanceReportQueryRequest): Promise<VatReportDto> => {
  const defaults = defaultFinanceReportRange();
  const from = query.from ?? defaults.from;
  const to = query.to ?? defaults.to;
  const [expenses, trips] = await Promise.all([
    prisma.companyExpense.findMany({
      where: {
        paymentMethod: 'ACCOUNT',
        OR: [
          { supplyDate: { gte: parseDate(from), lte: parseDate(to) } },
          {
            supplyDate: null,
            issuedAt: { gte: parseDate(from), lte: parseDate(to) },
          },
        ],
      },
      select: { issuedAt: true, supplyDate: true, vatAmount: true },
    }),
    prisma.trip.findMany({
      where: {
        invoiceVatAmount: { not: null },
        invoiceVoidedAt: null,
        paymentMethod: 'ACCOUNT',
        OR: [
          { invoiceSupplyDate: { gte: parseDate(from), lte: parseDate(to) } },
          {
            invoiceSupplyDate: null,
            invoicedAt: { gte: parseDate(from), lte: parseDate(to) },
          },
        ],
      },
      select: { invoicedAt: true, invoiceSupplyDate: true, invoiceVatAmount: true },
    }),
  ]);
  const byMonth = new Map<
    string,
    { year: number; month: number; inputVat: number; outputVat: number }
  >(
    listVatMonthsInclusive(from, to).map((month) => [
      month.key,
      { year: month.year, month: month.month, inputVat: 0, outputVat: 0 },
    ]),
  );

  let legacyInputCount = 0;
  let legacyOutputCount = 0;

  for (const expense of expenses) {
    const vatDate = expense.supplyDate ?? expense.issuedAt;
    const bucket = byMonth.get(monthKey(vatDate));

    if (bucket) {
      bucket.inputVat += expense.vatAmount;
    }

    if (!expense.supplyDate) {
      legacyInputCount += 1;
    }
  }

  for (const trip of trips) {
    if (!trip.invoicedAt) {
      continue;
    }

    const vatDate = trip.invoiceSupplyDate ?? trip.invoicedAt;
    const bucket = byMonth.get(monthKey(vatDate));

    if (bucket) {
      bucket.outputVat += trip.invoiceVatAmount ?? 0;
    }

    if (!trip.invoiceSupplyDate) {
      legacyOutputCount += 1;
    }
  }

  const vatReturns = await listVatReturnsByMonth(from, to);
  const monthly = [...byMonth.values()].map((row) => ({
    ...row,
    inputVat: roundMoney(row.inputVat),
    outputVat: roundMoney(row.outputVat),
    balance: roundMoney(row.outputVat - row.inputVat),
    vatReturn: vatReturns.get(vatReturnMonthKey(row.year, row.month)) ?? null,
  }));
  const totals = monthly.reduce(
    (sum, row) => ({
      inputVat: roundMoney(sum.inputVat + row.inputVat),
      outputVat: roundMoney(sum.outputVat + row.outputVat),
      balance: roundMoney(sum.balance + row.balance),
    }),
    { inputVat: 0, outputVat: 0, balance: 0 },
  );

  return { from, to, totals, monthly, legacyInputCount, legacyOutputCount };
};

export interface FinanceExportFile {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
}

export const exportFinanceReport = async (
  query: FinanceExportQueryRequest,
): Promise<FinanceExportFile> => {
  const { format, ...filters } = query;
  const records = await prisma.financeTransaction.findMany({
    where: transactionListWhere(filters),
    include: transactionInclude,
    orderBy: { occurredAt: 'desc' },
    take: FINANCE_EXPORT_LEDGER_LIMIT + 1,
  });
  const truncated = records.length > FINANCE_EXPORT_LEDGER_LIMIT;
  const ledgerRecords = truncated ? records.slice(0, FINANCE_EXPORT_LEDGER_LIMIT) : records;
  const newest = ledgerRecords[0];
  const oldest = ledgerRecords[ledgerRecords.length - 1];
  const defaults = defaultFinanceReportRange();
  const from = filters.from ?? (oldest ? toIsoDate(oldest.occurredAt) : defaults.from);
  const to = filters.to ?? (newest ? toIsoDate(newest.occurredAt) : defaults.to);
  const report = await getFinanceReport({
    from,
    to,
    paymentMethod: filters.paymentMethod,
  });

  const document = buildFinanceExportDocument({
    companyName: await getCompanyDisplayName(),
    report,
    transactions: ledgerRecords.map((record) => toTransactionDto(record)),
    advances: await listUnsettledAdvances({ supplier: filters.supplier }),
    query: filters,
    truncated,
  });

  if (format === 'xlsx') {
    return {
      buffer: buildXlsx(financeExportSheets(document)),
      fileName: `${document.fileStem}.xlsx`,
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }

  return {
    buffer: await buildFinanceReportPdf(document),
    fileName: `${document.fileStem}.pdf`,
    mimeType: 'application/pdf',
  };
};
