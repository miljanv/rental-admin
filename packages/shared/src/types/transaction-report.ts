import type { VatReturnDto } from './vat-return';
import type {
  PaymentMethod,
  TransactionCategory,
  TransactionType,
  TransactionVehicleDto,
} from './transaction';

export interface FinanceReportQuery {
  from: string;
  to: string;
}

export interface FinanceMoneySplit {
  income: number;
  expense: number;
  profit: number;
  count: number;
}

export interface FinancePaymentMethodBreakdown extends FinanceMoneySplit {
  paymentMethod: PaymentMethod;
}

export interface FinanceCategoryBreakdown {
  category: TransactionCategory;
  expense: number;
  count: number;
}

export interface FinanceMonthlyPoint {
  year: number;
  month: number;
  income: number;
  expense: number;
  profit: number;
  byPaymentMethod: Array<{
    paymentMethod: PaymentMethod;
    income: number;
    expense: number;
  }>;
}

export interface FinanceVehicleProfit extends FinanceMoneySplit {
  vehicle: TransactionVehicleDto | null;
}

export interface FinancePartnerProfit extends FinanceMoneySplit {
  partner: string;
}

export interface FinanceSupplierExpense {
  supplier: string;
  expense: number;
  count: number;
}

export interface FinanceRouteProfit extends FinanceMoneySplit {
  route: string;
}

/** Issued invoices minus received bills (plus costs without a bill), by supply date. */
export interface FinanceBusinessResult {
  income: number;
  expense: number;
  result: number;
}

/** Money that actually came in and went out on imported bank statements. */
export interface FinanceCashFlow {
  inflow: number;
  outflow: number;
  net: number;
}

export interface FinanceReportDto {
  from: string;
  to: string;
  totals: FinanceMoneySplit;
  businessResult: FinanceBusinessResult;
  cashFlow: FinanceCashFlow;
  byPaymentMethod: FinancePaymentMethodBreakdown[];
  byCategory: FinanceCategoryBreakdown[];
  monthly: FinanceMonthlyPoint[];
  byVehicle: FinanceVehicleProfit[];
  byPartner: FinancePartnerProfit[];
  bySupplier: FinanceSupplierExpense[];
  byRoute: FinanceRouteProfit[];
}

export interface VatMonthlyPoint {
  year: number;
  month: number;
  inputVat: number;
  outputVat: number;
  balance: number;
  /** The return as filed for this month, when it has been entered. */
  vatReturn: VatReturnDto | null;
}

/** Documents that still have no supply date; the bookkeeper fills these in by hand. */
export interface MissingSupplyDatesDto {
  expenses: Array<{
    id: string;
    issuedAt: string;
    invoiceNumber: string | null;
    supplier: string;
    description: string;
    amountWithVat: number;
  }>;
  /** One row per invoice: a monthly series invoice is listed once, through its first day. */
  invoices: Array<{
    tripId: string;
    invoicedAt: string;
    referenceNumber: string | null;
    client: string;
    route: string;
    amount: number;
    isSeriesInvoice: boolean;
  }>;
}

/** Everything still open today, with no period and no row limit. */
export interface OpenItemsTotalsDto {
  receivables: { total: number; count: number };
  payables: { total: number; count: number };
}

export interface VatReportDto {
  from: string;
  to: string;
  /** Older rows without a stored supply date are temporarily grouped by issue date. */
  legacyInputCount: number;
  legacyOutputCount: number;
  totals: {
    inputVat: number;
    outputVat: number;
    balance: number;
  };
  monthly: VatMonthlyPoint[];
}

export interface FinanceReportRow {
  type: TransactionType;
  category: TransactionCategory;
  amount: number;
  occurredAt: string;
  paymentMethod: PaymentMethod;
  vehicle: TransactionVehicleDto | null;
  partner: string | null;
  supplier: string | null;
  route: string | null;
}

const toIsoDate = (value: Date): string => value.toISOString().slice(0, 10);

/** Inclusive UTC range covering the last 12 calendar months through today. */
export const defaultFinanceReportRange = (now = new Date()): { from: string; to: string } => {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const from = new Date(Date.UTC(year, month - 11, 1));
  const to = new Date(Date.UTC(year, month, now.getUTCDate()));

  return { from: toIsoDate(from), to: toIsoDate(to) };
};

const emptySplit = (): FinanceMoneySplit => ({
  income: 0,
  expense: 0,
  profit: 0,
  count: 0,
});

const addToSplit = (split: FinanceMoneySplit, type: TransactionType, amount: number): void => {
  if (type === 'INCOME') {
    split.income += amount;
  } else {
    split.expense += amount;
  }

  split.count += 1;
  split.profit = split.income - split.expense;
};

const monthKey = (occurredAt: string): string => occurredAt.slice(0, 7);

const listMonthsInclusive = (
  from: string,
  to: string,
): Array<{ year: number; month: number; key: string }> => {
  const start = new Date(`${from.slice(0, 7)}-01T00:00:00.000Z`);
  const end = new Date(`${to.slice(0, 7)}-01T00:00:00.000Z`);
  const months: Array<{ year: number; month: number; key: string }> = [];
  const cursor = new Date(start);

  while (cursor.getTime() <= end.getTime()) {
    const year = cursor.getUTCFullYear();
    const month = cursor.getUTCMonth() + 1;
    months.push({
      year,
      month,
      key: `${year}-${String(month).padStart(2, '0')}`,
    });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }

  return months;
};

