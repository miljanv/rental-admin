import { randomUUID } from 'node:crypto';

import {
  COMPANY_PROFILE_FIELD_LABELS,
  isSefInvoiceActive,
  isSefInvoiceVoidStatus,
  missingCompanyProfileFields,
  partnerDisplayName,
  SEF_INVOICE_CANCELLABLE_STATUSES,
  SEF_INVOICE_STATUSES,
  SEF_SALES_INVOICE_FILTER_STATUSES,
  SEF_INVOICE_STORNO_STATUSES,
  parseSefSeriesNumber,
  type SefInvoiceDto,
  type SefInvoicePreviewDto,
  type SefInvoiceReferences,
  type SefInvoiceStatus,
  type PaginationMeta,
  type SefInvoiceTargetType,
  type SefSalesInvoiceListItemDto,
  type SefSalesInvoiceListQuery,
  type TripSefStateDto,
} from '@rental-admin/shared';

import { prisma } from '../config/prisma';
import { buildPaginationMeta } from '../utils/api-response';
import { badRequest, conflict, notFound, sefError } from '../utils/app-error';
import { logger } from '../utils/logger';
import { toSefInvoiceDto, type SefInvoiceRecord } from '../utils/sef-invoice-mapper';
import { extractSefEnvelopePdf } from '../utils/sef-purchase-xml';
import { buildSefUbl, calculateSefInvoice } from '../utils/sef-ubl';
import { getTenantContext, requireOrganizationId } from '../utils/tenant-context';
import { recordAuditEvent } from './audit.service';
import { getCompanyProfile, loadCompanyIdentity } from './company-profile.service';
import { buildVatDeductionNoticePdf } from './pdf/vat-deduction-notice-pdf';
import { findJbkjs } from './sef-budget-register';
import {
  cancelSalesInvoice,
  checkSefCompany,
  getSalesInvoice,
  getSalesInvoiceXml,
  listSalesInvoiceChanges,
  SefApiError,
  stornoSalesInvoice,
  uploadSalesInvoiceUbl,
  type SefConnection,
} from './sef-client';
import {
  buildSefDraft,
  type SefDraft,
  type SefDraftBudgetBuyer,
  type SefDraftSupplier,
} from './sef-invoice-draft';
import { assertTripInvoiceNotVoided } from './sef-invoice-lock';
import { loadSefConfiguration, type SefConfiguration } from './sef.service';
import {
  ensureRacunNumber,
  peekSeriesNumber,
  takeSeriesNumber,
} from './trip-billing-document.service';
import { assertVatPeriodsOpen, tripVatEffect } from './vat-period-lock.service';

const tripSelect = {
  id: true,
  departureDate: true,
  returnDate: true,
  origin: true,
  destination: true,
  status: true,
  paymentMethod: true,
  invoicedAt: true,
  invoiceVoidStatus: true,
  invoiceSupplyDate: true,
  invoiceDescription: true,
  priceIncludesVat: true,
  invoiceDomesticAmount: true,
  invoiceForeignAmount: true,
  invoiceExtraAmount: true,
  invoiceExtraDescription: true,
  invoiceNetAmount: true,
  invoiceVatAmount: true,
  invoiceGrossAmount: true,
  invoiceCurrency: true,
  invoiceGroupId: true,
  partnerId: true,
  referenceNumber: true,
} as const;

const sefInvoiceInclude = { sentBy: { select: { username: true } } } as const;

/** A second click while a send is still in flight must not start another one. */
const IN_FLIGHT_MS = 60_000;
/**
 * How long a request waits for SEF's register of public institutions (about 30 s to download).
 * Kept under the web client's 20 s timeout; the preview then says to ask again.
 */
const REGISTER_WAIT_MS = 12_000;

interface Target {
  type: SefInvoiceTargetType;
  id: string;
  trips: Awaited<ReturnType<typeof loadTargetTrips>>;
}

const loadTargetTrips = (where: { id: string } | { invoiceGroupId: string }) =>
  prisma.trip.findMany({ where, select: tripSelect, orderBy: { departureDate: 'asc' } });

/** A trip on a monthly series invoice is billed with its whole month; otherwise on its own. */
const resolveTarget = async (tripId: string): Promise<Target> => {
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    select: { id: true, invoiceGroupId: true },
  });

  if (!trip) {
    throw notFound('Vožnja nije pronađena.');
  }

  if (trip.invoiceGroupId) {
    return {
      type: 'TRIP_SERIES_MONTH',
      id: trip.invoiceGroupId,
      trips: await loadTargetTrips({ invoiceGroupId: trip.invoiceGroupId }),
    };
  }

  return { type: 'TRIP', id: trip.id, trips: await loadTargetTrips({ id: trip.id }) };
};

const listTargetInvoices = (target: Pick<Target, 'type' | 'id'>): Promise<SefInvoiceRecord[]> =>
  prisma.sefInvoice.findMany({
    where: { targetType: target.type, targetId: target.id },
    include: sefInvoiceInclude,
    orderBy: { createdAt: 'desc' },
  });

/** Not yet on SEF (or unknown): the next send reuses this row instead of adding one. */
const isRetryable = (status: SefInvoiceStatus): boolean =>
  status === 'PENDING' || status === 'FAILED';

/** SEF's SalesInvoiceStatus ("OverDue", "Sent"…) as our enum. */
export const toSefInvoiceStatus = (value: string | null): SefInvoiceStatus | null => {
  if (!value) {
    return null;
  }

  const normalized = value.replace(/[^a-z]/gi, '').toUpperCase();

  return (SEF_INVOICE_STATUSES as readonly string[]).includes(normalized)
    ? (normalized as SefInvoiceStatus)
    : 'UNKNOWN';
};

/** Today's date in Serbia, where SEF checks the issue date. */
export const belgradeToday = (now: Date = new Date()): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Belgrade',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

const toConnection = (configuration: SefConfiguration): SefConnection | null =>
  configuration.apiKey
    ? { environment: configuration.environment, apiKey: configuration.apiKey }
    : null;

