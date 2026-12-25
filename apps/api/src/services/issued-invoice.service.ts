import {
  invoiceDueDate,
  ISSUED_INVOICE_NOT_ON_SEF_STATUSES,
  ISSUED_INVOICE_SEF_ATTENTION_STATUSES,
  partnerDisplayName,
  type Currency,
  type IssuedInvoiceDto,
  type IssuedInvoiceListDto,
  type IssuedInvoiceListQuery,
  type IssuedInvoiceStatus,
  type IssuedInvoiceSummaryDto,
  type PartnerType,
  type SefInvoiceStatus,
} from '@rental-admin/shared';

import { prisma } from '../config/prisma';
import { buildPaginationMeta } from '../utils/api-response';
import { belgradeToday } from '../utils/receivables-aging';
import { parseSearchAmount } from '../utils/search-amount';
import { getInvoicePaymentDays } from './payment-terms.service';

const MONEY_EPSILON = 0.005;

const roundMoney = (value: number): number => Math.round(value * 100) / 100;

const toIsoDate = (value: Date): string => value.toISOString().slice(0, 10);

const tripSelect = {
  id: true,
  referenceNumber: true,
  departureDate: true,
  origin: true,
  destination: true,
  clientName: true,
  price: true,
  paidAt: true,
  invoicedAt: true,
  invoiceSupplyDate: true,
  invoiceDueDate: true,
  invoiceDescription: true,
  invoiceGrossAmount: true,
  invoiceGroupId: true,
  invoiceVoidStatus: true,
  invoiceCurrency: true,
  invoiceCurrencyGrossAmount: true,
  partner: { select: { type: true, companyName: true, firstName: true, lastName: true } },
} as const;

interface InvoiceTripRow {
  id: string;
  referenceNumber: string | null;
  departureDate: Date;
  origin: string;
  destination: string;
  clientName: string | null;
  price: number | null;
  paidAt: Date | null;
  invoicedAt: Date | null;
  invoiceSupplyDate: Date | null;
  invoiceDueDate: Date | null;
  invoiceDescription: string | null;
  invoiceGrossAmount: number | null;
  invoiceGroupId: string | null;
  invoiceVoidStatus: SefInvoiceStatus | null;
  invoiceCurrency: Currency;
  invoiceCurrencyGrossAmount: number | null;
  partner: {
    type: PartnerType;
    companyName: string | null;
    firstName: string | null;
    lastName: string | null;
  } | null;
}

const customerName = (trip: InvoiceTripRow): string =>
  trip.clientName?.trim() || (trip.partner ? partnerDisplayName(trip.partner) : '') || 'Bez kupca';

const tripDescription = (trip: InvoiceTripRow): string =>
  trip.invoiceDescription?.trim() || `${trip.origin} – ${trip.destination}`;

const sumAllocations = async (
  targetType: 'TRIP_INVOICE' | 'TRIP_SERIES_INVOICE',
  targetIds: string[],
): Promise<Map<string, number>> => {
  if (targetIds.length === 0) {
    return new Map();
  }

  const rows = await prisma.paymentAllocation.groupBy({
    by: ['targetId'],
    where: { targetType, targetId: { in: targetIds } },
    _sum: { amount: true },
  });

  return new Map(rows.map((row) => [row.targetId, row._sum.amount ?? 0]));
};

