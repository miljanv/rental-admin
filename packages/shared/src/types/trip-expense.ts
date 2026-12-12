import type { AttachedFileDto } from './file';
import type {
  PerDiemCurrency,
  PerDiemStatus,
  TripDriverDto,
  TripPartnerDto,
  TripVehicleDto,
} from './trip';
import type { PaymentMethod } from './transaction';

export const TRIP_EXPENSE_CATEGORIES = [
  'FUEL',
  'TOLL',
  'PARKING',
  'FOOD',
  'LODGING',
  'PER_DIEM',
  'ROADSIDE_REPAIR',
  'VISA_PERMIT',
  'OTHER',
] as const;

export type TripExpenseCategory = (typeof TRIP_EXPENSE_CATEGORIES)[number];

export const TRIP_EXPENSE_CATEGORY_LABELS: Record<TripExpenseCategory, string> = {
  FUEL: 'Gorivo',
  TOLL: 'Putarina',
  PARKING: 'Parking',
  FOOD: 'Ishrana',
  LODGING: 'Smeštaj',
  PER_DIEM: 'Dnevnice',
  ROADSIDE_REPAIR: 'Popravka na putu',
  VISA_PERMIT: 'Viza / dozvola',
  OTHER: 'Ostalo',
};

export const TRIP_EXPENSE_PAYMENT_METHODS = ['CASH', 'COMPANY_CARD', 'INVOICE'] as const;

export type TripExpensePaymentMethod = (typeof TRIP_EXPENSE_PAYMENT_METHODS)[number];

export const TRIP_EXPENSE_PAYMENT_METHOD_LABELS: Record<TripExpensePaymentMethod, string> = {
  CASH: 'Gotovina',
  COMPANY_CARD: 'Službena kartica',
  INVOICE: 'Faktura',
};

export interface TripExpenseDto {
  id: string;
  tripId: string;
  category: TripExpenseCategory;
  amount: number;
  paymentMethod: TripExpensePaymentMethod;
  /** The company card that paid, for COMPANY_CARD. */
  paymentCard: { id: string; name: string } | null;
  /** Driver whose paid travel advance funded this cash expense. */
  advanceDriver: { id: string; firstName: string; lastName: string } | null;
  note: string | null;
  file: AttachedFileDto | null;
  createdAt: string;
  updatedAt: string;
}

export interface DeleteTripExpenseResult {
  id: string;
  deleted: true;
}

export interface TripExpenseCategoryTotal {
  category: TripExpenseCategory;
  total: number;
}

export interface TripSettlementDto {
  tripId: string;
  paymentMethod: PaymentMethod | null;
  paidAt: string | null;
  startKm: number | null;
  endKm: number | null;
  fuelLiters: number | null;
  /** The trip's vehicles with their own odometer readings. */
  vehicles: TripVehicleDto[];
  /** Lowest odometer each vehicle may show on this trip (known before its day), by vehicle id. */
  vehicleMinKm: Record<string, number | null>;
  carrierId: string | null;
  carrier: TripPartnerDto | null;
  revenue: number;
  expenses: TripExpenseDto[];
  expensesTotal: number;
  byCategory: TripExpenseCategoryTotal[];
  drivers: TripDriverDto[];
  /** Entered RSD per-diem entitlement. */
  perDiemTotal: number;
  /** Entered foreign per-diem entitlement, kept in EUR. */
  foreignPerDiemTotal: number;
  perDiemPaidTotal: number;
  advanceTotal: number;
  netResult: number;
}

export interface TripSettlementComputeInput {
  price: number | null;
  expenses: Array<{ category: TripExpenseCategory; amount: number }>;
  drivers: Array<{
    perDiemAmount: number | null;
    perDiemCurrency: PerDiemCurrency;
    perDiemStatus: PerDiemStatus;
    perDiemPaidAmount: number | null;
    advanceAmount: number | null;
  }>;
}

export interface TripSettlementTotals {
  revenue: number;
  expensesTotal: number;
  byCategory: TripExpenseCategoryTotal[];
  perDiemTotal: number;
  foreignPerDiemTotal: number;
  /** Paid RSD amount only; this is the amount included in the trip result. */
  perDiemPaidTotal: number;
  advanceTotal: number;
  netResult: number;
}

const roundMoney = (value: number): number => Math.round(value * 100) / 100;

/**
 * Revenue minus actual trip costs and paid per-diems in RSD. A travel advance
 * is a receivable from the driver until it is justified, not a trip expense.
 */
export const computeTripSettlement = (input: TripSettlementComputeInput): TripSettlementTotals => {
  const revenue = roundMoney(input.price ?? 0);
  const expensesTotal = roundMoney(
    input.expenses.reduce((sum, expense) => sum + expense.amount, 0),
  );
  const byCategory = TRIP_EXPENSE_CATEGORIES.flatMap((category) => {
    const total = roundMoney(
      input.expenses
        .filter((expense) => expense.category === category)
        .reduce((sum, expense) => sum + expense.amount, 0),
    );

    return total > 0 ? [{ category, total }] : [];
  });
  const perDiemTotal = roundMoney(
    input.drivers.reduce(
      (sum, driver) => sum + (driver.perDiemCurrency === 'RSD' ? (driver.perDiemAmount ?? 0) : 0),
      0,
    ),
  );
  const foreignPerDiemTotal = roundMoney(
    input.drivers.reduce(
      (sum, driver) => sum + (driver.perDiemCurrency === 'EUR' ? (driver.perDiemAmount ?? 0) : 0),
      0,
    ),
  );
  const perDiemPaidTotal = roundMoney(
    input.drivers.reduce(
      (sum, driver) =>
        sum + (driver.perDiemStatus === 'PAID' ? (driver.perDiemPaidAmount ?? 0) : 0),
      0,
    ),
  );
  const advanceTotal = roundMoney(
    input.drivers.reduce((sum, driver) => sum + (driver.advanceAmount ?? 0), 0),
  );

  return {
    revenue,
    expensesTotal,
    byCategory,
    perDiemTotal,
    foreignPerDiemTotal,
    perDiemPaidTotal,
    advanceTotal,
    netResult: roundMoney(revenue - expensesTotal - perDiemPaidTotal),
  };
};
