import type {
  Currency,
  PartnerType,
  PaymentMethod,
  TripDriverDto,
  TripDto,
  TripPartnerDto,
  TripSeriesDto,
  TripSeriesFrequency,
  TripSeriesPauseDto,
  DriverReportStatus,
  TripKmSource,
  TripStatus,
  TripVehicleDto,
  SefInvoiceStatus,
} from '@rental-admin/shared';
import { isSefInvoiceVoidStatus, tripVehicleDistanceKm } from '@rental-admin/shared';

import { toTripTransportPermitDto } from './transport-permit-mapper';

export interface TripVehicleAssignmentRecord {
  startKm?: number | null;
  endKm?: number | null;
  garageStartKm?: number | null;
  garageEndKm?: number | null;
  kmSource?: TripKmSource | null;
  kmUpdatedAt?: Date | null;
  vehicle: { id: string; make: string; model: string; licensePlate: string };
}

export const toTripVehicleDto = (assignment: TripVehicleAssignmentRecord): TripVehicleDto => ({
  id: assignment.vehicle.id,
  make: assignment.vehicle.make,
  model: assignment.vehicle.model,
  licensePlate: assignment.vehicle.licensePlate,
  startKm: assignment.startKm ?? null,
  endKm: assignment.endKm ?? null,
  distanceKm: tripVehicleDistanceKm(assignment.startKm, assignment.endKm),
  garageStartKm: assignment.garageStartKm ?? null,
  garageEndKm: assignment.garageEndKm ?? null,
  garageDistanceKm: tripVehicleDistanceKm(assignment.garageStartKm, assignment.garageEndKm),
  kmSource: assignment.kmSource ?? null,
  kmUpdatedAt: assignment.kmUpdatedAt ? assignment.kmUpdatedAt.toISOString() : null,
});

export interface TripDriverAssignmentRecord {
  perDiemAmount: number | null;
  perDiemCurrency?: 'RSD' | 'EUR';
  perDiemStatus?: 'DRAFT' | 'APPROVED' | 'PAID';
  perDiemPaidAmount?: number | null;
  perDiemPaidAt?: Date | null;
  advanceAmount: number | null;
  advanceStatus?: 'DRAFT' | 'PAID' | 'SETTLED';
  advancePaidAt?: Date | null;
  confirmedAt?: Date | null;
  advanceAcceptedAt?: Date | null;
  driver: { id: string; firstName: string; lastName: string };
}

export interface TripPartnerRecord {
  id: string;
  type: PartnerType;
  companyName: string | null;
  firstName: string | null;
  lastName: string | null;
}

export interface TripContractRecord {
  id: string;
  origin: string;
  destination: string;
}

export interface TripRecord {
  id: string;
  referenceNumber: string | null;
  departureDate: Date;
  returnDate: Date | null;
  country: string | null;
  origin: string;
  destination: string;
  passengerCount: number | null;
  partnerId: string | null;
  clientName: string | null;
  notes: string | null;
  departureTime?: string | null;
  pickupLocation?: string | null;
  pickupStreet?: string | null;
  pickupStreetNumber?: string | null;
  pickupCity?: string | null;
  organizerName?: string | null;
  organizerPhone?: string | null;
  itinerary?: string | null;
  price: number | null;
  priceIncludesVat: boolean | null;
  invoiceDescription: string | null;
  invoiceDomesticAmount: number | null;
  invoiceForeignAmount: number | null;
  invoiceDomesticKm: number | null;
  invoiceTotalKm: number | null;
  invoiceNetAmount: number | null;
  invoiceVatAmount: number | null;
  invoiceGrossAmount: number | null;
  invoiceGroupId: string | null;
  invoiceCurrency: Currency;
  invoiceExchangeRate: number | null;
  invoiceCurrencyGrossAmount: number | null;
  invoiceExtraAmount: number | null;
  invoiceExtraDescription: string | null;
  cashRecipient: string | null;
  cashRecordedAt: Date | null;
  cashAmount: number | null;
  cashDescription: string | null;
  paymentMethod: PaymentMethod | null;
  status: TripStatus;
  contractId: string | null;
  distanceKm: number | null;
  seriesId: string | null;
  paidAt: Date | null;
  invoicedAt: Date | null;
  invoiceVoidedAt: Date | null;
  invoiceVoidStatus: SefInvoiceStatus | null;
  invoiceSupplyDate: Date | null;
  invoiceDueDate: Date | null;
  startKm: number | null;
  endKm: number | null;
  fuelLiters: number | null;
  carrierId: string | null;
  vehicleCount: number;
  createdAt: Date;
  updatedAt: Date;
  partner: TripPartnerRecord | null;
  carrier: TripPartnerRecord | null;
  contract: TripContractRecord | null;
  vehicles: TripVehicleAssignmentRecord[];
  drivers: TripDriverAssignmentRecord[];
  /** Reports drivers sent from the portal, with how many expenses still wait. */
  driverReports?: Array<{ status: DriverReportStatus; _count: { expenses: number } }>;
  /** Ministry permits used on this trip; omitted by queries that do not need them. */
  transportPermits?: Array<{
    id: string;
    number: string;
    country: string | null;
    assignedAt: Date;
  }>;
}

