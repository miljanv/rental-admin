import {
  addIsoDays,
  buildTripStats,
  computeCurrencyTransportFare,
  computeSeriesMonthFare,
  defaultTripStatsRange,
  invoiceMonthBounds,
  partnerDisplayName,
  seriesInvoiceGroupId,
  type CashTripLedgerDto,
  type CashTripLedgerQuery,
  type CashTripLedgerRowDto,
  type DeleteTripResult,
  type ListTripsQuery,
  type PaginationMeta,
  type TransportVatResult,
  type TripDto,
  type TripInvoiceWriteRequest,
  type TripCashPaymentDto,
  type TripCashPaymentWriteRequest,
  type TripSortField,
  type TripStatsDto,
  type TripStatsQueryRequest,
  type TripWriteRequest,
} from '@rental-admin/shared';

import { assertDocumentHasNoAllocations } from '../utils/settled-document';
import { assertAfterOpeningCutover } from '../utils/opening-cutover';
import { prisma, type TransactionClient } from '../config/prisma';
import { badRequest, notFound } from '../utils/app-error';
import { buildPaginationMeta } from '../utils/api-response';
import { toTripDto, type TripRecord } from '../utils/trip-mapper';
import { logger } from '../utils/logger';
import { requireOrganizationId } from '../utils/tenant-context';
import { deleteAttachedFile } from './file-attachment.service';
import { deleteOperationalPosting } from './finance-posting.service';
import { getInvoicePaymentDays } from './payment-terms.service';
import { auditVoidedDocuments, voidTripDocuments } from './trip-billing-document.service';
import { assertVatPeriodsOpen, tripVatEffect, type VatEffect } from './vat-period-lock.service';
import { recordAuditEvent } from './audit.service';
import { assertNoActiveSefInvoice, assertTripInvoiceNotVoided } from './sef-invoice-lock';
import {
  loadStornoedInvoice,
  releaseStornoedInvoice,
  type StornoedInvoice,
} from './sef-invoice-reissue';
import { assertPermitsAvailable, syncTripPermits } from './transport-permit.service';
import { assertVehiclesEnabled } from './vehicle-enabled.service';

type SortOrder = ListTripsQuery['sortOrder'];
type TripOrderBy = Partial<Record<TripSortField, SortOrder>>;

export const parseDate = (isoDate: string): Date => new Date(`${isoDate}T00:00:00.000Z`);

const toIsoDate = (value: Date): string => value.toISOString().slice(0, 10);

export const tripInclude = {
  partner: { select: { id: true, type: true, companyName: true, firstName: true, lastName: true } },
  carrier: { select: { id: true, type: true, companyName: true, firstName: true, lastName: true } },
  contract: { select: { id: true, origin: true, destination: true } },
  vehicles: {
    include: { vehicle: { select: { id: true, make: true, model: true, licensePlate: true } } },
  },
  drivers: { include: { driver: { select: { id: true, firstName: true, lastName: true } } } },
  driverReports: {
    select: {
      status: true,
      _count: { select: { expenses: { where: { status: 'PENDING' as const } } } },
    },
  },
  transportPermits: {
    select: { id: true, number: true, country: true, assignedAt: true },
    orderBy: { number: 'asc' as const },
  },
} as const;

type TripListFilters = Omit<ListTripsQuery, 'page' | 'limit' | 'sortBy' | 'sortOrder'>;

const tripListWhere = (query: TripListFilters) => ({
  ...(query.status ? { status: query.status } : {}),
  ...(query.vehicleId ? { vehicles: { some: { vehicleId: query.vehicleId } } } : {}),
  ...(query.driverId ? { drivers: { some: { driverId: query.driverId } } } : {}),
  ...(query.partnerId ? { partnerId: query.partnerId } : {}),
  ...(query.country ? { country: { contains: query.country, mode: 'insensitive' as const } } : {}),
  ...(query.paymentMethod ? { paymentMethod: query.paymentMethod } : {}),
  ...(query.seriesId ? { seriesId: query.seriesId } : {}),
  ...(query.from || query.to
    ? {
        departureDate: {
          ...(query.from ? { gte: parseDate(query.from) } : {}),
          ...(query.to ? { lte: parseDate(query.to) } : {}),
        },
      }
    : {}),
  ...(query.search
    ? {
        OR: [
          { referenceNumber: { contains: query.search, mode: 'insensitive' as const } },
          { origin: { contains: query.search, mode: 'insensitive' as const } },
          { destination: { contains: query.search, mode: 'insensitive' as const } },
          { clientName: { contains: query.search, mode: 'insensitive' as const } },
          { notes: { contains: query.search, mode: 'insensitive' as const } },
        ],
      }
    : {}),
});

export const assertVehiclesExist = async (vehicleIds: string[]): Promise<void> => {
  if (vehicleIds.length === 0) {
    return;
  }

  const count = await prisma.vehicle.count({ where: { id: { in: vehicleIds } } });

  if (count !== new Set(vehicleIds).size) {
    throw badRequest('Neko od izabranih vozila ne postoji.');
  }
};

