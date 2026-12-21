import type {
  DeletePartnerResult,
  ListPartnersQuery,
  PaginationMeta,
  PartnerDto,
  PartnerLedgerDto,
  PartnerLedgerEntryDto,
  PartnerLedgerSettlementDto,
  PartnerLedgerQuery,
  PartnerSortField,
  PartnerWriteRequest,
  SortOrder,
} from '@rental-admin/shared';
import { AUTO_ALLOCATION_NOTE, invoiceDueDate, partnerSelectLabel } from '@rental-admin/shared';

import { openingLedgerEntries } from './opening-balance.service';
import { getInvoicePaymentDays } from './payment-terms.service';
import { prisma } from '../config/prisma';
import { conflict, notFound } from '../utils/app-error';
import { buildPaginationMeta } from '../utils/api-response';
import { logger } from '../utils/logger';
import { toPartnerDto, type PartnerRecord } from '../utils/partner-mapper';
import { belgradeToday } from '../utils/receivables-aging';
import { paymentSideAmount } from '../utils/transaction-mapper';
import { requireOrganizationId } from '../utils/tenant-context';

type PartnerOrderBy = Partial<Record<PartnerSortField | 'isFavorite', SortOrder>>;

const partnerInclude = {
  bankAccounts: {
    select: { id: true, accountNumber: true },
    orderBy: { accountNumber: 'asc' as const },
  },
} as const;

const toWriteData = (input: PartnerWriteRequest) => ({
  type: input.type,
  companyName: input.companyName,
  firstName: input.firstName,
  lastName: input.lastName,
  address: input.address,
  city: input.city,
  nickname: input.nickname,
  pib: input.pib,
  registrationNumber: input.registrationNumber,
  personalId: input.personalId,
  jbkjs: input.jbkjs,
});

const MONEY_EPSILON = 0.005;

const parseDate = (isoDate: string): Date => new Date(`${isoDate}T00:00:00.000Z`);

const toIsoDate = (value: Date): string => value.toISOString().slice(0, 10);

const roundMoney = (value: number): number => Math.round(value * 100) / 100;

const normalizeMatchText = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/Đ/g, 'DJ')
    .replace(/đ/g, 'dj')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '');

const partnerMatchNames = (partner: PartnerDto): string[] =>
  [
    partnerSelectLabel(partner),
    partner.companyName,
    partner.nickname,
    `${partner.firstName ?? ''} ${partner.lastName ?? ''}`.trim(),
  ]
    .filter((value): value is string => Boolean(value?.trim()))
    .map((value) => value.trim());

const matchesPartnerText = (value: string | null, partnerNames: string[]): boolean => {
  if (!value?.trim()) {
    return false;
  }

  const normalizedValue = normalizeMatchText(value);

  return partnerNames.some((name) => {
    const normalizedName = normalizeMatchText(name);

    return (
      normalizedName.length >= 5 &&
      (normalizedValue.includes(normalizedName) || normalizedName.includes(normalizedValue))
    );
  });
};

const dateInRange = (date: string, query: PartnerLedgerQuery): boolean =>
  (!query.from || date >= query.from) && (!query.to || date <= query.to);

const dateBeforeRange = (date: string, query: PartnerLedgerQuery): boolean =>
  Boolean(query.from && date < query.from);

const daysOverdue = (dueDate: string | null, now = new Date()): number | null => {
  if (!dueDate) {
    return null;
  }

  const due = parseDate(dueDate);
  const today = parseDate(belgradeToday(now));
  const days = Math.floor((today.getTime() - due.getTime()) / 86_400_000);

  return days > 0 ? days : 0;
};

const isForeignKeyRestriction = (error: unknown): boolean => {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return false;
  }

  return (error as { code: unknown }).code === 'P2003';
};

