import {
  SEF_PURCHASE_INVOICE_STATUSES,
  type CompanyExpenseDto,
  type CompanyExpenseScope,
  type PaymentMethod,
  type SefPurchaseInvoiceStatus,
} from '@rental-admin/shared';

export interface CompanyExpenseVehicleRecord {
  id: string;
  make: string;
  model: string;
  licensePlate: string;
}

export interface CompanyExpenseRecord {
  id: string;
  issuedAt: Date;
  supplyDate: Date | null;
  invoiceNumber: string | null;
  supplier: string;
  description: string;
  amount: number;
  amountWithoutVat: number;
  vatAmount: number;
  amountWithVat: number;
  paymentMethod: PaymentMethod;
  scope: CompanyExpenseScope;
  vehicleId: string | null;
  vehicle: CompanyExpenseVehicleRecord | null;
  allVehicles: boolean;
  odometerKm: number | null;
  dueDate: Date | null;
  paidAt: Date | null;
  sefPurchaseStatus: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const toSefStatus = (value: string | null): SefPurchaseInvoiceStatus | null =>
  value === null
    ? null
    : (SEF_PURCHASE_INVOICE_STATUSES as readonly string[]).includes(value)
      ? (value as SefPurchaseInvoiceStatus)
      : 'UNKNOWN';

const toIsoDate = (value: Date): string => value.toISOString().slice(0, 10);

export const toCompanyExpenseDto = (record: CompanyExpenseRecord): CompanyExpenseDto => ({
  id: record.id,
  issuedAt: toIsoDate(record.issuedAt),
  supplyDate: record.supplyDate ? toIsoDate(record.supplyDate) : null,
  invoiceNumber: record.invoiceNumber,
  supplier: record.supplier,
  description: record.description,
  amount: record.amount,
  amountWithoutVat: record.amountWithoutVat,
  vatAmount: record.vatAmount,
  amountWithVat: record.amountWithVat,
  paymentMethod: record.paymentMethod,
  scope: record.scope,
  vehicleId: record.vehicleId,
  vehicle: record.vehicle
    ? {
        id: record.vehicle.id,
        make: record.vehicle.make,
        model: record.vehicle.model,
        licensePlate: record.vehicle.licensePlate,
      }
    : null,
  allVehicles: record.allVehicles,
  odometerKm: record.odometerKm,
  dueDate: record.dueDate ? toIsoDate(record.dueDate) : null,
  paidAt: record.paidAt ? toIsoDate(record.paidAt) : null,
  sefPurchaseStatus: toSefStatus(record.sefPurchaseStatus),
  createdAt: record.createdAt.toISOString(),
  updatedAt: record.updatedAt.toISOString(),
});