const requireConnection = (configuration: SefConfiguration): SefConnection => {
  const connection = toConnection(configuration);

  if (!connection) {
    throw badRequest(configuration.keyProblem ?? 'Prvo unesite i sačuvajte SEF API ključ.');
  }

  return connection;
};

const loadSupplier = async (): Promise<{
  supplier: SefDraftSupplier | null;
  problem: string | null;
}> => {
  const profile = await getCompanyProfile();
  const missing = missingCompanyProfileFields(profile);

  if (missing.length > 0) {
    return {
      supplier: null,
      problem: `Podaci firme nisu potpuni (${missing
        .map((field) => COMPANY_PROFILE_FIELD_LABELS[field])
        .join(', ')}). Unesite ih u Podešavanja → Podaci firme.`,
    };
  }

  const text = (value: string | null): string => value?.trim() ?? '';

  return {
    supplier: {
      legalName: text(profile.legalName),
      fullLegalName: text(profile.fullLegalName) || text(profile.legalName),
      streetAddress: text(profile.address),
      postalCode: text(profile.postalCode),
      city: text(profile.city),
      pib: text(profile.taxId),
      registrationNumber: text(profile.registrationNumber),
      email: text(profile.email),
    },
    problem: null,
  };
};

const loadPartner = async (partnerId: string | null) =>
  partnerId
    ? prisma.partner.findUnique({
        where: { id: partnerId },
        select: {
          id: true,
          type: true,
          companyName: true,
          firstName: true,
          lastName: true,
          address: true,
          city: true,
          pib: true,
          registrationNumber: true,
          jbkjs: true,
        },
      })
    : null;

type DraftPartner = Awaited<ReturnType<typeof loadPartner>>;

interface BuyerCheck {
  /** Null when SEF could not be asked. */
  registeredOnSef: boolean | null;
  /** Set when the buyer is a public institution. */
  budgetBuyer: SefDraftBudgetBuyer | null;
  /** The JBKJS came from SEF's register, not from the partner: saved on it after sending. */
  jbkjsFromRegister: boolean;
  jbkjsLookupPending: boolean;
}

const UNCHECKED: BuyerCheck = {
  registeredOnSef: null,
  budgetBuyer: null,
  jbkjsFromRegister: false,
  jbkjsLookupPending: false,
};

const editPartnerHint = 'Upišite ga na partneru (Partneri → izmena → JBKJS).';

/**
 * Asks SEF whether the buyer can receive e-invoices and whether it is a public institution, whose
 * invoice needs its JBKJS. A missing JBKJS is looked up in SEF's register by PIB and MB.
 */
const checkBuyer = async (
  connection: SefConnection | null,
  partner: DraftPartner,
  waitMs: number,
): Promise<BuyerCheck> => {
  const partnerJbkjs = partner?.jbkjs ?? null;
  // Without SEF the partner's JBKJS is all there is to go by.
  const fallback: BuyerCheck = partnerJbkjs
    ? { ...UNCHECKED, budgetBuyer: { jbkjs: partnerJbkjs, problem: null } }
    : UNCHECKED;

  if (!connection || !partner?.pib || !/^\d{9}$/.test(partner.pib)) {
    return fallback;
  }

  const buyer = { taxId: partner.pib, registrationNumber: partner.registrationNumber };
  let check;

  try {
    check = await checkSefCompany(connection, { ...buyer, jbkjs: partnerJbkjs });
  } catch (error) {
    logger.warn('SEF company check failed', {
      status: error instanceof SefApiError ? error.status : null,
      code: error instanceof SefApiError ? error.errorCode : null,
    });
    return fallback;
  }

  if (partnerJbkjs) {
    return check === 'REGISTERED'
      ? { ...fallback, registeredOnSef: true }
      : {
          ...UNCHECKED,
          budgetBuyer: {
            jbkjs: partnerJbkjs,
            problem: `SEF ne prepoznaje kupca sa JBKJS ${partnerJbkjs}. Proverite JBKJS na partneru.`,
          },
        };
  }

  if (check !== 'BUDGET_USER') {
    return { ...UNCHECKED, registeredOnSef: check === 'REGISTERED' };
  }

  // Every company in SEF's register has an account there.
  const lookup = await findJbkjs(connection, buyer, waitMs);
  const budget = (jbkjs: string | null, problem: string | null): BuyerCheck => ({
    registeredOnSef: true,
    budgetBuyer: { jbkjs, problem },
    jbkjsFromRegister: jbkjs !== null,
    jbkjsLookupPending: false,
  });

  switch (lookup.kind) {
    case 'FOUND':
      return budget(lookup.jbkjs, null);
    case 'LOADING':
      return {
        ...budget(null, 'Kupac je javna ustanova. Tražim njegov JBKJS na SEF-u…'),
        jbkjsLookupPending: true,
      };
    case 'AMBIGUOUS':
      return budget(
        null,
        `Kupac je javna ustanova, a na SEF-u isti PIB ima više JBKJS brojeva: ${lookup.options
          .map((option) => `${option.jbkjs} (${option.name})`)
          .join(', ')}. ${editPartnerHint}`,
      );
    case 'NOT_FOUND':
      return budget(null, `Kupac je javna ustanova, a SEF nema njegov JBKJS. ${editPartnerHint}`);
    case 'UNAVAILABLE':
      return budget(
        null,
        `Kupac je javna ustanova. Spisak JBKJS brojeva sa SEF-a trenutno nije dostupan. ${editPartnerHint}`,
      );
  }
};

/** Contract / order number of the last invoice sent to this buyer, to prefill the next one. */
const lastReferences = async (partnerId: string | null): Promise<SefInvoiceReferences> => {
  const last = partnerId
    ? await prisma.sefInvoice.findFirst({
        where: {
          partnerId,
          OR: [{ contractNumber: { not: null } }, { orderNumber: { not: null } }],
        },
        select: { contractNumber: true, orderNumber: true },
        orderBy: { createdAt: 'desc' },
      })
    : null;

  return { contractNumber: last?.contractNumber ?? null, orderNumber: last?.orderNumber ?? null };
};