export const assertDriversExist = async (driverIds: string[]): Promise<void> => {
  if (driverIds.length === 0) {
    return;
  }

  const count = await prisma.driver.count({ where: { id: { in: driverIds } } });

  if (count !== new Set(driverIds).size) {
    throw badRequest('Neko od izabranih vozača ne postoji.');
  }
};

const assertReferencesExist = async (input: TripWriteRequest): Promise<void> => {
  if (input.partnerId) {
    const partner = await prisma.partner.findUnique({
      where: { id: input.partnerId },
      select: { id: true },
    });
    if (!partner) {
      throw badRequest('Izabrani partner ne postoji.');
    }
  }

  if (input.contractId) {
    const contract = await prisma.contract.findUnique({
      where: { id: input.contractId },
      select: { id: true },
    });
    if (!contract) {
      throw badRequest('Izabrani ugovor ne postoji.');
    }
  }

  await assertVehiclesExist(input.vehicleIds);
  await assertDriversExist(input.driverIds);
};

export const syncTripDrivers = async (
  tx: TransactionClient,
  tripId: string,
  driverIds: string[],
): Promise<void> => {
  const existing = await tx.tripDriver.findMany({ where: { tripId } });
  const existingIds = new Set(existing.map((row) => row.driverId));
  const removed = existing.filter((row) => !driverIds.includes(row.driverId));

  await tx.tripDriver.deleteMany({
    where: { tripId, driverId: { notIn: driverIds } },
  });

  // A dropped driver's per-diem/advance Finance rows would otherwise point
  // at a TripDriver id that no longer exists.
  for (const row of removed) {
    await deleteOperationalPosting('TRIP_DRIVER_PER_DIEM', row.id, undefined, tx);
    await deleteOperationalPosting('TRIP_DRIVER_ADVANCE', row.id, undefined, tx);
  }

  const toCreate = driverIds.filter((driverId) => !existingIds.has(driverId));

  if (toCreate.length > 0) {
    await tx.tripDriver.createMany({
      data: toCreate.map((driverId) => ({ tripId, driverId })),
    });
  }
};

export const syncTripRevenue = async (trip: TripDto): Promise<void> => {
  await deleteOperationalPosting('TRIP_REVENUE', trip.id, { includeSettled: true });
};

const syncSeriesInvoiceRevenue = async (groupId: string): Promise<void> => {
  const records = await prisma.trip.findMany({
    where: { invoiceGroupId: groupId },
    include: tripInclude,
    orderBy: { departureDate: 'asc' },
  });

  if (records.length === 0) {
    await deleteOperationalPosting('TRIP_REVENUE', groupId);
    return;
  }

  await deleteOperationalPosting('TRIP_REVENUE', groupId, { includeSettled: true });
  await Promise.all(
    records.map((trip) =>
      deleteOperationalPosting('TRIP_REVENUE', trip.id, { includeSettled: true }),
    ),
  );
};

const isForeignCurrencyInvoice = (input: TripInvoiceWriteRequest): boolean =>
  input.currency !== 'RSD' && input.paymentMethod === 'ACCOUNT' && input.exchangeRate !== null;

/** Typed fares are in the invoice currency; finance and VAT always use the dinar figures. */
const currencyFareForInvoice = (input: TripInvoiceWriteRequest) =>
  computeCurrencyTransportFare({
    domesticAmount: input.domesticPrice ?? 0,
    domesticIncludesVat: input.paymentMethod === 'CASH' ? false : input.priceIncludesVat,
    foreignAmount: input.foreignPrice ?? 0,
    extraAmount: input.extraAmount ?? 0,
    exchangeRate: isForeignCurrencyInvoice(input) ? input.exchangeRate : null,
  });

const fareForInvoice = (input: TripInvoiceWriteRequest): TransportVatResult =>
  currencyFareForInvoice(input).dinars;

const invoiceCurrencyColumns = (input: TripInvoiceWriteRequest) =>
  isForeignCurrencyInvoice(input)
    ? {
        invoiceCurrency: input.currency,
        invoiceExchangeRate: input.exchangeRate,
        invoiceCurrencyGrossAmount: currencyFareForInvoice(input).currencyGrossAmount,
      }
    : {
        invoiceCurrency: 'RSD' as const,
        invoiceExchangeRate: null,
        invoiceCurrencyGrossAmount: null,
      };