/** The latest SEF attempt of each trip and each series invoice. */
const latestSefAttempts = async (
  tripIds: string[],
  groupIds: string[],
): Promise<Map<string, NonNullable<IssuedInvoiceDto['sef']>>> => {
  if (tripIds.length + groupIds.length === 0) {
    return new Map();
  }

  const rows = await prisma.sefInvoice.findMany({
    where: {
      // A stornoed invoice whose trips were billed again says nothing about the new one.
      voidedAt: null,
      OR: [
        ...(tripIds.length > 0 ? [{ targetType: 'TRIP' as const, targetId: { in: tripIds } }] : []),
        ...(groupIds.length > 0
          ? [{ targetType: 'TRIP_SERIES_MONTH' as const, targetId: { in: groupIds } }]
          : []),
      ],
    },
    select: { id: true, targetId: true, status: true, lastError: true },
    orderBy: { createdAt: 'desc' },
  });
  const latest = new Map<string, NonNullable<IssuedInvoiceDto['sef']>>();

  for (const row of rows) {
    if (!latest.has(row.targetId)) {
      latest.set(row.targetId, { id: row.id, status: row.status, lastError: row.lastError });
    }
  }

  return latest;
};

const invoiceStatus = (
  voided: boolean,
  remaining: number,
  paid: number,
  dueDate: string | null,
  today: string,
): IssuedInvoiceStatus => {
  if (voided) return 'VOIDED';
  if (remaining <= MONEY_EPSILON) return 'PAID';
  if (dueDate && dueDate < today) return 'OVERDUE';
  if (paid > MONEY_EPSILON) return 'PARTIAL';

  return 'UNPAID';
};

const matchesSearch = (invoice: IssuedInvoiceDto, search: string | undefined): boolean => {
  if (!search) {
    return true;
  }

  const range = parseSearchAmount(search);

  if (
    range &&
    [invoice.totalAmount, invoice.currencyTotalAmount].some(
      (amount) => amount !== null && amount >= range.gte && amount < range.lt,
    )
  ) {
    return true;
  }

  const needle = search.toLocaleLowerCase('sr');

  return [invoice.number, invoice.customer, invoice.description].some((value) =>
    value?.toLocaleLowerCase('sr').includes(needle),
  );
};

/** Every invoice the firm issued for its trips, one row per invoice, with payment and SEF state. */
const loadIssuedInvoices = async (today: string): Promise<IssuedInvoiceDto[]> => {
  const trips: InvoiceTripRow[] = await prisma.trip.findMany({
    where: { invoicedAt: { not: null } },
    select: tripSelect,
    orderBy: { departureDate: 'asc' },
  });
  const standalone = trips.filter((trip) => !trip.invoiceGroupId);
  const groups = new Map<string, InvoiceTripRow[]>();

  for (const trip of trips) {
    if (trip.invoiceGroupId) {
      groups.set(trip.invoiceGroupId, [...(groups.get(trip.invoiceGroupId) ?? []), trip]);
    }
  }

  const [paymentDays, tripPaid, groupPaid, sef] = await Promise.all([
    getInvoicePaymentDays(),
    sumAllocations(
      'TRIP_INVOICE',
      standalone.map((trip) => trip.id),
    ),
    sumAllocations('TRIP_SERIES_INVOICE', [...groups.keys()]),
    latestSefAttempts(
      standalone.map((trip) => trip.id),
      [...groups.keys()],
    ),
  ]);

  const build = (
    kind: 'TRIP_INVOICE' | 'TRIP_SERIES_INVOICE',
    targetId: string,
    covered: InvoiceTripRow[],
    allocated: number,
  ): IssuedInvoiceDto | null => {
    const first = covered[0];

    if (!first?.invoicedAt) {
      return null;
    }

    const issuedAt = toIsoDate(first.invoicedAt);
    const dueDate = invoiceDueDate(
      issuedAt,
      first.invoiceDueDate ? toIsoDate(first.invoiceDueDate) : null,
      paymentDays,
    );
    const totalAmount = roundMoney(
      covered.reduce((sum, trip) => sum + (trip.invoiceGrossAmount ?? trip.price ?? 0), 0),
    );
    // Trips marked paid by hand before payments were linked count as fully paid.
    const paidAmount = covered.every((trip) => trip.paidAt)
      ? totalAmount
      : roundMoney(Math.min(allocated, totalAmount));
    const remainingAmount = roundMoney(totalAmount - paidAmount);
    const voided = covered.some((trip) => trip.invoiceVoidStatus);
    const currencyTotalAmount =
      first.invoiceCurrency === 'RSD'
        ? null
        : roundMoney(
            covered.reduce((sum, trip) => sum + (trip.invoiceCurrencyGrossAmount ?? 0), 0),
          );

    return {
      key: `${kind}:${targetId}`,
      kind,
      tripId: first.id,
      number: covered.find((trip) => trip.referenceNumber?.trim())?.referenceNumber ?? null,
      issuedAt,
      serviceDate: toIsoDate(first.invoiceSupplyDate ?? first.departureDate),
      dueDate,
      customer: customerName(first),
      description: tripDescription(first),
      tripCount: covered.length,
      currency: first.invoiceCurrency,
      totalAmount,
      currencyTotalAmount,
      paidAmount,
      remainingAmount,
      status: invoiceStatus(voided, remainingAmount, paidAmount, dueDate, today),
      sef: sef.get(targetId) ?? null,
    };
  };

  return [
    ...standalone.map((trip) => build('TRIP_INVOICE', trip.id, [trip], tripPaid.get(trip.id) ?? 0)),
    ...[...groups.entries()].map(([groupId, covered]) =>
      build('TRIP_SERIES_INVOICE', groupId, covered, groupPaid.get(groupId) ?? 0),
    ),
  ]
    .filter((invoice): invoice is IssuedInvoiceDto => invoice !== null)
    .sort(
      (left, right) =>
        (right.issuedAt ?? '').localeCompare(left.issuedAt ?? '') ||
        (right.number ?? '').localeCompare(left.number ?? ''),
    );
};