/** The number the next SEF invoice of this target gets: the trip's RC number, `-2`, `-3` after a cancelled one. */
const nextInvoiceNumber = (baseNumber: string, closedAttempts: number): string =>
  closedAttempts === 0 ? baseNumber : `${baseNumber}-${closedAttempts + 1}`;

/**
 * The invoice number in the firm's series: the first candidate (the trip's RN broj, its Račun
 * number) that is a number of the series no SEF invoice has used yet, else the next number of the
 * series, taken only when `reserve` (the preview just shows it). A cancelled or storno number is
 * never sent again: the resend gets a new one.
 */
const seriesInvoiceNumber = async (
  series: string,
  target: Target,
  invoices: SefInvoiceRecord[],
  candidates: Array<string | null>,
  issuedAt: Date,
  reserve: boolean,
): Promise<string> => {
  const tried = new Set(invoices.map((invoice) => invoice.invoiceNumber));

  for (const candidate of candidates) {
    const number = candidate?.trim();

    if (!number || !parseSefSeriesNumber(series, number) || tried.has(number)) {
      continue;
    }

    const usedElsewhere = await prisma.sefInvoice.findFirst({
      where: { invoiceNumber: number, NOT: { targetType: target.type, targetId: target.id } },
      select: { id: true },
    });

    if (!usedElsewhere) {
      return number;
    }
  }

  return reserve
    ? prisma.$transaction((tx) => takeSeriesNumber(tx, series, issuedAt))
    : peekSeriesNumber(series, issuedAt);
};

const existingRacunNumber = async (tripId: string): Promise<string | null> =>
  (
    await prisma.tripBillingDocument.findFirst({
      where: { tripId, type: 'RACUN' },
      select: { documentNumber: true },
    })
  )?.documentNumber ?? null;

interface PreparedDraft {
  target: Target;
  configuration: SefConfiguration;
  draft: SefDraft;
  invoices: SefInvoiceRecord[];
  retryable: SefInvoiceRecord | null;
  closedAttempts: number;
  partner: DraftPartner;
  buyer: BuyerCheck;
}

const prepareDraft = async (
  tripId: string,
  invoiceNumber: string,
  references: SefInvoiceReferences | null,
): Promise<PreparedDraft> => {
  const target = await resolveTarget(tripId);
  const [configuration, invoices, supplier] = await Promise.all([
    loadSefConfiguration(),
    listTargetInvoices(target),
    loadSupplier(),
  ]);
  const partner = await loadPartner(target.trips[0]?.partnerId ?? null);
  const buyer = await checkBuyer(toConnection(configuration), partner, REGISTER_WAIT_MS);
  const retryable = invoices.find((invoice) => isRetryable(invoice.status)) ?? null;
  const closedAttempts = invoices.filter(
    // A replaced invoice's trips got a new Račun number, so it needs no suffix because of it.
    (invoice) =>
      !invoice.voidedAt && !isRetryable(invoice.status) && !isSefInvoiceActive(invoice.status),
  ).length;

  const draft = buildSefDraft({
    trips: target.trips,
    isSeriesMonth: target.type === 'TRIP_SERIES_MONTH',
    partner,
    supplier: supplier.supplier,
    supplierProblem: supplier.problem,
    bankAccount: configuration.bankAccount,
    paymentDays: configuration.paymentDays,
    keyProblem: configuration.keyProblem,
    buyerRegisteredOnSef: buyer.registeredOnSef,
    budgetBuyer: buyer.budgetBuyer,
    references,
    invoiceNumber,
    today: belgradeToday(),
  });

  return {
    target,
    configuration,
    draft,
    invoices,
    retryable,
    closedAttempts,
    partner,
    buyer,
  };
};

const activeInvoice = (invoices: SefInvoiceRecord[]): SefInvoiceRecord | null =>
  invoices.find((invoice) => isSefInvoiceActive(invoice.status) && invoice.status !== 'PENDING') ??
  null;

export const getTripSefState = async (tripId: string): Promise<TripSefStateDto> => {
  const target = await resolveTarget(tripId);
  const invoices = await listTargetInvoices(target);
  const [current, ...history] = invoices;

  return {
    invoiced: target.trips.every(
      (trip) => trip.paymentMethod === 'ACCOUNT' && trip.invoicedAt !== null,
    ),
    targetType: target.type,
    current: current ? toSefInvoiceDto(current) : null,
    history: history.map(toSefInvoiceDto),
  };
};

type SefInvoiceListRow = SefInvoiceRecord & { partnerId: string | null };

/** Which rows a newer attempt (same trip or series month) replaced. */
const findSupersededIds = async (rows: SefInvoiceListRow[]): Promise<Set<string>> => {
  if (rows.length === 0) {
    return new Set();
  }

  const newer = await prisma.sefInvoice.findMany({
    where: { targetId: { in: [...new Set(rows.map((row) => row.targetId))] } },
    select: { targetType: true, targetId: true, createdAt: true },
  });

  return new Set(
    rows
      .filter((row) =>
        newer.some(
          (other) =>
            other.targetType === row.targetType &&
            other.targetId === row.targetId &&
            other.createdAt > row.createdAt,
        ),
      )
      .map((row) => row.id),
  );
};

/** Buyer and the trip to open for each row: one query for trips, one for partners. */
const describeTargets = async (
  rows: SefInvoiceListRow[],
): Promise<
  Map<
    string,
    { buyerName: string | null; tripId: string | null; reference: string | null; count: number }
  >