const invoiceColumns = (
  input: TripInvoiceWriteRequest,
  fare: TransportVatResult,
  groupId: string | null,
  dueDate: string | null,
) => {
  const common = {
    price: fare.grossAmount,
    paymentMethod: input.paymentMethod,
    referenceNumber: input.referenceNumber,
    ...invoiceCurrencyColumns(input),
    invoiceExtraAmount: input.extraAmount && input.extraAmount > 0 ? input.extraAmount : null,
    invoiceExtraDescription:
      input.extraAmount && input.extraAmount > 0 ? input.extraDescription : null,
  };

  if (input.paymentMethod === 'CASH') {
    return {
      ...common,
      invoicedAt: null,
      invoiceSupplyDate: null,
      invoiceDueDate: null,
      invoiceDescription: null,
      priceIncludesVat: null,
      invoiceDomesticAmount: null,
      invoiceForeignAmount: null,
      invoiceDomesticKm: null,
      invoiceTotalKm: null,
      invoiceNetAmount: null,
      invoiceVatAmount: null,
      invoiceGrossAmount: null,
      invoiceGroupId: null,
      cashRecipient: input.cashRecipient,
      cashRecordedAt: parseDate(input.invoicedAt),
      cashAmount: fare.grossAmount,
      cashDescription: input.description,
    };
  }

  return {
    ...common,
    invoicedAt: parseDate(input.invoicedAt),
    invoiceSupplyDate: input.supplyDate ? parseDate(input.supplyDate) : null,
    invoiceDueDate: dueDate ? parseDate(dueDate) : null,
    invoiceDescription: input.description,
    priceIncludesVat: input.priceIncludesVat,
    invoiceDomesticAmount: input.domesticPrice,
    invoiceForeignAmount: input.foreignPrice,
    invoiceDomesticKm: null,
    invoiceTotalKm: null,
    invoiceNetAmount: fare.netAmount,
    invoiceVatAmount: fare.vatAmount,
    invoiceGrossAmount: fare.grossAmount,
    invoiceGroupId: groupId,
    cashRecipient: null,
    cashRecordedAt: null,
    cashAmount: null,
    cashDescription: null,
  };
};

const toWriteData = (input: TripWriteRequest) => ({
  referenceNumber: input.referenceNumber,
  departureDate: parseDate(input.departureDate),
  returnDate: input.returnDate ? parseDate(input.returnDate) : null,
  country: input.country,
  origin: input.origin,
  destination: input.destination,
  passengerCount: input.passengerCount,
  partnerId: input.partnerId,
  clientName: input.clientName,
  notes: input.notes,
  departureTime: input.departureTime,
  pickupLocation: input.pickupLocation,
  pickupStreet: input.pickupStreet,
  pickupStreetNumber: input.pickupStreetNumber,
  pickupCity: input.pickupCity,
  organizerName: input.organizerName,
  organizerPhone: input.organizerPhone,
  itinerary: input.itinerary,
  price: input.price,
  paymentMethod: input.paymentMethod,
  status: input.status,
  contractId: input.contractId,
  distanceKm: input.distanceKm,
  vehicleCount: Math.max(input.vehicleCount, input.vehicleIds.length, 1),
});

/** A driver confirms date, time, pickup, route, vehicles and program; a change asks again. */
export const assignmentDetailsChanged = (current: TripDto, input: TripWriteRequest): boolean => {
  const vehicles = (ids: string[]) => [...ids].sort().join(',');

  return (
    current.departureDate !== input.departureDate ||
    current.returnDate !== input.returnDate ||
    current.departureTime !== input.departureTime ||
    current.pickupLocation !== input.pickupLocation ||
    current.pickupStreet !== input.pickupStreet ||
    current.pickupStreetNumber !== input.pickupStreetNumber ||
    current.pickupCity !== input.pickupCity ||
    current.origin !== input.origin ||
    current.destination !== input.destination ||
    current.itinerary !== input.itinerary ||
    vehicles(current.vehicles.map((vehicle) => vehicle.id)) !== vehicles(input.vehicleIds)
  );
};