/** Trips already done that still wait for an invoice: account trips, not cancelled or free. */
const uninvoicedWhere = (today: string, search: string | undefined) => {
  const range = search ? parseSearchAmount(search) : null;

  return {
    invoicedAt: null,
    cashRecordedAt: null,
    invoiceVoidedAt: null,
    paidAt: null,
    status: { notIn: ['CANCELLED' as const, 'FREE' as const] },
    departureDate: { lte: new Date(`${today}T00:00:00.000Z`) },
    AND: [
      { OR: [{ paymentMethod: null }, { paymentMethod: 'ACCOUNT' as const }] },
      ...(search
        ? [
            {
              OR: [
                { referenceNumber: { contains: search, mode: 'insensitive' as const } },
                { origin: { contains: search, mode: 'insensitive' as const } },
                { destination: { contains: search, mode: 'insensitive' as const } },
                { clientName: { contains: search, mode: 'insensitive' as const } },
                { notes: { contains: search, mode: 'insensitive' as const } },
                {
                  partner: {
                    OR: [
                      { companyName: { contains: search, mode: 'insensitive' as const } },
                      { lastName: { contains: search, mode: 'insensitive' as const } },
                    ],
                  },
                },
                ...(range ? [{ price: { gte: range.gte, lt: range.lt } }] : []),
              ],
            },
          ]
        : []),
    ],
  };
};

const toUninvoicedRow = (trip: InvoiceTripRow): IssuedInvoiceDto => {
  const totalAmount = roundMoney(trip.price ?? 0);

  return {
    key: `UNINVOICED_TRIP:${trip.id}`,
    kind: 'UNINVOICED_TRIP',
    tripId: trip.id,
    number: trip.referenceNumber,
    issuedAt: null,
    serviceDate: toIsoDate(trip.departureDate),
    dueDate: null,
    customer: customerName(trip),
    description: `${trip.origin} – ${trip.destination}`,
    tripCount: 1,
    currency: 'RSD',
    totalAmount,
    currencyTotalAmount: null,
    paidAmount: 0,
    remainingAmount: totalAmount,
    status: 'UNINVOICED',
    sef: null,
  };
};