> => {
  const tripIds = rows.filter((row) => row.targetType === 'TRIP').map((row) => row.targetId);
  const groupIds = rows
    .filter((row) => row.targetType === 'TRIP_SERIES_MONTH')
    .map((row) => row.targetId);
  const trips =
    tripIds.length + groupIds.length === 0
      ? []
      : await prisma.trip.findMany({
          where: {
            OR: [
              ...(tripIds.length > 0 ? [{ id: { in: tripIds } }] : []),
              ...(groupIds.length > 0 ? [{ invoiceGroupId: { in: groupIds } }] : []),
            ],
          },
          select: {
            id: true,
            invoiceGroupId: true,
            referenceNumber: true,
            clientName: true,
            partnerId: true,
          },
          orderBy: { departureDate: 'asc' },
        });
  const partnerIds = [
    ...new Set(
      [...rows.map((row) => row.partnerId), ...trips.map((trip) => trip.partnerId)].filter(
        (id): id is string => id !== null,
      ),
    ),
  ];
  const partners =
    partnerIds.length === 0
      ? []
      : await prisma.partner.findMany({
          where: { id: { in: partnerIds } },
          select: { id: true, type: true, companyName: true, firstName: true, lastName: true },
        });
  const partnerName = (id: string | null): string | null => {
    const partner = partners.find((item) => item.id === id);

    return partner ? partnerDisplayName(partner) || null : null;
  };

  return new Map(
    rows.map((row) => {
      const covered = trips.filter((trip) =>
        row.targetType === 'TRIP' ? trip.id === row.targetId : trip.invoiceGroupId === row.targetId,
      );
      const first = covered[0] ?? null;

      return [
        row.id,
        {
          buyerName:
            partnerName(row.partnerId) ??
            partnerName(first?.partnerId ?? null) ??
            first?.clientName ??
            null,
          tripId: first?.id ?? null,
          reference: first?.referenceNumber ?? null,
          count: covered.length,
        },
      ];
    }),
  );
};

/**
 * "Izlazni računi": every invoice the firm sent to SEF, newest first, read from our own records
 * (statuses are refreshed on the trip and by the list's refresh button, not on every page view).
 */
export const listSefSalesInvoices = async (
  query: SefSalesInvoiceListQuery,
): Promise<{ invoices: SefSalesInvoiceListItemDto[]; pagination: PaginationMeta }> => {
  const where = {
    ...(query.filter === 'ALL'
      ? {}
      : { status: { in: [...SEF_SALES_INVOICE_FILTER_STATUSES[query.filter]] } }),
    ...(query.search
      ? { invoiceNumber: { contains: query.search, mode: 'insensitive' as const } }
      : {}),
  };
  const select = { omit: { ublXml: true }, include: sefInvoiceInclude } as const;
  let rows: SefInvoiceListRow[];
  let total: number;
  let superseded: Set<string>;

  if (query.filter === 'ATTENTION') {
    // Few rows by nature; drop failures already sent again, then page in memory.
    const candidates = await prisma.sefInvoice.findMany({
      where,
      ...select,
      orderBy: { createdAt: 'desc' },
    });
    const replaced = await findSupersededIds(candidates);
    const open = candidates.filter((row) => !replaced.has(row.id));

    total = open.length;
    rows = open.slice((query.page - 1) * query.limit, query.page * query.limit);
    superseded = new Set();
  } else {
    [rows, total] = await Promise.all([
      prisma.sefInvoice.findMany({
        where,
        ...select,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.sefInvoice.count({ where }),
    ]);
    superseded = await findSupersededIds(rows);
  }

  const targets = await describeTargets(rows);

  return {
    invoices: rows.map((row) => {
      const target = targets.get(row.id);

      return {
        ...toSefInvoiceDto(row),
        buyerName: target?.buyerName ?? null,
        tripId: target?.tripId ?? null,
        tripReferenceNumber: target?.reference ?? null,
        tripCount: target?.count ?? 0,
        superseded: superseded.has(row.id),
      };
    }),
    pagination: buildPaginationMeta({ page: query.page, limit: query.limit, total }),
  };
};

export const previewTripSefInvoice = async (tripId: string): Promise<SefInvoicePreviewDto> => {
  const prepared = await prepareDraft(tripId, 'PREVIEW', null);
  const { draft, target, configuration, retryable, closedAttempts } = prepared;
  const firstTrip = target.trips[0];
  const baseNumber = firstTrip ? await existingRacunNumber(firstTrip.id) : null;
  const calculation = calculateSefInvoice(draft.ubl.lines);
  const active = activeInvoice(prepared.invoices);
  const series = configuration.invoiceSeries;

  return {
    targetType: target.type,
    tripCount: target.trips.length,
    invoiceNumber: retryable
      ? retryable.invoiceNumber
      : series && firstTrip?.invoicedAt
        ? await seriesInvoiceNumber(
            series,
            target,
            prepared.invoices,
            [firstTrip.referenceNumber, baseNumber],
            firstTrip.invoicedAt,
            false,
          )
        : baseNumber
          ? nextInvoiceNumber(baseNumber, closedAttempts)
          : null,
    environment: configuration.environment,
    issueDate: draft.issueDate,
    supplyDate: draft.supplyDate,
    dueDate: draft.dueDate,
    buyer: {
      name: draft.buyerName,
      taxId: draft.ubl.buyer.taxId || null,
      registrationNumber: draft.ubl.buyer.registrationNumber || null,
      registeredOnSef: prepared.buyer.registeredOnSef,
      budgetUser: prepared.buyer.budgetBuyer !== null,
      jbkjs: prepared.buyer.budgetBuyer?.jbkjs ?? null,
      jbkjsLookupPending: prepared.buyer.jbkjsLookupPending,
    },
    references: await lastReferences(prepared.partner?.id ?? null),
    lines: calculation.lines,
    totals: calculation.totals,
    appTotals: draft.appTotals,
    warnings: [
      ...draft.warnings,
      ...(Math.abs(calculation.totals.grossAmount - draft.appTotals.grossAmount) >= 0.005
        ? [
            `SEF računa PDV na zbir stavki, pa je ukupno ${calculation.totals.grossAmount.toFixed(2)} RSD umesto ${draft.appTotals.grossAmount.toFixed(2)} RSD na fakturi u aplikaciji (zaokruživanje).`,
          ]
        : []),
    ],
    problems: active
      ? [`Račun ${active.invoiceNumber} je već na SEF-u.`, ...draft.problems]
      : draft.problems,
  };
};

/**
 * Where a failed upload leaves the row: FAILED when SEF refused it (nothing was created, the
 * next try gets a new requestId), PENDING when the outcome is unknown.
 */
const errorAfterUpload = (error: unknown): { status: SefInvoiceStatus; message: string } => {
  if (error instanceof SefApiError) {
    // No answer, or SEF failed itself: the invoice may exist. Retrying with the same requestId is safe.
    if (error.status === null || error.status >= 500) {
      return {
        status: 'PENDING',
        message: `${error.message} Pošaljite ponovo: SEF neće dobiti isti račun dvaput.`,
      };
    }

    return { status: 'FAILED', message: error.message };
  }

  return { status: 'PENDING', message: 'Slanje nije završeno. Pošaljite ponovo.' };
};

/**
 * Invoices being sent right now, per firm and trip / series month. A second send of the same
 * invoice (two users, a double request) waits its turn instead of racing the first one into a
 * second row. The API runs as one process, so memory is enough.
 */
const sendsInFlight = new Set<string>();

/**
 * Sends the trip's invoice (or its series month) to SEF. The row is written before the call, so
 * an answer lost on the way still leaves a PENDING row whose `requestId` the next try reuses.
 */
export const sendTripSefInvoice = async (
  tripId: string,
  references: SefInvoiceReferences,
): Promise<SefInvoiceDto> => {
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    select: { invoiceGroupId: true },
  });
  const key = `${requireOrganizationId()}:${trip?.invoiceGroupId ?? tripId}`;

  if (sendsInFlight.has(key)) {
    throw conflict('Račun se upravo šalje na SEF. Sačekajte trenutak i osvežite status.');
  }

  sendsInFlight.add(key);

  try {
    return await sendTargetSefInvoice(tripId, references);
  } finally {
    sendsInFlight.delete(key);
  }
};