export const listTrips = async (
  query: ListTripsQuery,
): Promise<{ trips: TripDto[]; pagination: PaginationMeta }> => {
  const orderBy: TripOrderBy = { [query.sortBy]: query.sortOrder };
  const where = tripListWhere(query);

  const [total, records] = await Promise.all([
    prisma.trip.count({ where }),
    prisma.trip.findMany({
      where,
      include: tripInclude,
      orderBy,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
  ]);

  return {
    trips: records.map((record: TripRecord) => toTripDto(record)),
    pagination: buildPaginationMeta({ page: query.page, limit: query.limit, total }),
  };
};

export const getTrip = async (id: string): Promise<TripDto> => {
  const record = await prisma.trip.findUnique({ where: { id }, include: tripInclude });

  if (!record) {
    throw notFound('Vožnja nije pronađena.');
  }

  return toTripDto(record);
};

export const createTrip = async (input: TripWriteRequest): Promise<TripDto> => {
  await assertReferencesExist(input);
  await assertVehiclesEnabled(input.vehicleIds);
  await assertPermitsAvailable(input.permitIds, input.departureDate, null);

  const record = await prisma.$transaction(async (tx) => {
    const trip = await tx.trip.create({
      data: { ...toWriteData(input), organizationId: requireOrganizationId() },
    });

    if (input.vehicleIds.length > 0) {
      await tx.tripVehicle.createMany({
        data: input.vehicleIds.map((vehicleId) => ({ tripId: trip.id, vehicleId })),
      });
    }

    if (input.driverIds.length > 0) {
      await tx.tripDriver.createMany({
        data: input.driverIds.map((driverId) => ({ tripId: trip.id, driverId })),
      });
    }

    await syncTripPermits(tx, trip.id, input.permitIds);

    return tx.trip.findUniqueOrThrow({ where: { id: trip.id }, include: tripInclude });
  });

  logger.info('Trip created', { tripId: record.id, referenceNumber: record.referenceNumber });

  return toTripDto(record);
};

export const updateTrip = async (id: string, input: TripWriteRequest): Promise<TripDto> => {
  const current = await getTrip(id);
  if (
    current.seriesId &&
    current.invoiceGroupId &&
    current.departureDate.slice(0, 7) !== input.departureDate.slice(0, 7)
  ) {
    throw badRequest(
      'Vožnja je na mesečnoj fakturi serije i ne može preći u drugi mesec. Ceo period pomerite kroz izmenu serije (Početak serije).',
    );
  }
  if (
    current.partnerId !== input.partnerId ||
    current.clientName !== input.clientName ||
    current.price !== input.price ||
    current.paymentMethod !== input.paymentMethod ||
    current.departureDate !== input.departureDate ||
    current.returnDate !== input.returnDate ||
    current.origin !== input.origin ||
    current.destination !== input.destination
  ) {
    await assertNoActiveSefInvoice({ tripIds: [id], groupIds: [current.invoiceGroupId] });
  }
  // An individually invoiced trip whose supply date was its last day keeps following that day.
  const supplyDateFollowsTrip =
    current.invoiceSupplyDate !== null &&
    !current.invoiceGroupId &&
    current.invoiceSupplyDate === (current.returnDate ?? current.departureDate);
  await assertVatPeriodsOpen([
    {
      before: tripVatEffect(current),
      after: tripVatEffect({
        ...current,
        paymentMethod: input.paymentMethod,
        invoiceSupplyDate: supplyDateFollowsTrip
          ? (input.returnDate ?? input.departureDate)
          : current.invoiceSupplyDate,
      }),
    },
  ]);
  if (
    current.partnerId !== input.partnerId ||
    current.price !== input.price ||
    current.paymentMethod !== input.paymentMethod
  ) {
    await assertDocumentHasNoAllocations([
      { targetType: 'TRIP_INVOICE', targetId: id },
      ...(current.invoiceGroupId
        ? [{ targetType: 'TRIP_SERIES_INVOICE' as const, targetId: current.invoiceGroupId }]
        : []),
    ]);
  }
  if (current.invoicedAt)
    await assertAfterOpeningCutover(prisma, {
      partnerId: input.partnerId,
      occurredAt: parseDate(current.invoicedAt),
      paymentMethod: input.paymentMethod,
    });
  await assertReferencesExist(input);
  await assertVehiclesEnabled(
    input.vehicleIds,
    current.vehicles.map((vehicle) => vehicle.id),
  );
  await assertPermitsAvailable(input.permitIds, input.departureDate, id);

  const record = await prisma.$transaction(async (tx) => {
    await tx.trip.update({
      where: { id },
      data: {
        ...toWriteData(input),
        ...(supplyDateFollowsTrip
          ? { invoiceSupplyDate: parseDate(input.returnDate ?? input.departureDate) }
          : {}),
      },
    });
    // Vehicles that stay keep their odometer readings; only removed ones are dropped.
    await tx.tripVehicle.deleteMany({
      where: { tripId: id, vehicleId: { notIn: input.vehicleIds } },
    });
    const keptVehicleIds = new Set(current.vehicles.map((vehicle) => vehicle.id));
    const addedVehicleIds = input.vehicleIds.filter((vehicleId) => !keptVehicleIds.has(vehicleId));

    if (addedVehicleIds.length > 0) {
      await tx.tripVehicle.createMany({
        data: addedVehicleIds.map((vehicleId) => ({ tripId: id, vehicleId })),
      });
    }

    await syncTripDrivers(tx, id, input.driverIds);
    await syncTripPermits(tx, id, input.permitIds);

    if (assignmentDetailsChanged(current, input)) {
      await tx.tripDriver.updateMany({
        where: { tripId: id, confirmedAt: { not: null } },
        data: { confirmedAt: null },
      });
    }

    return tx.trip.findUniqueOrThrow({ where: { id }, include: tripInclude });
  });

  const trip = toTripDto(record);
  // Price/paymentMethod live on this form too — if the trip is already
  // marked paid, keep its posted revenue in sync instead of leaving it stale.
  await syncTripRevenue(trip);

  logger.info('Trip updated', { tripId: id });

  return trip;
};

/** The typed due date, or the invoice date plus the firm's payment days. Cash has none. */
export const resolveInvoiceDueDate = async (
  input: TripInvoiceWriteRequest,
): Promise<string | null> => {
  if (input.paymentMethod !== 'ACCOUNT') {
    return null;
  }

  return input.dueDate ?? addIsoDays(input.invoicedAt, await getInvoicePaymentDays());
};

/**
 * One account invoice number belongs to one invoice. Refuses a number already on another live
 * invoice: another trip, or another series or month (e.g. a series copied with its RN broj).
 * The days of the series month being invoiced together are the same invoice and do not count.
 */
export const assertInvoiceNumberFree = async (
  trip: Pick<TripDto, 'id' | 'seriesId' | 'departureDate'>,
  input: Pick<TripInvoiceWriteRequest, 'paymentMethod' | 'referenceNumber' | 'billSeriesMonth'>,
): Promise<void> => {
  const number = input.referenceNumber?.trim();

  if (input.paymentMethod !== 'ACCOUNT' || !number) {
    return;
  }

  const sameSeriesMonth =
    input.billSeriesMonth && trip.seriesId ? invoiceMonthBounds(trip.departureDate) : null;
  const clash = await prisma.trip.findFirst({
    where: {
      id: { not: trip.id },
      referenceNumber: { equals: number, mode: 'insensitive' },
      invoicedAt: { not: null },
      invoiceVoidedAt: null,
      ...(sameSeriesMonth && trip.seriesId
        ? {
            OR: [
              { seriesId: null },
              { seriesId: { not: trip.seriesId } },
              { departureDate: { lt: parseDate(sameSeriesMonth.from) } },
              { departureDate: { gt: parseDate(sameSeriesMonth.to) } },
            ],
          }
        : {}),
    },
    select: {
      departureDate: true,
      clientName: true,
      partner: { select: { type: true, companyName: true, firstName: true, lastName: true } },
    },
    orderBy: { departureDate: 'asc' },
  });

  if (!clash) {
    return;
  }

  const customer =
    clash.clientName?.trim() ||
    (clash.partner ? partnerDisplayName(clash.partner) : 'drugog kupca');
  const [year, month, day] = toIsoDate(clash.departureDate).split('-');

  throw badRequest(
    `Broj računa ${number} već postoji na fakturi za ${customer} (vožnja ${day}.${month}.${year}.). ` +
      'Upišite drugi broj ili prvo ispravite tu fakturu.',
  );
};

/** What the invoice being saved adds to the VAT report. */
const invoiceVatEffect = (input: TripInvoiceWriteRequest, vatAmount: number): VatEffect | null =>
  input.paymentMethod === 'ACCOUNT'
    ? { month: (input.supplyDate ?? input.invoicedAt).slice(0, 7), vatAmount }
    : null;

const invoiceSeriesMonth = async (
  trip: TripDto,
  input: TripInvoiceWriteRequest,
  stornoed: StornoedInvoice | null,
): Promise<TripDto> => {
  if (!trip.seriesId) {
    throw badRequest('Mesečna faktura važi samo za vožnju iz serije.');
  }

  const bounds = invoiceMonthBounds(trip.departureDate);
  const groupId = seriesInvoiceGroupId(trip.seriesId, trip.departureDate);
  const records = await prisma.trip.findMany({
    where: {
      seriesId: trip.seriesId,
      status: { notIn: ['CANCELLED', 'FREE'] },
      paidAt: null,
      departureDate: { gte: parseDate(bounds.from), lte: parseDate(bounds.to) },
      // A day on another rejected or stornoed invoice is never billed again in passing.
      OR: [{ invoiceVoidedAt: null }, ...(stornoed ? [{ id: { in: stornoed.tripIds } }] : [])],
    },
    select: {
      id: true,
      invoiceVoidedAt: true,
      invoiceGroupId: true,
      paymentMethod: true,
      invoiceVatAmount: true,
      invoiceSupplyDate: true,
      invoicedAt: true,
    },
    orderBy: [{ departureDate: 'asc' }, { id: 'asc' }],
  });

  if (records.length === 0) {
    throw badRequest('U tom mesecu nema neplaćenih vožnji ove serije.');
  }

  // The month is rounded once; each day carries its share of it in whole paras.
  const month = computeSeriesMonthFare(
    {
      domesticAmount: input.domesticPrice ?? 0,
      domesticIncludesVat: input.paymentMethod === 'CASH' ? false : input.priceIncludesVat,
      foreignAmount: input.foreignPrice ?? 0,
      extraAmount: input.extraAmount ?? 0,
    },
    records.length,
  );
  const sharedFares = new Map<string, { fare: TransportVatResult; tripIds: string[] }>();

  records.forEach((record, index) => {
    const fare = month.days[index];

    if (!fare) {
      return;
    }

    const key = `${fare.netAmount}|${fare.vatAmount}`;
    const shared = sharedFares.get(key) ?? { fare, tripIds: [] };
    shared.tripIds.push(record.id);
    sharedFares.set(key, shared);
  });

  await assertVatPeriodsOpen(
    records.map((record, index) => ({
      before: record.invoiceVoidedAt ? null : tripVatEffect(record),
      after: invoiceVatEffect(input, month.days[index]?.vatAmount ?? 0),
    })),
  );

  await assertNoActiveSefInvoice({
    tripIds: records.map((row) => row.id),
    groupIds: [groupId, ...records.map((row) => row.invoiceGroupId)],
  });

  await assertDocumentHasNoAllocations(
    records.flatMap((row) => [
      { targetType: 'TRIP_INVOICE' as const, targetId: row.id },
      ...(row.invoiceGroupId
        ? [{ targetType: 'TRIP_SERIES_INVOICE' as const, targetId: row.invoiceGroupId }]
        : []),
    ]),
  );

  const dueDate = await resolveInvoiceDueDate(input);

  await prisma.$transaction(async (tx) => {
    if (stornoed) {
      await releaseStornoedInvoice(tx, stornoed);
    }

    for (const { fare, tripIds } of sharedFares.values()) {
      await tx.trip.updateMany({
        where: { id: { in: tripIds } },
        data: {
          ...invoiceColumns(input, fare, groupId, dueDate),
          invoiceDescription: input.description
            ? input.description
            : `Prevoz radnika ${bounds.from} – ${bounds.to}, ${records.length} dana`,
        },
      });
    }
  });

  await syncSeriesInvoiceRevenue(groupId);

  const saved = await getTrip(trip.id);
  logger.info('Series month invoiced', {
    seriesId: trip.seriesId,
    groupId,
    days: records.length,
    gross: month.total.grossAmount,
  });

  return saved;
};

const auditReissue = (stornoed: StornoedInvoice, tripId: string): Promise<void> =>
  recordAuditEvent({
    action: 'SEF_INVOICE_REISSUED',
    entityType: 'SefInvoice',
    entityId: stornoed.sefInvoiceId,
    metadata: { invoiceNumber: stornoed.invoiceNumber, tripId },
  });

export const invoiceTrip = async (id: string, input: TripInvoiceWriteRequest): Promise<TripDto> => {
  const current = await getTrip(id);
  const previousGroupId = current.invoiceGroupId;
  const stornoed = input.reissueStornoed ? await loadStornoedInvoice(current, input) : null;

  if (!stornoed) {
    assertTripInvoiceNotVoided(current);
  }

  await assertNoActiveSefInvoice({ tripIds: [id], groupIds: [previousGroupId] });
  await assertDocumentHasNoAllocations([
    { targetType: 'TRIP_INVOICE', targetId: id },
    ...(previousGroupId
      ? [{ targetType: 'TRIP_SERIES_INVOICE' as const, targetId: previousGroupId }]
      : []),
  ]);
  await assertAfterOpeningCutover(prisma, {
    partnerId: current.partnerId,
    occurredAt: parseDate(input.invoicedAt),
    paymentMethod: input.paymentMethod,
  });

  await assertInvoiceNumberFree(current, input);

  if (!input.billSeriesMonth) {
    await assertVatPeriodsOpen([
      {
        // A stornoed invoice already left the VAT of its month.
        before: stornoed ? null : tripVatEffect(current),
        after: invoiceVatEffect(input, fareForInvoice(input).vatAmount),
      },
    ]);
  }

  if (input.paymentMethod === 'CASH') {
    const [cashPayments, officialAllocations] = await Promise.all([
      prisma.tripCashPayment.aggregate({ where: { tripId: id }, _sum: { amount: true } }),
      prisma.paymentAllocation.count({
        where: {
          OR: [
            { targetType: 'TRIP_INVOICE', targetId: id },
            ...(previousGroupId
              ? [{ targetType: 'TRIP_SERIES_INVOICE' as const, targetId: previousGroupId }]
              : []),
          ],
        },
      }),
    ]);

    if (officialAllocations > 0) {
      throw badRequest('Vožnja ima zvanične uplate i ne može se prebaciti u keš evidenciju.');
    }

    const paidAmount = cashPayments._sum.amount ?? 0;
    const nextTotal = fareForInvoice(input).grossAmount;

    if (paidAmount > nextTotal + 0.005) {
      throw badRequest('Nova cena je manja od već evidentirane keš naplate.');
    }
  } else {
    const cashPaymentCount = await prisma.tripCashPayment.count({ where: { tripId: id } });

    if (cashPaymentCount > 0) {
      throw badRequest(
        'Vožnja ima keš naplate. Obrišite ih pre prelaska na plaćanje preko računa.',
      );
    }
  }

  if (input.billSeriesMonth) {
    const saved = await invoiceSeriesMonth(current, input, stornoed);

    if (stornoed) {
      await auditReissue(stornoed, id);
    }

    if (previousGroupId && previousGroupId !== saved.invoiceGroupId) {
      await syncSeriesInvoiceRevenue(previousGroupId);
    }

    return saved;
  }

  const fare = fareForInvoice(input);
  const cashCollected =
    input.paymentMethod === 'CASH'
      ? ((
          await prisma.tripCashPayment.aggregate({
            where: { tripId: id },
            _sum: { amount: true },
          })
        )._sum.amount ?? 0)
      : 0;
  const dueDate = await resolveInvoiceDueDate(input);
  const record = await prisma.$transaction(async (tx) => {
    if (stornoed) {
      await releaseStornoedInvoice(tx, stornoed);
    }

    return tx.trip.update({
      where: { id },
      data: {
        ...invoiceColumns(input, fare, null, dueDate),
        ...(input.paymentMethod === 'CASH'
          ? {
              paidAt: cashCollected + 0.005 >= fare.grossAmount ? current.paidAt : null,
            }
          : {}),
      },
      include: tripInclude,
    });
  });

  if (stornoed) {
    await auditReissue(stornoed, id);
  }

  const trip = toTripDto(record);
  await syncTripRevenue(trip);

  if (previousGroupId) {
    await syncSeriesInvoiceRevenue(previousGroupId);
  }

  logger.info('Trip invoiced', {
    tripId: id,
    referenceNumber: trip.referenceNumber,
    gross: fare.grossAmount,
  });

  return trip;
};

const roundMoney = (value: number): number => Math.round(value * 100) / 100;

const cashTripCustomer = (trip: {
  clientName: string | null;
  partner: {
    type: string;
    companyName: string | null;
    firstName: string | null;
    lastName: string | null;
  } | null;
}): string => {
  if (trip.clientName?.trim()) {
    return trip.clientName.trim();
  }

  if (!trip.partner) {
    return 'Bez kupca';
  }

  if (trip.partner.type === 'INDIVIDUAL') {
    return `${trip.partner.firstName ?? ''} ${trip.partner.lastName ?? ''}`.trim() || 'Bez kupca';
  }

  return trip.partner.companyName?.trim() || 'Bez kupca';
};

const toCashPaymentDto = (payment: {
  id: string;
  tripId: string;
  amount: number;
  paidAt: Date;
  note: string | null;
  createdAt: Date;
  updatedAt: Date;
}): TripCashPaymentDto => ({
  id: payment.id,
  tripId: payment.tripId,
  amount: payment.amount,
  paidAt: toIsoDate(payment.paidAt),
  note: payment.note,
  createdAt: payment.createdAt.toISOString(),
  updatedAt: payment.updatedAt.toISOString(),
});

export const listCashTripLedger = async (
  query: CashTripLedgerQuery,
): Promise<CashTripLedgerDto> => {
  const records = await prisma.trip.findMany({
    where: {
      paymentMethod: 'CASH',
      cashRecordedAt: {
        not: null,
        ...(query.from ? { gte: parseDate(query.from) } : {}),
        ...(query.to ? { lte: parseDate(query.to) } : {}),
      },
      status: { notIn: ['CANCELLED', 'FREE'] },
      ...(query.search
        ? {
            OR: [
              { referenceNumber: { contains: query.search, mode: 'insensitive' } },
              { origin: { contains: query.search, mode: 'insensitive' } },
              { destination: { contains: query.search, mode: 'insensitive' } },
              { clientName: { contains: query.search, mode: 'insensitive' } },
              { cashRecipient: { contains: query.search, mode: 'insensitive' } },
              { partner: { companyName: { contains: query.search, mode: 'insensitive' } } },
              { partner: { firstName: { contains: query.search, mode: 'insensitive' } } },
              { partner: { lastName: { contains: query.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    },
    include: {
      partner: { select: { type: true, companyName: true, firstName: true, lastName: true } },
      cashPayments: { orderBy: [{ paidAt: 'desc' }, { createdAt: 'desc' }] },
    },
    orderBy: [{ cashRecordedAt: 'desc' }, { departureDate: 'desc' }],
  });

  const rows = records.map((trip): CashTripLedgerRowDto => {
    const totalAmount = roundMoney(trip.cashAmount ?? trip.price ?? 0);
    const collectedAmount = roundMoney(
      trip.cashPayments.reduce((sum, payment) => sum + payment.amount, 0),
    );
    const remainingAmount = roundMoney(Math.max(0, totalAmount - collectedAmount));

    return {
      tripId: trip.id,
      referenceNumber: trip.referenceNumber,
      departureDate: toIsoDate(trip.departureDate),
      recordedAt: toIsoDate(trip.cashRecordedAt!),
      route: `${trip.origin} – ${trip.destination}`,
      customer: cashTripCustomer(trip),
      cashRecipient: trip.cashRecipient,
      totalAmount,
      collectedAmount,
      remainingAmount,
      status: remainingAmount <= 0.005 ? 'PAID' : collectedAmount > 0.005 ? 'PARTIAL' : 'UNPAID',
      payments: trip.cashPayments.map(toCashPaymentDto),
    };
  });
  const filteredRows = query.status ? rows.filter((row) => row.status === query.status) : rows;
  const summary = filteredRows.reduce(
    (total, row) => ({
      tripCount: total.tripCount + 1,
      totalCharged: roundMoney(total.totalCharged + row.totalAmount),
      totalCollected: roundMoney(total.totalCollected + row.collectedAmount),
      totalRemaining: roundMoney(total.totalRemaining + row.remainingAmount),
    }),
    { tripCount: 0, totalCharged: 0, totalCollected: 0, totalRemaining: 0 },
  );
  const start = (query.page - 1) * query.limit;

  return {
    summary,
    items: filteredRows.slice(start, start + query.limit),
    pagination: buildPaginationMeta({
      page: query.page,
      limit: query.limit,
      total: filteredRows.length,
    }),
  };
};

const cashTripBalance = async (tripId: string): Promise<{ total: number; collected: number }> => {
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    select: { paymentMethod: true, cashRecordedAt: true, cashAmount: true, price: true },
  });

  if (!trip || trip.paymentMethod !== 'CASH' || !trip.cashRecordedAt) {
    throw badRequest('Keš vožnja nije pronađena.');
  }

  const payments = await prisma.tripCashPayment.aggregate({
    where: { tripId },
    _sum: { amount: true },
  });

  return {
    total: roundMoney(trip.cashAmount ?? trip.price ?? 0),
    collected: roundMoney(payments._sum.amount ?? 0),
  };
};

export const createTripCashPayment = async (
  tripId: string,
  input: TripCashPaymentWriteRequest,
): Promise<TripCashPaymentDto> => {
  const balance = await cashTripBalance(tripId);
  const remaining = roundMoney(balance.total - balance.collected);

  if (input.amount > remaining + 0.005) {
    throw badRequest(`Naplata je veća od preostalog iznosa (${remaining.toFixed(2)} RSD).`);
  }

  const payment = await prisma.$transaction(async (tx) => {
    const created = await tx.tripCashPayment.create({
      data: { tripId, amount: input.amount, paidAt: parseDate(input.paidAt), note: input.note },
    });
    const isPaid = balance.collected + input.amount + 0.005 >= balance.total;
    await tx.trip.update({
      where: { id: tripId },
      data: { paidAt: isPaid ? parseDate(input.paidAt) : null },
    });
    return created;
  });

  return toCashPaymentDto(payment);
};

export const deleteTripCashPayment = async (
  tripId: string,
  paymentId: string,
): Promise<{ id: string; deleted: true }> => {
  const payment = await prisma.tripCashPayment.findFirst({ where: { id: paymentId, tripId } });

  if (!payment) {
    throw notFound('Keš naplata nije pronađena.');
  }

  await prisma.$transaction(async (tx) => {
    await tx.tripCashPayment.delete({ where: { id: paymentId } });
    await tx.trip.update({ where: { id: tripId }, data: { paidAt: null } });
  });

  return { id: paymentId, deleted: true };
};

export const deleteTrip = async (id: string): Promise<DeleteTripResult> => {
  const existing = await getTrip(id);
  await assertVatPeriodsOpen([{ before: tripVatEffect(existing), after: null }]);
  await assertNoActiveSefInvoice({ tripIds: [id], groupIds: [existing.invoiceGroupId] });
  await assertDocumentHasNoAllocations([
    { targetType: 'TRIP_INVOICE', targetId: id },
    ...(existing.invoiceGroupId
      ? [{ targetType: 'TRIP_SERIES_INVOICE' as const, targetId: existing.invoiceGroupId }]
      : []),
  ]);

  const [expenses, tripDrivers] = await Promise.all([
    prisma.tripExpense.findMany({ where: { tripId: id }, select: { id: true, fileId: true } }),
    prisma.tripDriver.findMany({ where: { tripId: id }, select: { id: true } }),
  ]);

  await Promise.all([
    ...expenses.map(async (expense) => {
      await deleteOperationalPosting('TRIP_EXPENSE', expense.id);
      await deleteAttachedFile(expense.fileId);
    }),
    ...tripDrivers.flatMap((tripDriver) => [
      deleteOperationalPosting('TRIP_DRIVER_PER_DIEM', tripDriver.id),
      deleteOperationalPosting('TRIP_DRIVER_ADVANCE', tripDriver.id),
    ]),
    deleteOperationalPosting('TRIP_REVENUE', id),
  ]);

  // TripVehicle/TripDriver/TripExpense rows cascade automatically (onDelete: Cascade). Its
  // Predračun/Račun stay, voided, so their numbers are never issued again.
  const voided = await prisma.$transaction(async (tx) => {
    const documents = await voidTripDocuments(tx, [id]);
    await tx.trip.delete({ where: { id } });

    return documents;
  });
  await auditVoidedDocuments(voided);

  if (existing.invoiceGroupId) {
    await syncSeriesInvoiceRevenue(existing.invoiceGroupId);
  }

  logger.info('Trip deleted', { tripId: id });

  return { id, deleted: true };
};

export const getTripStats = async (query: TripStatsQueryRequest): Promise<TripStatsDto> => {
  const defaults = defaultTripStatsRange();
  const from = query.from ?? defaults.from;
  const to = query.to ?? defaults.to;

  const records = await prisma.trip.findMany({
    where: { departureDate: { gte: parseDate(from), lte: parseDate(to) } },
    select: {
      status: true,
      departureDate: true,
      origin: true,
      destination: true,
      price: true,
      invoiceVoidedAt: true,
      paymentMethod: true,
      distanceKm: true,
      partnerId: true,
      clientName: true,
      partner: { select: { type: true, companyName: true, firstName: true, lastName: true } },
    },
  });

  return buildTripStats(
    records.map((record) => ({
      status: record.status,
      departureDate: toIsoDate(record.departureDate),
      origin: record.origin,
      destination: record.destination,
      // A rejected or stornoed invoice brought no revenue; the trip itself still counts.
      price: record.invoiceVoidedAt ? null : record.price,
      paymentMethod: record.paymentMethod,
      distanceKm: record.distanceKm,
      partnerId: record.partnerId,
      partnerLabel: record.partner
        ? record.partner.type === 'INDIVIDUAL'
          ? `${record.partner.firstName ?? ''} ${record.partner.lastName ?? ''}`.trim()
          : (record.partner.companyName ?? null)
        : null,
      clientName: record.clientName,
    })),
    from,
    to,
  );
};
