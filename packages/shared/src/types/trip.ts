import type { PartnerType } from './partner';
import type { Currency, PaymentMethod } from './transaction';
import type { PaginationMeta } from './api';
import type { TripTransportPermitDto } from './transport-permit';
import type { SefInvoiceVoidStatus } from './sef';

export const TRIP_STATUSES = ['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'FREE'] as const;

export type TripStatus = (typeof TRIP_STATUSES)[number];

export const TRIP_STATUS_LABELS: Record<TripStatus, string> = {
  PLANNED: 'Planirano',
  IN_PROGRESS: 'U toku',
  COMPLETED: 'Završeno',
  CANCELLED: 'Otkazano / Storno',
  FREE: 'Gratis',
};

/** Customer billing state shown on the schedule. Operational `TripStatus` stays on the trip itself. */
export const TRIP_BILLING_STATUSES = ['UNINVOICED', 'INVOICED', 'PAID', 'VOIDED'] as const;

export type TripBillingStatus = (typeof TRIP_BILLING_STATUSES)[number];

export const TRIP_BILLING_STATUS_LABELS: Record<TripBillingStatus, string> = {
  UNINVOICED: 'Nije fakturisano',
  INVOICED: 'Fakturisano',
  PAID: 'Plaćeno',
  VOIDED: 'Faktura poništena',
};

export const tripBillingStatus = (trip: {
  invoicedAt: string | null;
  paidAt: string | null;
  cashRecordedAt?: string | null;
  invoiceVoidStatus?: SefInvoiceVoidStatus | null;
}): TripBillingStatus => {
  if (trip.invoiceVoidStatus) {
    return 'VOIDED';
  }

  if (trip.paidAt) {
    return 'PAID';
  }

  if (trip.invoicedAt || trip.cashRecordedAt) {
    return 'INVOICED';
  }

  return 'UNINVOICED';
};

export const TRIP_SERIES_FREQUENCIES = ['DAILY', 'WEEKLY'] as const;

export type TripSeriesFrequency = (typeof TRIP_SERIES_FREQUENCIES)[number];

export const TRIP_SERIES_FREQUENCY_LABELS: Record<TripSeriesFrequency, string> = {
  DAILY: 'Svaki dan',
  WEEKLY: 'Određeni dani u nedelji',
};

export interface TripSeriesScheduleInput {
  frequency: TripSeriesFrequency;
  daysOfWeek: number[];
  startDate: string;
  endDate: string;
  pauses: Array<{ startDate: string; endDate: string }>;
}

/** Returns every ISO date that a recurring trip schedule will generate. */
export const buildTripSeriesOccurrenceDates = ({
  frequency,
  daysOfWeek,
  startDate,
  endDate,
  pauses,
}: TripSeriesScheduleInput): string[] => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    return [];
  }

  const cursor = new Date(`${startDate}T00:00:00.000Z`);
  const end = new Date(`${endDate}T00:00:00.000Z`);

  if (
    Number.isNaN(cursor.getTime()) ||
    Number.isNaN(end.getTime()) ||
    cursor.toISOString().slice(0, 10) !== startDate ||
    end.toISOString().slice(0, 10) !== endDate ||
    cursor > end
  ) {
    return [];
  }

  const dates: string[] = [];
  const daySet = new Set(daysOfWeek);

  while (cursor <= end) {
    const isoDate = cursor.toISOString().slice(0, 10);
    const paused = pauses.some((pause) => pause.startDate <= isoDate && isoDate <= pause.endDate);

    if ((frequency === 'DAILY' || daySet.has(cursor.getUTCDay())) && !paused) {
      dates.push(isoDate);
    }

    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return dates;
};

/** 0 = Sunday .. 6 = Saturday, matching JS `Date#getUTCDay()`. */
export const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;

export const WEEKDAY_LABELS: Record<number, string> = {
  0: 'Nedelja',
  1: 'Ponedeljak',
  2: 'Utorak',
  3: 'Sreda',
  4: 'Četvrtak',
  5: 'Petak',
  6: 'Subota',
};

export const WEEKDAY_SHORT_LABELS: Record<number, string> = {
  0: 'Ned',
  1: 'Pon',
  2: 'Uto',
  3: 'Sre',
  4: 'Čet',
  5: 'Pet',
  6: 'Sub',
};