const sendTargetSefInvoice = async (
  tripId: string,
  references: SefInvoiceReferences,
): Promise<SefInvoiceDto> => {
  const probe = await prepareDraft(tripId, 'PENDING-NUMBER', references);
  const { target, configuration, retryable, invoices, closedAttempts } = probe;
  const connection = requireConnection(configuration);
  const active = activeInvoice(invoices);

  if (active) {
    throw conflict(`Račun ${active.invoiceNumber} je već na SEF-u.`);
  }

  for (const trip of target.trips) {
    assertTripInvoiceNotVoided(trip);
  }

  if (
    retryable?.status === 'PENDING' &&
    Date.now() - retryable.updatedAt.getTime() < IN_FLIGHT_MS &&
    retryable.lastError === null
  ) {
    throw conflict('Račun se upravo šalje na SEF. Sačekajte trenutak i osvežite status.');
  }

  if (probe.draft.problems.length > 0) {
    throw badRequest(probe.draft.problems.join(' '), {
      details: { problems: probe.draft.problems },
    });
  }

  const firstTrip = target.trips[0];

  if (!firstTrip?.invoicedAt) {
    throw badRequest('Vožnja nije fakturisana preko računa. Prvo je fakturišite.');
  }

  const racunNumber = await ensureRacunNumber(firstTrip.id, firstTrip.invoicedAt);
  const series = configuration.invoiceSeries;
  const invoiceNumber =
    retryable?.invoiceNumber ??
    (series
      ? await seriesInvoiceNumber(
          series,
          target,
          invoices,
          [
            // Read again: numbering the Račun may have just filled it in.
            (
              await prisma.trip.findUnique({
                where: { id: firstTrip.id },
                select: { referenceNumber: true },
              })
            )?.referenceNumber ?? null,
            racunNumber,
          ],
          firstTrip.invoicedAt,
          true,
        )
      : nextInvoiceNumber(racunNumber, closedAttempts));
  const inSeries = series !== null && parseSefSeriesNumber(series, invoiceNumber) !== null;
  const { xml, calculation } = buildSefUbl({
    ...probe.draft.ubl,
    invoiceNumber,
    paymentReferenceNumber: racunNumber,
    // Buyers already pay quoting the series number itself.
    ...(inSeries ? { paymentId: invoiceNumber } : {}),
  });
  // An unanswered send keeps its requestId; a refused one never reached SEF, so it gets a new one.
  const requestId =
    retryable?.status === 'PENDING' && retryable.environment === configuration.environment
      ? retryable.requestId
      : randomUUID();
  const userId = getTenantContext()?.userId ?? null;
  const rowData = {
    invoiceNumber,
    environment: configuration.environment,
    requestId,
    status: 'PENDING' as const,
    lastError: null,
    netAmount: calculation.totals.netAmount,
    vatAmount: calculation.totals.vatAmount,
    grossAmount: calculation.totals.grossAmount,
    ublXml: xml,
    sentById: userId,
    partnerId: probe.partner?.id ?? null,
    contractNumber: references.contractNumber,
    orderNumber: references.orderNumber,
  };

  const row = retryable
    ? await prisma.sefInvoice.update({ where: { id: retryable.id }, data: rowData })
    : await prisma.sefInvoice.create({
        data: {
          ...rowData,
          organizationId: requireOrganizationId(),
          targetType: target.type,
          targetId: target.id,
        },
      });

  if (inSeries) {
    // The trips' RN broj is the number buyers pay against and statements match on. A number of
    // an earlier, cancelled attempt is replaced; anything else the office typed is kept.
    await prisma.trip.updateMany({
      where: {
        id: { in: target.trips.map((trip) => trip.id) },
        OR: [
          { referenceNumber: null },
          { referenceNumber: '' },
          { referenceNumber: { in: invoices.map((invoice) => invoice.invoiceNumber) } },
        ],
      },
      data: { referenceNumber: invoiceNumber },
    });
  }

  let upload;

  try {
    upload = await uploadSalesInvoiceUbl(connection, {
      xml,
      requestId,
      // Public institutions pay through the central invoice register (CRF).
      sendToCir: probe.buyer.budgetBuyer !== null,
    });
  } catch (error) {
    const failure = errorAfterUpload(error);
    logger.warn('SEF invoice upload failed', {
      sefInvoiceId: row.id,
      invoiceNumber,
      environment: configuration.environment,
      status: error instanceof SefApiError ? error.status : null,
      response: error instanceof SefApiError ? error.responseBody : String(error),
    });
    await prisma.sefInvoice.update({
      where: { id: row.id },
      data: { status: failure.status, lastError: failure.message },
    });
    throw sefError(failure.message);
  }

  if (probe.buyer.jbkjsFromRegister && probe.partner && probe.buyer.budgetBuyer?.jbkjs) {
    // Next time the partner's own JBKJS is used, without asking SEF's register.
    await prisma.partner
      .update({ where: { id: probe.partner.id }, data: { jbkjs: probe.buyer.budgetBuyer.jbkjs } })
      .catch((error: unknown) =>
        logger.warn('Saving JBKJS on partner failed', { partnerId: probe.partner?.id, error }),
      );
  }

  const state = upload.salesInvoiceId
    ? await getSalesInvoice(connection, upload.salesInvoiceId).catch(() => null)
    : null;
  const now = new Date();
  const saved = await prisma.sefInvoice.update({
    where: { id: row.id },
    data: {
      status: toSefInvoiceStatus(state?.status ?? null) ?? 'SENT',
      sefInvoiceId: upload.invoiceId,
      sefSalesInvoiceId: upload.salesInvoiceId,
      sefPurchaseInvoiceId: upload.purchaseInvoiceId,
      sentAt: now,
      statusCheckedAt: state ? now : null,
    },
    include: sefInvoiceInclude,
  });

  logger.info('SEF invoice sent', {
    sefInvoiceId: saved.id,
    invoiceNumber,
    environment: configuration.environment,
    salesInvoiceId: upload.salesInvoiceId,
    status: saved.status,
  });
  await recordAuditEvent({
    action: 'SEF_INVOICE_SENT',
    entityType: 'SefInvoice',
    entityId: saved.id,
    metadata: {
      invoiceNumber,
      environment: configuration.environment,
      targetType: target.type,
      tripId,
      grossAmount: calculation.totals.grossAmount,
    },
  });

  return toSefInvoiceDto(saved);
};