export const listPartners = async (
  query: ListPartnersQuery,
): Promise<{ partners: PartnerDto[]; pagination: PaginationMeta }> => {
  // Favorites always come first so they top every picker that loads the first page.
  const orderBy: PartnerOrderBy[] = [{ isFavorite: 'desc' }, { [query.sortBy]: query.sortOrder }];

  const where = {
    ...(query.type ? { type: query.type } : {}),
    ...(query.search
      ? {
          OR: [
            { companyName: { contains: query.search, mode: 'insensitive' as const } },
            { firstName: { contains: query.search, mode: 'insensitive' as const } },
            { lastName: { contains: query.search, mode: 'insensitive' as const } },
            { nickname: { contains: query.search, mode: 'insensitive' as const } },
            { pib: { contains: query.search } },
            { registrationNumber: { contains: query.search } },
            { personalId: { contains: query.search } },
          ],
        }
      : {}),
  };

  const [total, records] = await Promise.all([
    prisma.partner.count({ where }),
    prisma.partner.findMany({
      where,
      include: partnerInclude,
      orderBy,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
  ]);

  return {
    partners: records.map((record: PartnerRecord) => toPartnerDto(record)),
    pagination: buildPaginationMeta({ page: query.page, limit: query.limit, total }),
  };
};

/** Safety cap for picker lists; far above any firm's partner register. */
const OPTIONS_MAX = 5_000;

/**
 * Every partner for pickers (trip, contract), favorites first. Paged lists stop at 100, so a
 * partner past the first page could not be picked and was typed as free text instead.
 */
export const listPartnerOptions = async (): Promise<PartnerDto[]> => {
  const records = await prisma.partner.findMany({
    include: partnerInclude,
    orderBy: [{ isFavorite: 'desc' }, { type: 'asc' }, { companyName: 'asc' }, { lastName: 'asc' }],
    take: OPTIONS_MAX,
  });

  return records.map((record: PartnerRecord) => toPartnerDto(record));
};

export const setPartnerFavorite = async (id: string, isFavorite: boolean): Promise<PartnerDto> => {
  await getPartner(id);

  const record = await prisma.partner.update({
    where: { id },
    data: { isFavorite },
    include: partnerInclude,
  });
  logger.info('Partner favorite changed', { partnerId: id, isFavorite });

  return toPartnerDto(record);
};

export const getPartner = async (id: string): Promise<PartnerDto> => {
  const record = await prisma.partner.findUnique({ where: { id }, include: partnerInclude });

  if (!record) {
    throw notFound('Partner nije pronađen.');
  }

  return toPartnerDto(record);
};

type InvoiceLedgerDraft = Omit<PartnerLedgerEntryDto, 'balance'> & {
  sortDate: string;
  targetType: 'TRIP_INVOICE' | 'TRIP_SERIES_INVOICE';
  targetId: string;
};

type PaymentLedgerDraft = Omit<PartnerLedgerEntryDto, 'balance'> & {
  sortDate: string;
};

const invoiceTargetKey = (targetType: 'TRIP_INVOICE' | 'TRIP_SERIES_INVOICE', targetId: string) =>
  `${targetType}:${targetId}`;

const tripInvoiceDescription = (trip: {
  invoiceDescription: string | null;
  origin: string;
  destination: string;
}): string => trip.invoiceDescription?.trim() || `${trip.origin} - ${trip.destination}`;

export const getPartnerLedger = async (
  id: string,
  query: PartnerLedgerQuery,
): Promise<PartnerLedgerDto> => {
  const partner = await getPartner(id);
  const partnerNames = partnerMatchNames(partner);
  const toDate = query.to ? parseDate(query.to) : undefined;

  const legacyClientMatches = partnerNames.map((name) => ({
    partnerId: null,
    clientName: { contains: name, mode: 'insensitive' as const },
  }));

  const trips = await prisma.trip.findMany({
    where: {
      invoicedAt: { not: null },
      // A rejected or stornoed invoice is no longer owed.
      invoiceVoidedAt: null,
      paymentMethod: 'ACCOUNT',
      OR: [{ partnerId: id }, ...legacyClientMatches],
      // An invoice belongs to the period of its supply date (invoice date when it has none).
      ...(toDate
        ? {
            AND: [
              {
                OR: [
                  { invoiceSupplyDate: { lte: toDate } },
                  { invoiceSupplyDate: null, invoicedAt: { lte: toDate } },
                ],
              },
            ],
          }
        : {}),
    },
    select: {
      id: true,
      referenceNumber: true,
      departureDate: true,
      origin: true,
      destination: true,
      price: true,
      invoicedAt: true,
      invoiceSupplyDate: true,
      invoiceDueDate: true,
      invoiceDescription: true,
      invoiceGrossAmount: true,
      invoiceGroupId: true,
    },
    orderBy: [{ invoicedAt: 'asc' }, { departureDate: 'asc' }],
  });
  const paymentDays = await getInvoicePaymentDays();
  const tripDueDate = (trip: { invoicedAt: Date; invoiceDueDate: Date | null }): string =>
    invoiceDueDate(
      toIsoDate(trip.invoicedAt),
      trip.invoiceDueDate ? toIsoDate(trip.invoiceDueDate) : null,
      paymentDays,
    );

  const groupedTrips = new Map<string, typeof trips>();
  const standaloneTrips: typeof trips = [];

  for (const trip of trips) {
    if (trip.invoiceGroupId) {
      const group = groupedTrips.get(trip.invoiceGroupId) ?? [];
      group.push(trip);
      groupedTrips.set(trip.invoiceGroupId, group);
    } else {
      standaloneTrips.push(trip);
    }
  }

  const invoiceDrafts: InvoiceLedgerDraft[] = standaloneTrips
    .map((trip): InvoiceLedgerDraft | null => {
      if (!trip.invoicedAt) {
        return null;
      }

      const postedAt = toIsoDate(trip.invoiceSupplyDate ?? trip.invoicedAt);
      const amount = trip.invoiceGrossAmount ?? trip.price ?? 0;

      if (amount <= MONEY_EPSILON) {
        return null;
      }

      return {
        id: `invoice:${trip.id}`,
        type: 'INVOICE',
        postedAt,
        sortDate: postedAt,
        documentType: 'Faktura',
        documentNumber: trip.referenceNumber,
        externalDocumentNumber: null,
        description: tripInvoiceDescription(trip),
        dueDate: tripDueDate({ ...trip, invoicedAt: trip.invoicedAt }),
        remainingAmount: amount,
        daysOverdue: null,
        debit: amount,
        credit: 0,
        sourceType: 'TRIP_INVOICE',
        sourceId: trip.id,
        targetType: 'TRIP_INVOICE',
        targetId: trip.id,
      };
    })
    .filter((entry): entry is InvoiceLedgerDraft => Boolean(entry));

  for (const [groupId, group] of groupedTrips.entries()) {
    const first = group[0];

    if (!first?.invoicedAt) {
      continue;
    }

    const postedAt = toIsoDate(first.invoiceSupplyDate ?? first.invoicedAt);
    const amount = roundMoney(
      group.reduce((sum, trip) => sum + (trip.invoiceGrossAmount ?? trip.price ?? 0), 0),
    );

    if (amount <= MONEY_EPSILON) {
      continue;
    }

    invoiceDrafts.push({
      id: `series-invoice:${groupId}`,
      type: 'INVOICE',
      postedAt,
      sortDate: postedAt,
      documentType: 'Faktura serije',
      documentNumber: first.referenceNumber,
      externalDocumentNumber: null,
      description: first.invoiceDescription?.trim()
        ? `${first.invoiceDescription.trim()} · ${group.length} vožnji`
        : `${first.origin} - ${first.destination} · ${group.length} vožnji`,
      dueDate: tripDueDate({ ...first, invoicedAt: first.invoicedAt }),
      remainingAmount: amount,
      daysOverdue: null,
      debit: amount,
      credit: 0,
      sourceType: 'TRIP_SERIES_INVOICE',
      sourceId: groupId,
      targetType: 'TRIP_SERIES_INVOICE',
      targetId: groupId,
    });
  }

  const targetKeys = new Set(
    invoiceDrafts.map((invoice) => invoiceTargetKey(invoice.targetType, invoice.targetId)),
  );
  // A series invoice id ("series:<id>:2026-01") has colons of its own, so the key is not split.
  const targetFilters = invoiceDrafts.map(({ targetType, targetId }) => ({ targetType, targetId }));

  const allocations =
    targetFilters.length > 0
      ? await prisma.paymentAllocation.findMany({
          where: { OR: targetFilters },
          include: {
            transaction: {
              select: {
                id: true,
                occurredAt: true,
              },
            },
          },
        })
      : [];

  const allocationsByTransaction = new Map<string, typeof allocations>();
  const allocatedByTarget = new Map<string, number>();
  const settlementsByTarget = new Map<string, PartnerLedgerSettlementDto[]>();

  for (const allocation of allocations) {
    const transactionDate = toIsoDate(allocation.transaction.occurredAt);
    const countsForPeriodEnd = !query.to || transactionDate <= query.to;
    const key = invoiceTargetKey(
      allocation.targetType as 'TRIP_INVOICE' | 'TRIP_SERIES_INVOICE',
      allocation.targetId,
    );

    if (countsForPeriodEnd) {
      allocatedByTarget.set(key, (allocatedByTarget.get(key) ?? 0) + allocation.amount);
      settlementsByTarget.set(key, [
        ...(settlementsByTarget.get(key) ?? []),
        {
          transactionId: allocation.transactionId,
          occurredAt: transactionDate,
          amount: allocation.amount,
          automatic: allocation.note === AUTO_ALLOCATION_NOTE,
        },
      ]);
    }

    const group = allocationsByTransaction.get(allocation.transactionId) ?? [];
    group.push(allocation);
    allocationsByTransaction.set(allocation.transactionId, group);
  }

  const targetLabelByKey = new Map(
    invoiceDrafts.map((invoice) => [
      invoiceTargetKey(invoice.targetType, invoice.targetId),
      invoice.documentNumber ?? invoice.description,
    ]),
  );

  const allocationTransactionIds = [...allocationsByTransaction.keys()];
  const legacyPartnerMatches = partnerNames.map((name) => ({
    partnerId: null,
    partner: { contains: name, mode: 'insensitive' as const },
  }));

  const paymentOr = [
    { partnerId: id },
    ...legacyPartnerMatches,
    ...(allocationTransactionIds.length > 0 ? [{ id: { in: allocationTransactionIds } }] : []),
  ];

  const payments = await prisma.financeTransaction.findMany({
    where: {
      type: 'INCOME',
      occurredAt: {
        ...(toDate ? { lte: toDate } : {}),
      },
      sourceType: { in: ['MANUAL', 'BANK_STATEMENT'] },
      OR: paymentOr,
    },
    select: {
      id: true,
      amount: true,
      occurredAt: true,
      note: true,
      partner: true,
      partnerId: true,
      sourceType: true,
      sourceId: true,
      statementNumber: true,
      bankReference: true,
    },
    orderBy: [{ occurredAt: 'asc' }, { createdAt: 'asc' }],
  });

  for (const invoice of invoiceDrafts) {
    const allocatedAmount =
      allocatedByTarget.get(invoiceTargetKey(invoice.targetType, invoice.targetId)) ?? 0;
    invoice.remainingAmount = Math.max(0, roundMoney(invoice.debit - allocatedAmount));
    invoice.settledBy = (
      settlementsByTarget.get(invoiceTargetKey(invoice.targetType, invoice.targetId)) ?? []
    ).sort(
      (left, right) =>
        left.occurredAt.localeCompare(right.occurredAt) ||
        left.transactionId.localeCompare(right.transactionId),
    );
    // A paid invoice is not late, whatever its due date was.
    invoice.daysOverdue =
      invoice.remainingAmount > MONEY_EPSILON ? daysOverdue(invoice.dueDate) : null;
  }

  const paymentDrafts: PaymentLedgerDraft[] = payments
    .map((payment): PaymentLedgerDraft | null => {
      const postedAt = toIsoDate(payment.occurredAt);
      const allocationsForPayment = allocationsByTransaction.get(payment.id) ?? [];
      // Payment-side dinars: an EUR payment's own value, exchange difference included.
      const allocationCredit = roundMoney(
        allocationsForPayment.reduce((sum, allocation) => {
          const key = invoiceTargetKey(
            allocation.targetType as 'TRIP_INVOICE' | 'TRIP_SERIES_INVOICE',
            allocation.targetId,
          );

          return targetKeys.has(key) ? sum + paymentSideAmount(allocation) : sum;
        }, 0),
      );
      const matchedByPartner =
        payment.partnerId === id || matchesPartnerText(payment.partner, partnerNames);
      const credit = matchedByPartner ? payment.amount : allocationCredit;

      if (credit <= MONEY_EPSILON) {
        return null;
      }

      const linkedDocuments = [
        ...new Set(
          allocationsForPayment
            .map((allocation) =>
              targetLabelByKey.get(
                invoiceTargetKey(
                  allocation.targetType as 'TRIP_INVOICE' | 'TRIP_SERIES_INVOICE',
                  allocation.targetId,
                ),
              ),
            )
            .filter((value): value is string => Boolean(value)),
        ),
      ];

      return {
        id: `payment:${payment.id}`,
        type: 'PAYMENT',
        postedAt,
        sortDate: postedAt,
        documentType: payment.sourceType === 'BANK_STATEMENT' ? 'Uplata iz izvoda' : 'Uplata',
        documentNumber: payment.statementNumber ?? payment.bankReference ?? null,
        externalDocumentNumber: linkedDocuments.length > 0 ? linkedDocuments.join(', ') : null,
        description: payment.note?.trim() || payment.partner?.trim() || partnerSelectLabel(partner),
        dueDate: null,
        remainingAmount: null,
        daysOverdue: null,
        debit: 0,
        credit,
        sourceType: 'FINANCE_TRANSACTION',
        sourceId: payment.id,
      };
    })
    .filter((entry): entry is PaymentLedgerDraft => Boolean(entry));

  // The invoice is closed at its own rate, the payment is credited at the payment rate. The
  // exchange difference evens the two out, so a fully paid EUR invoice leaves no fake debt.
  const paymentDates = new Map(payments.map((payment) => [payment.id, payment.occurredAt]));
  const exchangeDrafts: PaymentLedgerDraft[] = allocations
    .filter(
      (allocation) =>
        Math.abs(allocation.exchangeDifference ?? 0) > MONEY_EPSILON &&
        paymentDates.has(allocation.transactionId),
    )
    .map((allocation) => {
      const difference = roundMoney(allocation.exchangeDifference ?? 0);
      const postedAt = toIsoDate(paymentDates.get(allocation.transactionId)!);
      const document = targetLabelByKey.get(
        invoiceTargetKey(
          allocation.targetType as 'TRIP_INVOICE' | 'TRIP_SERIES_INVOICE',
          allocation.targetId,
        ),
      );

      return {
        id: `exchange:${allocation.id}`,
        type: 'EXCHANGE_DIFFERENCE',
        postedAt,
        sortDate: postedAt,
        documentType: difference > 0 ? 'Pozitivna kursna razlika' : 'Negativna kursna razlika',
        documentNumber: null,
        externalDocumentNumber: document ?? null,
        description: `Kursna razlika za ${allocation.currencyAmount ?? 0} EUR`,
        dueDate: null,
        remainingAmount: null,
        daysOverdue: null,
        debit: difference > 0 ? difference : 0,
        credit: difference < 0 ? -difference : 0,
        sourceType: 'FINANCE_TRANSACTION',
        sourceId: allocation.transactionId,
      };
    });
  paymentDrafts.push(...exchangeDrafts);

  const openingDraftEntries: PaymentLedgerDraft[] = (
    await openingLedgerEntries({ partyType: 'PARTNER', partyId: id })
  ).map((row) => ({
    ...row,
    postedAt: toIsoDate(row.postedAt),
    sortDate: toIsoDate(row.postedAt),
    type: 'OPENING',
    documentType: 'Početno stanje',
    externalDocumentNumber: null,
    dueDate: null,
    remainingAmount: null,
    daysOverdue: null,
    sourceType: 'OPENING',
  }));
  const allDrafts = [...openingDraftEntries, ...invoiceDrafts, ...paymentDrafts];
  const openingDrafts = allDrafts.filter((entry) => dateBeforeRange(entry.postedAt, query));
  const periodDrafts = allDrafts
    .filter((entry) => dateInRange(entry.postedAt, query))
    .sort((left, right) => {
      const dateCompare = left.sortDate.localeCompare(right.sortDate);

      if (dateCompare !== 0) {
        return dateCompare;
      }

      const leftPriority = left.type === 'INVOICE' ? 0 : 1;
      const rightPriority = right.type === 'INVOICE' ? 0 : 1;

      return leftPriority - rightPriority || left.id.localeCompare(right.id);
    });

  const openingDebit = roundMoney(openingDrafts.reduce((sum, entry) => sum + entry.debit, 0));
  const openingCredit = roundMoney(openingDrafts.reduce((sum, entry) => sum + entry.credit, 0));
  let runningBalance = roundMoney(openingDebit - openingCredit);

  const entries = periodDrafts.map((entry): PartnerLedgerEntryDto => {
    runningBalance = roundMoney(runningBalance + entry.debit - entry.credit);
    const dto = (() => {
      if ('targetType' in entry && 'targetId' in entry) {
        const {
          sortDate: _sortDate,
          targetType: _targetType,
          targetId: _targetId,
          ...rest
        } = entry;
        return rest;
      }

      const { sortDate: _sortDate, ...rest } = entry;
      return rest;
    })();

    return { ...dto, balance: runningBalance };
  });

  const periodDebit = roundMoney(periodDrafts.reduce((sum, entry) => sum + entry.debit, 0));
  const periodCredit = roundMoney(periodDrafts.reduce((sum, entry) => sum + entry.credit, 0));
  const endingDebit = roundMoney(openingDebit + periodDebit);
  const endingCredit = roundMoney(openingCredit + periodCredit);

  return {
    partner,
    from: query.from ?? null,
    to: query.to ?? null,
    entries,
    summary: {
      openingDebit,
      openingCredit,
      openingBalance: roundMoney(openingDebit - openingCredit),
      periodDebit,
      periodCredit,
      endingDebit,
      endingCredit,
      endingBalance: roundMoney(endingDebit - endingCredit),
    },
  };
};

export const createPartner = async (input: PartnerWriteRequest): Promise<PartnerDto> => {
  const organizationId = requireOrganizationId();
  const record = await prisma.partner.create({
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
    include: partnerInclude,
  });
  logger.info('Partner created', { partnerId: record.id, type: record.type });

  return toPartnerDto(record);
};

export const updatePartner = async (
  id: string,
  input: PartnerWriteRequest,
): Promise<PartnerDto> => {
  await getPartner(id);

  const organizationId = requireOrganizationId();

  const record = await prisma.$transaction(async (tx) => {
    await tx.partnerBankAccount.deleteMany({ where: { partnerId: id } });

    return tx.partner.update({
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
      include: partnerInclude,
    });
  });
  logger.info('Partner updated', { partnerId: record.id });

  return toPartnerDto(record);
};

export const deletePartner = async (id: string): Promise<DeletePartnerResult> => {
  if (await prisma.openingBalance.count({ where: { partnerId: id } }))
    throw conflict('Stranka ima početno stanje i ne može se obrisati.');
  await getPartner(id);

  try {
    await prisma.partner.delete({ where: { id } });
  } catch (error) {
    if (isForeignKeyRestriction(error)) {
      throw conflict('Partner ima povezane ugovore i ne može se obrisati.');
    }

    throw error;
  }

  logger.info('Partner deleted', { partnerId: id });

  return { id, deleted: true };
};