const compareProfitDesc = (left: FinanceMoneySplit, right: FinanceMoneySplit): number =>
  right.profit - left.profit || right.income - left.income || right.expense - left.expense;

/**
 * Builds the finance dashboard payload from already-filtered rows.
 * Settled advances must be excluded by the caller so a monthly invoice is
 * not double-counted against the advances it settled.
 */
/** The ledger-row part of the report; the API adds the business result and cash flow. */
export type FinanceLedgerReport = Omit<FinanceReportDto, 'businessResult' | 'cashFlow'>;

export const buildFinanceReport = (
  rows: FinanceReportRow[],
  from: string,
  to: string,
): FinanceLedgerReport => {
  const totals = emptySplit();
  const byPayment = new Map<PaymentMethod, FinanceMoneySplit>([
    ['ACCOUNT', emptySplit()],
    ['CASH', emptySplit()],
  ]);
  const byCategory = new Map<TransactionCategory, { expense: number; count: number }>();
  const byMonth = new Map<string, FinanceMonthlyPoint>();
  const byVehicle = new Map<string, FinanceVehicleProfit>();
  const byPartner = new Map<string, FinancePartnerProfit>();
  const bySupplier = new Map<string, FinanceSupplierExpense>();
  const byRoute = new Map<string, FinanceRouteProfit>();

  for (const month of listMonthsInclusive(from, to)) {
    byMonth.set(month.key, {
      year: month.year,
      month: month.month,
      income: 0,
      expense: 0,
      profit: 0,
      byPaymentMethod: [
        { paymentMethod: 'ACCOUNT', income: 0, expense: 0 },
        { paymentMethod: 'CASH', income: 0, expense: 0 },
      ],
    });
  }

  for (const row of rows) {
    addToSplit(totals, row.type, row.amount);

    const paymentSplit = byPayment.get(row.paymentMethod) ?? emptySplit();
    addToSplit(paymentSplit, row.type, row.amount);
    byPayment.set(row.paymentMethod, paymentSplit);

    if (row.type === 'EXPENSE') {
      const category = byCategory.get(row.category) ?? { expense: 0, count: 0 };
      category.expense += row.amount;
      category.count += 1;
      byCategory.set(row.category, category);
    }

    const key = monthKey(row.occurredAt);
    const monthPoint = byMonth.get(key);

    if (monthPoint) {
      if (row.type === 'INCOME') {
        monthPoint.income += row.amount;
      } else {
        monthPoint.expense += row.amount;
      }

      monthPoint.profit = monthPoint.income - monthPoint.expense;
      const paymentSlice = monthPoint.byPaymentMethod.find(
        (slice) => slice.paymentMethod === row.paymentMethod,
      );

      if (paymentSlice) {
        if (row.type === 'INCOME') {
          paymentSlice.income += row.amount;
        } else {
          paymentSlice.expense += row.amount;
        }
      }
    }

    const vehicleKey = row.vehicle?.id ?? 'none';
    const vehicleRow = byVehicle.get(vehicleKey) ?? {
      vehicle: row.vehicle,
      ...emptySplit(),
    };
    addToSplit(vehicleRow, row.type, row.amount);
    byVehicle.set(vehicleKey, vehicleRow);

    if (row.type === 'INCOME') {
      const partnerName = row.partner?.trim() || 'Bez kupca';
      const partnerRow = byPartner.get(partnerName) ?? { partner: partnerName, ...emptySplit() };
      addToSplit(partnerRow, row.type, row.amount);
      byPartner.set(partnerName, partnerRow);
    } else {
      const supplierName = row.supplier?.trim() || 'Bez dobavljača';
      const supplierRow = bySupplier.get(supplierName) ?? {
        supplier: supplierName,
        expense: 0,
        count: 0,
      };
      supplierRow.expense += row.amount;
      supplierRow.count += 1;
      bySupplier.set(supplierName, supplierRow);
    }

    const routeName = row.route?.trim() || 'Bez relacije';
    const routeRow = byRoute.get(routeName) ?? { route: routeName, ...emptySplit() };
    addToSplit(routeRow, row.type, row.amount);
    byRoute.set(routeName, routeRow);
  }

  return {
    from,
    to,
    totals,
    byPaymentMethod: (['ACCOUNT', 'CASH'] as const).map((paymentMethod) => ({
      paymentMethod,
      ...(byPayment.get(paymentMethod) ?? emptySplit()),
    })),
    byCategory: [...byCategory.entries()]
      .map(([category, value]) => ({ category, ...value }))
      .sort((left, right) => right.expense - left.expense),
    monthly: [...byMonth.values()],
    byVehicle: [...byVehicle.values()].sort(compareProfitDesc),
    byPartner: [...byPartner.values()].sort(compareProfitDesc),
    bySupplier: [...bySupplier.values()].sort(
      (left, right) => right.expense - left.expense || right.count - left.count,
    ),
    byRoute: [...byRoute.values()].sort(compareProfitDesc),
  };
};

/** A run of bank statement numbers that never made it into the app, between two that did. */
export interface MissingBankStatementGap {
  /** The firm's account the statements are for, digits only; null when no row says it. */
  account: string | null;
  /** First and last missing number, as the bank prints them (equal when one statement is missing). */
  firstMissing: string;
  lastMissing: string;
  missingCount: number;
  previous: { statementNumber: string; date: string };
  next: { statementNumber: string; date: string };
}

export interface MissingBankStatementsDto {
  /** Newest gap first. */
  gaps: MissingBankStatementGap[];
}