export const TRIP_KM_SOURCES = ['ADMIN', 'DRIVER'] as const;
export type TripKmSource = (typeof TRIP_KM_SOURCES)[number];

export const TRIP_KM_SOURCE_LABELS: Record<TripKmSource, string> = {
  ADMIN: 'uneo admin',
  DRIVER: 'uneo vozač',
};

export interface TripVehicleDto {
  id: string;
  make: string;
  model: string;
  licensePlate: string;
  /** Odometer of this vehicle at the start / end of the job. */
  startKm: number | null;
  endKm: number | null;
  /** `endKm - startKm`, or null until both readings are known. */
  distanceKm: number | null;
  /** Odometer leaving the garage and back in it; their difference includes the empty legs. */
  garageStartKm: number | null;
  garageEndKm: number | null;
  garageDistanceKm: number | null;
  kmSource: TripKmSource | null;
  kmUpdatedAt: string | null;
}

const roundKm = (value: number): number => Math.round(value * 10) / 10;

/** Distance of one vehicle on a trip, or null while a reading is missing or inconsistent. */
export const tripVehicleDistanceKm = (
  startKm: number | null | undefined,
  endKm: number | null | undefined,
): number | null => {
  if (
    startKm == null ||
    endKm == null ||
    !Number.isFinite(startKm) ||
    !Number.isFinite(endKm) ||
    endKm < startKm
  ) {
    return null;
  }

  return roundKm(endKm - startKm);
};

/**
 * Trip distance as the sum over its vehicles. Vehicles still missing a reading
 * are left out; null when no vehicle has both readings yet.
 */
export const sumTripVehicleDistanceKm = (
  vehicles: ReadonlyArray<{ startKm: number | null; endKm: number | null }>,
): number | null => {
  const distances = vehicles
    .map((vehicle) => tripVehicleDistanceKm(vehicle.startKm, vehicle.endKm))
    .filter((distance): distance is number => distance !== null);

  return distances.length === 0 ? null : roundKm(distances.reduce((sum, km) => sum + km, 0));
};

/** Hard cap on drivers assigned to one trip (and therefore on per-diem rows). */
export const MAX_TRIP_DRIVERS = 3;
export const MAX_TRIP_PERMITS = 20;

/** Planned buses on one job, including Expo-style runs before plates are assigned. */
export const MAX_TRIP_VEHICLES = 20;

export const PER_DIEM_STATUSES = ['DRAFT', 'APPROVED', 'PAID'] as const;
export type PerDiemStatus = (typeof PER_DIEM_STATUSES)[number];

export const PER_DIEM_STATUS_LABELS: Record<PerDiemStatus, string> = {
  DRAFT: 'Nacrt',
  APPROVED: 'Odobreno',
  PAID: 'Isplaćeno',
};

export const ADVANCE_STATUSES = ['DRAFT', 'PAID', 'SETTLED'] as const;
export type AdvanceStatus = (typeof ADVANCE_STATUSES)[number];

export const ADVANCE_STATUS_LABELS: Record<AdvanceStatus, string> = {
  DRAFT: 'Planirano',
  PAID: 'Dato vozaču',
  SETTLED: 'Razduženo',
};

export const PER_DIEM_CURRENCIES = ['RSD', 'EUR'] as const;
export type PerDiemCurrency = (typeof PER_DIEM_CURRENCIES)[number];

export interface TripDriverDto {
  id: string;
  firstName: string;
  lastName: string;
  perDiemAmount: number | null;
  perDiemCurrency: PerDiemCurrency;
  perDiemStatus: PerDiemStatus;
  /** Actual amount paid in RSD. Finance is posted only from this value. */
  perDiemPaidAmount: number | null;
  perDiemPaidAt: string | null;
  advanceAmount: number | null;
  advanceStatus: AdvanceStatus;
  advancePaidAt: string | null;
  /** When the driver confirmed the assignment in the portal; null until then. */
  confirmedAt: string | null;
  /** When the driver accepted the advance in the portal. */
  advanceAcceptedAt: string | null;
}

export interface TripPartnerDto {
  id: string;
  type: PartnerType;
  companyName: string | null;
  firstName: string | null;
  lastName: string | null;
}

export interface TripContractDto {
  id: string;
  origin: string;
  destination: string;
}