export interface TripSeriesPauseRecord {
  id: string;
  startDate: Date;
  endDate: Date;
  reason: string | null;
}

export interface TripSeriesRecord {
  id: string;
  name: string | null;
  frequency: TripSeriesFrequency;
  daysOfWeek: number[];
  startDate: Date;
  endDate: Date;
  isActive: boolean;
  terminatedAt: Date | null;
  pauses: TripSeriesPauseRecord[];
  createdAt: Date;
  updatedAt: Date;
}

const toIsoDate = (value: Date): string => value.toISOString().slice(0, 10);

export const toTripPartnerDto = (partner: TripPartnerRecord): TripPartnerDto => ({
  id: partner.id,
  type: partner.type,
  companyName: partner.companyName,
  firstName: partner.firstName,
  lastName: partner.lastName,
});

export const toTripDto = (record: TripRecord): TripDto => ({
  id: record.id,
  referenceNumber: record.referenceNumber,
  departureDate: toIsoDate(record.departureDate),
  returnDate: record.returnDate ? toIsoDate(record.returnDate) : null,
  country: record.country,
  origin: record.origin,
  destination: record.destination,
  passengerCount: record.passengerCount,
  partnerId: record.partnerId,
  partner: record.partner ? toTripPartnerDto(record.partner) : null,
  carrierId: record.carrierId,
  carrier: record.carrier ? toTripPartnerDto(record.carrier) : null,
  paidAt: record.paidAt ? toIsoDate(record.paidAt) : null,
  invoicedAt: record.invoicedAt ? toIsoDate(record.invoicedAt) : null,
  invoiceVoidStatus:
    record.invoiceVoidStatus && isSefInvoiceVoidStatus(record.invoiceVoidStatus)
      ? record.invoiceVoidStatus
      : null,
  invoiceVoidedAt: record.invoiceVoidedAt ? record.invoiceVoidedAt.toISOString() : null,
  invoiceSupplyDate: record.invoiceSupplyDate ? toIsoDate(record.invoiceSupplyDate) : null,
  invoiceDueDate: record.invoiceDueDate ? toIsoDate(record.invoiceDueDate) : null,
  startKm: record.startKm,
  endKm: record.endKm,
  fuelLiters: record.fuelLiters,
  clientName: record.clientName,
  notes: record.notes,
  departureTime: record.departureTime ?? null,
  pickupLocation: record.pickupLocation ?? null,
  pickupStreet: record.pickupStreet ?? null,
  pickupStreetNumber: record.pickupStreetNumber ?? null,
  pickupCity: record.pickupCity ?? null,
  organizerName: record.organizerName ?? null,
  organizerPhone: record.organizerPhone ?? null,
  itinerary: record.itinerary ?? null,
  price: record.price,
  priceIncludesVat: record.priceIncludesVat,
  invoiceDescription: record.invoiceDescription,
  invoiceDomesticAmount: record.invoiceDomesticAmount,
  invoiceForeignAmount: record.invoiceForeignAmount,
  invoiceDomesticKm: record.invoiceDomesticKm,
  invoiceTotalKm: record.invoiceTotalKm,
  invoiceNetAmount: record.invoiceNetAmount,
  invoiceVatAmount: record.invoiceVatAmount,
  invoiceGrossAmount: record.invoiceGrossAmount,
  invoiceGroupId: record.invoiceGroupId,
  invoiceCurrency: record.invoiceCurrency,
  invoiceExchangeRate: record.invoiceExchangeRate,
  invoiceCurrencyGrossAmount: record.invoiceCurrencyGrossAmount,
  invoiceExtraAmount: record.invoiceExtraAmount,
  invoiceExtraDescription: record.invoiceExtraDescription,
  cashRecipient: record.cashRecipient,
  cashRecordedAt: record.cashRecordedAt ? toIsoDate(record.cashRecordedAt) : null,
  cashAmount: record.cashAmount,
  cashDescription: record.cashDescription,
  paymentMethod: record.paymentMethod,
  status: record.status,
  contractId: record.contractId,
  contract: record.contract
    ? {
        id: record.contract.id,
        origin: record.contract.origin,
        destination: record.contract.destination,
      }
    : null,
  distanceKm: record.distanceKm,
  seriesId: record.seriesId,
  vehicleCount: record.vehicleCount,
  vehicles: record.vehicles.map(toTripVehicleDto),
  permits: (record.transportPermits ?? []).map(toTripTransportPermitDto),
  driverReports: {
    count: record.driverReports?.length ?? 0,
    pendingExpenses: (record.driverReports ?? []).reduce(
      (sum, report) => sum + report._count.expenses,
      0,
    ),
    returned: (record.driverReports ?? []).filter((report) => report.status === 'RETURNED').length,
  },
  drivers: record.drivers.map((assignment): TripDriverDto => ({
    id: assignment.driver.id,
    firstName: assignment.driver.firstName,
    lastName: assignment.driver.lastName,
    perDiemAmount: assignment.perDiemAmount,
    perDiemCurrency: assignment.perDiemCurrency ?? 'RSD',
    perDiemStatus: assignment.perDiemStatus ?? 'DRAFT',
    perDiemPaidAmount: assignment.perDiemPaidAmount ?? null,
    perDiemPaidAt: assignment.perDiemPaidAt ? toIsoDate(assignment.perDiemPaidAt) : null,
    advanceAmount: assignment.advanceAmount,
    advanceStatus: assignment.advanceStatus ?? 'DRAFT',
    advancePaidAt: assignment.advancePaidAt ? toIsoDate(assignment.advancePaidAt) : null,
    confirmedAt: assignment.confirmedAt?.toISOString() ?? null,
    advanceAcceptedAt: assignment.advanceAcceptedAt?.toISOString() ?? null,
  })),
  createdAt: record.createdAt.toISOString(),
  updatedAt: record.updatedAt.toISOString(),
});

const toTripSeriesPauseDto = (record: TripSeriesPauseRecord): TripSeriesPauseDto => ({
  id: record.id,
  startDate: toIsoDate(record.startDate),
  endDate: toIsoDate(record.endDate),
  reason: record.reason,
});

export const toTripSeriesDto = (record: TripSeriesRecord): TripSeriesDto => ({
  id: record.id,
  name: record.name,
  frequency: record.frequency,
  daysOfWeek: record.daysOfWeek,
  startDate: toIsoDate(record.startDate),
  endDate: toIsoDate(record.endDate),
  isActive: record.isActive,
  terminatedAt: record.terminatedAt ? toIsoDate(record.terminatedAt) : null,
  pauses: record.pauses.map(toTripSeriesPauseDto),
  createdAt: record.createdAt.toISOString(),
  updatedAt: record.updatedAt.toISOString(),
});