const loadInvoice = async (id: string): Promise<SefInvoiceRecord> => {
  const invoice = await prisma.sefInvoice.findUnique({ where: { id }, include: sefInvoiceInclude });

  if (!invoice) {
    throw notFound('SEF račun nije pronađen.');
  }

  return invoice;
};

/**
 * A rejected or stornoed invoice no longer counts: its trips leave receivables, revenue and VAT.
 * The invoice data stays on the trips for the record.
 */
const voidTripsOfInvoice = async (
  invoice: { targetType: SefInvoiceTargetType; targetId: string; voidedAt: Date | null },
  status: SefInvoiceStatus,
): Promise<void> => {
  // Already replaced: the trips carry a newer invoice, which this one must not void.
  if (!isSefInvoiceVoidStatus(status) || invoice.voidedAt) {
    return;
  }

  const voided = await prisma.trip.updateMany({
    where: {
      ...(invoice.targetType === 'TRIP'
        ? { id: invoice.targetId }
        : { invoiceGroupId: invoice.targetId }),
      invoiceVoidedAt: null,
    },
    data: { invoiceVoidedAt: new Date(), invoiceVoidStatus: status },
  });

  if (voided.count > 0) {
    logger.info('Trip invoice voided', {
      targetType: invoice.targetType,
      targetId: invoice.targetId,
      status,
      trips: voided.count,
    });
  }
};

/** SEF-side actions use the environment the invoice was sent to, whatever is set now. */
const connectionFor = async (invoice: SefInvoiceRecord): Promise<SefConnection> => {
  const configuration = await loadSefConfiguration();
  const connection = requireConnection(configuration);

  if (configuration.environment !== invoice.environment) {
    throw badRequest(
      'Račun je poslat u drugo SEF okruženje od onog koje je sada podešeno. Vratite okruženje u Podešavanja → SEF.',
    );
  }

  return connection;
};

const requireSalesInvoiceId = (invoice: SefInvoiceRecord): string => {
  if (!invoice.sefSalesInvoiceId) {
    throw badRequest(
      'Nije poznato da li je SEF primio ovaj račun. Pošaljite ga ponovo – SEF ga neće dobiti dvaput.',
    );
  }

  return invoice.sefSalesInvoiceId;
};

const toSefFailure = (error: unknown): never => {
  if (error instanceof SefApiError) {
    logger.warn('SEF request failed', { status: error.status, response: error.responseBody });
    throw sefError(error.message);
  }

  throw error;
};

export const refreshSefInvoiceStatus = async (id: string): Promise<SefInvoiceDto> => {
  const invoice = await loadInvoice(id);
  const salesInvoiceId = requireSalesInvoiceId(invoice);
  const connection = await connectionFor(invoice);
  const state = await getSalesInvoice(connection, salesInvoiceId).catch(toSefFailure);
  const status = toSefInvoiceStatus(state.status) ?? invoice.status;

  const saved = await prisma.sefInvoice.update({
    where: { id },
    data: {
      status,
      statusCheckedAt: new Date(),
      lastError: status === 'REJECTED' || status === 'MISTAKE' ? state.comment : null,
    },
    include: sefInvoiceInclude,
  });

  if (saved.status !== invoice.status) {
    logger.info('SEF invoice status changed', {
      sefInvoiceId: id,
      from: invoice.status,
      to: status,
    });
  }

  await voidTripsOfInvoice(invoice, saved.status);

  return toSefInvoiceDto(saved);
};

/** At most this many invoices are asked about per pass; SEF answers each in well under a second. */
const REFRESH_OPEN_LIMIT = 50;

interface SyncableInvoice {
  id: string;
  status: SefInvoiceStatus;
  sefSalesInvoiceId: string | null;
  targetType: SefInvoiceTargetType;
  targetId: string;
  voidedAt: Date | null;
}

/**
 * Reads one invoice's current status from SEF and saves it. Returns whether it changed; a SEF
 * failure is logged and reported as "unchecked" so the caller can go on with the others.
 */