/** A date range within the series that generation skips — e.g. collective annual leave. */
export interface TripSeriesPauseDto {
  id: string;
  startDate: string;
  endDate: string;
  reason: string | null;
}

export interface TripSeriesDto {
  id: string;
  name: string | null;
  frequency: TripSeriesFrequency;
  daysOfWeek: number[];
  startDate: string;
  endDate: string;
  isActive: boolean;
  terminatedAt: string | null;
  pauses: TripSeriesPauseDto[];
  createdAt: string;
  updatedAt: string;
}

export interface TripDto {
  id: string;
  /** Assigned once invoicing happens — most trips start out without one. */
  referenceNumber: string | null;
  departureDate: string;
  returnDate: string | null;
  country: string | null;
  origin: string;
  destination: string;
  passengerCount: number | null;
  partnerId: string | null;
  partner: TripPartnerDto | null;
  carrierId: string | null;
  carrier: TripPartnerDto | null;
  paidAt: string | null;
  invoicedAt: string | null;
  /**
   * Set when the buyer rejected the invoice on SEF or it was stornoed. The invoice data stays for
   * the record, but it is out of receivables, revenue and VAT, and the trip cannot be invoiced again.
   */
  invoiceVoidStatus: SefInvoiceVoidStatus | null;
  invoiceVoidedAt: string | null;
  /** Date when the invoiced transport service was supplied. */
  invoiceSupplyDate: string | null;
  /** Payment due date as saved with the invoice; null on invoices issued before it existed. */
  invoiceDueDate: string | null;
  startKm: number | null;
  endKm: number | null;
  fuelLiters: number | null;
  clientName: string | null;
  notes: string | null;
  /** Pickup time on the departure day ("HH:mm") and place, shown to the driver. */
  departureTime: string | null;
  /** Optional name of the place ("ispred Kuće cveća"); the address below is what the map uses. */
  pickupLocation: string | null;
  pickupStreet: string | null;
  pickupStreetNumber: string | null;
  pickupCity: string | null;
  /** Client-side organizer the driver can call on the day. */
  organizerName: string | null;
  organizerPhone: string | null;
  /** Program putovanja the driver confirms. */
  itinerary: string | null;
  price: number | null;
  /** True when the domestic fare was typed already including 10% VAT. */
  priceIncludesVat: boolean | null;
  invoiceDescription: string | null;
  /** Domestic fare as typed on the invoice. */
  invoiceDomesticAmount: number | null;
  /** Foreign fare as typed. Always without VAT. */
  invoiceForeignAmount: number | null;
  invoiceDomesticKm: number | null;
  invoiceTotalKm: number | null;
  invoiceNetAmount: number | null;
  invoiceVatAmount: number | null;
  /** What the customer owes for this row. Account and cash collections are settled separately. */
  invoiceGrossAmount: number | null;
  /** Set when this day belongs to one monthly series invoice. */
  invoiceGroupId: string | null;
  /** EUR invoices keep the typed fares in EUR; net/VAT/gross above are dinars at the rate. */
  invoiceCurrency: Currency;
  invoiceExchangeRate: number | null;
  invoiceCurrencyGrossAmount: number | null;
  /** Tolls passed on to the customer, as typed; in the amount due, outside VAT. */
  invoiceExtraAmount: number | null;
  invoiceExtraDescription: string | null;
  /** Person who receives/holds cash for this internal cash trip. */
  cashRecipient: string | null;
  /** Date and amount recorded only in the internal cash ledger. */
  cashRecordedAt: string | null;
  cashAmount: number | null;
  cashDescription: string | null;
  paymentMethod: PaymentMethod | null;
  status: TripStatus;
  contractId: string | null;
  contract: TripContractDto | null;
  distanceKm: number | null;
  seriesId: string | null;
  /** How many buses this job needs, even when specific plates are not assigned yet. */
  vehicleCount: number;
  vehicles: TripVehicleDto[];
  drivers: TripDriverDto[];
  /** Ministry permits used on this trip. */
  permits: TripTransportPermitDto[];
  /** What drivers sent from the driver portal for this trip. */
  driverReports: { count: number; pendingExpenses: number; returned: number };
  createdAt: string;
  updatedAt: string;
}

export const CASH_TRIP_PAYMENT_STATUSES = ['UNPAID', 'PARTIAL', 'PAID'] as const;

export type CashTripPaymentStatus = (typeof CASH_TRIP_PAYMENT_STATUSES)[number];