const summarize = (
  invoices: IssuedInvoiceDto[],
  uninvoicedCount: number,
): IssuedInvoiceSummaryDto => {
  const open = invoices.filter(
    (invoice) =>
      invoice.status === 'UNPAID' || invoice.status === 'PARTIAL' || invoice.status === 'OVERDUE',
  );
  const overdue = open.filter((invoice) => invoice.status === 'OVERDUE');

  return {
    unpaidCount: open.length,
    unpaidAmount: roundMoney(open.reduce((sum, invoice) => sum + invoice.remainingAmount, 0)),
    overdueCount: overdue.length,
    overdueAmount: roundMoney(overdue.reduce((sum, invoice) => sum + invoice.remainingAmount, 0)),
    sefAttentionCount: invoices.filter(isSefAttention).length,
    uninvoicedCount,
  };
};

const isSefAttention = (invoice: IssuedInvoiceDto): boolean =>
  invoice.status !== 'VOIDED' &&
  invoice.sef !== null &&
  ISSUED_INVOICE_SEF_ATTENTION_STATUSES.includes(invoice.sef.status);

/** On SEF: the latest attempt got there, whatever happened to it afterwards. */
const isOnSef = (invoice: IssuedInvoiceDto): boolean =>
  invoice.sef !== null && !ISSUED_INVOICE_NOT_ON_SEF_STATUSES.includes(invoice.sef.status);

const SEF_FILTERS: Record<IssuedInvoiceListQuery['sef'], (invoice: IssuedInvoiceDto) => boolean> = {
  ALL: () => true,
  SENT: isOnSef,
  NOT_SENT: (invoice) => !isOnSef(invoice),
};

const FILTERS: Record<
  Exclude<IssuedInvoiceListQuery['filter'], 'UNINVOICED'>,
  (invoice: IssuedInvoiceDto) => boolean
> = {
  ALL: () => true,
  UNPAID: (invoice) => ['UNPAID', 'PARTIAL', 'OVERDUE'].includes(invoice.status),
  OVERDUE: (invoice) => invoice.status === 'OVERDUE',
  PAID: (invoice) => invoice.status === 'PAID',
  SEF_ATTENTION: isSefAttention,
  VOIDED: (invoice) => invoice.status === 'VOIDED',
};

/**
 * "Fakture → Izdate": every outgoing invoice, sent to SEF or not, with what the customer still
 * owes. The invoices live on their trips; this reads them as documents. "Nefakturisane vožnje"
 * lists the finished trips that still wait for one.
 */
export const listIssuedInvoices = async (
  query: IssuedInvoiceListQuery,
): Promise<IssuedInvoiceListDto> => {
  const today = belgradeToday();
  const [invoices, uninvoicedCount] = await Promise.all([
    loadIssuedInvoices(today),
    prisma.trip.count({ where: uninvoicedWhere(today, undefined) }),
  ]);
  const summary = summarize(invoices, uninvoicedCount);
  const offset = (query.page - 1) * query.limit;

  if (query.filter === 'UNINVOICED') {
    const where = uninvoicedWhere(today, query.search);
    const [rows, total] = await Promise.all([
      prisma.trip.findMany({
        where,
        select: tripSelect,
        orderBy: [{ departureDate: 'desc' }, { departureTime: 'desc' }],
        skip: offset,
        take: query.limit,
      }),
      prisma.trip.count({ where }),
    ]);

    return {
      invoices: rows.map(toUninvoicedRow),
      pagination: buildPaginationMeta({ page: query.page, limit: query.limit, total }),
      summary,
    };
  }

  const keep = FILTERS[query.filter];
  const matching = invoices.filter(
    (invoice) =>
      keep(invoice) && SEF_FILTERS[query.sef](invoice) && matchesSearch(invoice, query.search),
  );

  return {
    invoices: matching.slice(offset, offset + query.limit),
    pagination: buildPaginationMeta({
      page: query.page,
      limit: query.limit,
      total: matching.length,
    }),
    summary,
  };
};