const syncLiveStatus = async (
  connection: SefConnection,
  invoice: SyncableInvoice,
  source: 'refresh' | 'sync',
): Promise<'changed' | 'same' | 'unchecked'> => {
  try {
    const state = await getSalesInvoice(connection, invoice.sefSalesInvoiceId ?? '');
    const status = toSefInvoiceStatus(state.status) ?? invoice.status;

    await prisma.sefInvoice.update({
      where: { id: invoice.id },
      data: {
        status,
        statusCheckedAt: new Date(),
        lastError: status === 'REJECTED' || status === 'MISTAKE' ? state.comment : null,
      },
    });
    await voidTripsOfInvoice(invoice, status);

    if (status === invoice.status) {
      return 'same';
    }

    logger.info('SEF invoice status changed', {
      sefInvoiceId: invoice.id,
      from: invoice.status,
      to: status,
      source,
    });
    return 'changed';
  } catch (error) {
    logger.warn('SEF invoice status refresh failed', {
      sefInvoiceId: invoice.id,
      error: error instanceof Error ? error.message : String(error),
    });
    return 'unchecked';
  }
};

/**
 * "Osveži statuse" and the background sync: asks SEF about every invoice still waiting on SEF or
 * the buyer, least recently checked first. One invoice failing to answer does not stop the others.
 */
export const refreshOpenSefInvoices = async (): Promise<{ checked: number; changed: number }> => {
  const configuration = await loadSefConfiguration();
  const connection = requireConnection(configuration);
  const open = await prisma.sefInvoice.findMany({
    where: {
      environment: configuration.environment,
      sefSalesInvoiceId: { not: null },
      status: { in: [...SEF_SALES_INVOICE_FILTER_STATUSES.WAITING, 'UNKNOWN'] },
    },
    select: {
      id: true,
      status: true,
      sefSalesInvoiceId: true,
      targetType: true,
      targetId: true,
      voidedAt: true,
    },
    orderBy: { statusCheckedAt: { sort: 'asc', nulls: 'first' } },
    take: REFRESH_OPEN_LIMIT,
  });
  let checked = 0;
  let changed = 0;

  for (const invoice of open) {
    const result = await syncLiveStatus(connection, invoice, 'refresh');

    checked += result === 'unchecked' ? 0 : 1;
    changed += result === 'changed' ? 1 : 0;
  }

  return { checked, changed };
};

/**
 * SEF's change log can be an hour off (it labels local time as UTC), so an invoice checked less
 * than this long after a logged change is checked again.
 */
const CHANGE_LOG_SKEW_MS = 60 * 60 * 1000;

/**
 * Background sync, part two: SEF's change log of the last two finished days (it serves nothing
 * newer than yesterday) says which invoices changed, e.g. an accepted invoice stornoed in the SEF
 * portal. The log is only a hint: each such invoice is read live from SEF, so an older logged
 * status never overwrites a newer one. Firms without a usable key are skipped.
 */
export const syncSefInvoiceStatusChanges = async (
  now: Date = new Date(),
): Promise<{ changed: number }> => {
  const configuration = await loadSefConfiguration();
  const connection = toConnection(configuration);

  if (!connection) {
    return { changed: 0 };
  }

  const dayMs = 24 * 60 * 60 * 1000;
  const days = [
    belgradeToday(new Date(now.getTime() - 2 * dayMs)),
    belgradeToday(new Date(now.getTime() - dayMs)),
  ];
  const events = (
    await Promise.all(days.map((date) => listSalesInvoiceChanges(connection, date)))
  ).flat();
  // Latest logged change per invoice; an event without a date counts as "just now".
  const changedAt = new Map<string, number>();

  for (const event of events) {
    const at = event.occurredAt?.getTime() ?? now.getTime();

    changedAt.set(event.salesInvoiceId, Math.max(at, changedAt.get(event.salesInvoiceId) ?? 0));
  }

  if (changedAt.size === 0) {
    return { changed: 0 };
  }

  const ours = await prisma.sefInvoice.findMany({
    where: {
      environment: configuration.environment,
      sefSalesInvoiceId: { in: [...changedAt.keys()] },
    },
    select: {
      id: true,
      status: true,
      sefSalesInvoiceId: true,
      statusCheckedAt: true,
      targetType: true,
      targetId: true,
      voidedAt: true,
    },
  });
  let changed = 0;

  for (const invoice of ours) {
    const at = changedAt.get(invoice.sefSalesInvoiceId ?? '') ?? 0;

    // Already read from SEF well after that change: nothing new to learn.
    if (invoice.statusCheckedAt && invoice.statusCheckedAt.getTime() > at + CHANGE_LOG_SKEW_MS) {
      continue;
    }

    changed += (await syncLiveStatus(connection, invoice, 'sync')) === 'changed' ? 1 : 0;
  }

  return { changed };
};

export const cancelSefInvoice = async (id: string, comment: string): Promise<SefInvoiceDto> => {
  const invoice = await loadInvoice(id);

  if (!SEF_INVOICE_CANCELLABLE_STATUSES.includes(invoice.status)) {
    throw badRequest(
      'Otkazati se može samo račun koji kupac još nije prihvatio ni odbio. Prihvaćen račun se stornira.',
    );
  }

  const salesInvoiceId = requireSalesInvoiceId(invoice);
  const connection = await connectionFor(invoice);
  const state = await cancelSalesInvoice(connection, { salesInvoiceId, comment }).catch(
    toSefFailure,
  );

  const saved = await prisma.sefInvoice.update({
    where: { id },
    data: {
      status: toSefInvoiceStatus(state.status) ?? 'CANCELLED',
      statusCheckedAt: new Date(),
      cancelComment: comment,
      lastError: null,
    },
    include: sefInvoiceInclude,
  });

  logger.info('SEF invoice cancelled', { sefInvoiceId: id, status: saved.status });
  await voidTripsOfInvoice(invoice, saved.status);
  await recordAuditEvent({
    action: 'SEF_INVOICE_CANCELLED',
    entityType: 'SefInvoice',
    entityId: id,
    metadata: { invoiceNumber: invoice.invoiceNumber, comment },
  });

  return toSefInvoiceDto(saved);
};