export const CASH_TRIP_PAYMENT_STATUS_LABELS: Record<CashTripPaymentStatus, string> = {
  UNPAID: 'Nije naplaćeno',
  PARTIAL: 'Delimično naplaćeno',
  PAID: 'Naplaćeno',
};

export interface TripCashPaymentDto {
  id: string;
  tripId: string;
  amount: number;
  paidAt: string;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CashTripLedgerRowDto {
  tripId: string;
  referenceNumber: string | null;
  departureDate: string;
  recordedAt: string;
  route: string;
  customer: string;
  cashRecipient: string | null;
  totalAmount: number;
  collectedAmount: number;
  remainingAmount: number;
  status: CashTripPaymentStatus;
  payments: TripCashPaymentDto[];
}

export interface CashTripLedgerSummaryDto {
  tripCount: number;
  totalCharged: number;
  totalCollected: number;
  totalRemaining: number;
}

export interface CashTripLedgerDto {
  summary: CashTripLedgerSummaryDto;
  items: CashTripLedgerRowDto[];
  pagination: PaginationMeta;
}

export interface DeleteTripResult {
  id: string;
  deleted: true;
}

export interface DeleteTripSeriesResult {
  id: string;
  deleted: true;
}

export interface GenerateTripSeriesResult {
  series: TripSeriesDto;
  trips: TripDto[];
  generatedCount: number;
}

export interface BulkUpdateTripSeriesResult {
  updatedCount: number;
}

export interface EditTripSeriesResult {
  updatedCount: number;
  /** Days that already have an invoice or a payment. Their price is left as recorded. */
  priceKeptCount: number;
  /** Days every trip moved by; 0 when the start date stayed. */
  shiftedDays: number;
}

export interface TerminateTripSeriesResult {
  series: TripSeriesDto;
  deletedCount: number;
}

/** "Bulevar oslobođenja 10, Novi Sad", or null unless street, number and city are all set. */
export const tripPickupAddress = (trip: {
  pickupStreet: string | null;
  pickupStreetNumber: string | null;
  pickupCity: string | null;
}): string | null =>
  trip.pickupStreet && trip.pickupStreetNumber && trip.pickupCity
    ? `${trip.pickupStreet} ${trip.pickupStreetNumber}, ${trip.pickupCity}`
    : null;

/** "Polazište - Odredište" — the two-field split displayed as one route string. */
export const tripRouteLabel = (trip: Pick<TripDto, 'origin' | 'destination'>): string =>
  `${trip.origin} - ${trip.destination}`;

/** Registered partner if linked, otherwise the free-text client name. */
export const tripClientDisplayName = (trip: Pick<TripDto, 'partner' | 'clientName'>): string => {
  if (trip.partner) {
    return trip.partner.type === 'INDIVIDUAL'
      ? `${trip.partner.firstName ?? ''} ${trip.partner.lastName ?? ''}`.trim()
      : (trip.partner.companyName ?? '');
  }

  return trip.clientName ?? '';
};

export const tripVehicleCountLabel = (count: number): string =>
  count === 1 ? '1 vozilo' : `${count} vozila`;

/** Plates when known; otherwise the planned bus count (e.g. "3 vozila"). */
export const tripVehicleDisplay = (trip: Pick<TripDto, 'vehicleCount' | 'vehicles'>): string => {
  const plates = trip.vehicles.map((vehicle) => vehicle.licensePlate).filter(Boolean);
  const count = Math.max(trip.vehicleCount, plates.length, 1);

  if (plates.length === 0) {
    return tripVehicleCountLabel(count);
  }

  if (count > plates.length) {
    return `${plates.join(', ')} · ${tripVehicleCountLabel(count)}`;
  }

  return plates.join(', ');
};

/** Consecutive trips already ordered by departure date, bucketed for the day-grouped list. */
export const groupTripsByDepartureDate = <T extends { departureDate: string }>(
  trips: T[],
): Array<{ date: string; trips: T[] }> => {
  const groups: Array<{ date: string; trips: T[] }> = [];

  for (const trip of trips) {
    const last = groups.at(-1);

    if (last && last.date === trip.departureDate) {
      last.trips.push(trip);
    } else {
      groups.push({ date: trip.departureDate, trips: [trip] });
    }
  }

  return groups;
};