export const stornoSefInvoice = async (id: string, comment: string): Promise<SefInvoiceDto> => {
  const invoice = await loadInvoice(id);

  if (!SEF_INVOICE_STORNO_STATUSES.includes(invoice.status)) {
    throw badRequest(
      'Stornirati se može samo račun koji je kupac prihvatio. Račun koji još čeka odgovor se otkazuje.',
    );
  }

  // Storno takes the invoice out of VAT, so a month whose return was filed stays as filed.
  const stornoTrips = await prisma.trip.findMany({
    where:
      invoice.targetType === 'TRIP'
        ? { id: invoice.targetId }
        : { invoiceGroupId: invoice.targetId },
    select: {
      paymentMethod: true,
      invoiceVatAmount: true,
      invoiceSupplyDate: true,
      invoicedAt: true,
    },
  });
  await assertVatPeriodsOpen(
    stornoTrips.map((trip) => ({ before: tripVatEffect(trip), after: null })),
  );

  const salesInvoiceId = requireSalesInvoiceId(invoice);
  const connection = await connectionFor(invoice);
  const stornoNumber = `${invoice.invoiceNumber}-S`;
  const state = await stornoSalesInvoice(connection, {
    salesInvoiceId,
    stornoNumber,
    comment,
  }).catch(toSefFailure);

  const saved = await prisma.sefInvoice.update({
    where: { id },
    data: {
      status: toSefInvoiceStatus(state.status) ?? 'STORNO',
      statusCheckedAt: new Date(),
      stornoNumber,
      stornoComment: comment,
      lastError: null,
    },
    include: sefInvoiceInclude,
  });

  logger.info('SEF invoice storno', { sefInvoiceId: id, status: saved.status });
  await voidTripsOfInvoice(invoice, saved.status);
  await recordAuditEvent({
    action: 'SEF_INVOICE_STORNO',
    entityType: 'SefInvoice',
    entityId: id,
    metadata: { invoiceNumber: invoice.invoiceNumber, stornoNumber, comment },
  });

  return toSefInvoiceDto(saved);
};

/** The PDF SEF made of a sent invoice, the same file its portal offers for download. */
export const getSefSalesInvoicePdf = async (
  id: string,
): Promise<{ fileName: string; content: Buffer }> => {
  const invoice = await loadInvoice(id);
  const salesInvoiceId = requireSalesInvoiceId(invoice);
  const connection = await connectionFor(invoice);
  const envelope = await getSalesInvoiceXml(connection, salesInvoiceId).catch(toSefFailure);
  const pdfBase64 = extractSefEnvelopePdf(envelope);

  if (!pdfBase64) {
    logger.warn('SEF sales invoice envelope has no PDF', {
      sefInvoiceId: id,
      length: envelope.length,
    });
    throw notFound('SEF nije poslao PDF ovog računa.');
  }

  const safeNumber = invoice.invoiceNumber.replace(/[^\w.-]+/g, '_') || salesInvoiceId;

  return { fileName: `SEF-${safeNumber}.pdf`, content: Buffer.from(pdfBase64, 'base64') };
};

const toIsoDate = (value: Date): string => value.toISOString().slice(0, 10);

const lastDayOfMonth = (isoDate: string): string => {
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate();

  return `${isoDate.slice(0, 7)}-${String(day).padStart(2, '0')}`;
};

/**
 * "Izjava o nekorišćenju PDV-a" for a rejected or stornoed invoice: the buyer confirms it reduced
 * (or never used) the input VAT. The VAT period is the supply month; the certification date is
 * the day the invoice was rejected or stornoed, the buyer writes the place.
 */
export const getSefVatDeductionNoticePdf = async (
  id: string,
): Promise<{ fileName: string; content: Buffer }> => {
  const invoice = await loadInvoice(id);

  if (!isSefInvoiceVoidStatus(invoice.status)) {
    throw badRequest(
      'Izjava o nekorišćenju PDV-a pravi se samo za fakturu koju je kupac odbio ili koja je stornirana.',
    );
  }

  const trips = await prisma.trip.findMany({
    where:
      invoice.targetType === 'TRIP'
        ? { id: invoice.targetId }
        : { invoiceGroupId: invoice.targetId },
    select: {
      partnerId: true,
      invoicedAt: true,
      invoiceSupplyDate: true,
      invoiceVoidedAt: true,
    },
    orderBy: { departureDate: 'asc' },
  });
  const first = trips[0];
  // Once the trips were billed again they describe the new invoice; this one kept its own dates.
  const supplyDate = invoice.voidedAt
    ? invoice.voidedSupplyDate
    : (first?.invoiceSupplyDate ?? first?.invoicedAt);

  if (!first || !supplyDate) {
    throw notFound('Vožnja ove fakture nije pronađena.');
  }

  const partner = await loadPartner(invoice.partnerId ?? first.partnerId);

  if (!partner) {
    throw badRequest('Faktura nema kupca iz evidencije, pa izjava ne može da se popuni.');
  }

  const supplyIso = toIsoDate(supplyDate);
  const content = await buildVatDeductionNoticePdf({
    supplier: await loadCompanyIdentity(),
    buyer: {
      name: partnerDisplayName(partner),
      address: partner.address,
      city: partner.city,
      pib: partner.pib,
      registrationNumber: partner.registrationNumber,
    },
    documentNumber: invoice.invoiceNumber,
    // SEF dates an invoice the day it is sent.
    documentDate: invoice.sentAt
      ? belgradeToday(invoice.sentAt)
      : toIsoDate(first.invoicedAt ?? supplyDate),
    periodFrom: `${supplyIso.slice(0, 7)}-01`,
    periodTo: lastDayOfMonth(supplyIso),
    vatAmount: invoice.vatAmount,
    certifiedOn: belgradeToday(
      invoice.voidedAt ?? first.invoiceVoidedAt ?? invoice.statusCheckedAt ?? new Date(),
    ),
  });

  return { fileName: `Izjava-PDV-${invoice.invoiceNumber}.pdf`, content };
};
