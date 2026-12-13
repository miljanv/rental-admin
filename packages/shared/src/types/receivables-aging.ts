export const RECEIVABLE_AGING_BUCKETS = [
  'NOT_DUE',
  'DAYS_1_30',
  'DAYS_31_60',
  'DAYS_61_90',
  'OVER_90',
  'NO_DUE_DATE',
] as const;

export type ReceivableAgingBucket = (typeof RECEIVABLE_AGING_BUCKETS)[number];

export const RECEIVABLE_AGING_BUCKET_LABELS: Record<ReceivableAgingBucket, string> = {
  NOT_DUE: 'Nije dospelo',
  DAYS_1_30: '1–30 dana',
  DAYS_31_60: '31–60 dana',
  DAYS_61_90: '61–90 dana',
  OVER_90: 'Preko 90 dana',
  NO_DUE_DATE: 'Bez roka',
};

export type ReceivableAgingAmounts = Record<ReceivableAgingBucket, number>;

export interface ReceivablesAgingRowDto {
  counterpartyKey: string;
  counterpartyId: string | null;
  counterparty: string;
  openItemCount: number;
  /** Open amount in dinars, split by how long it is past its due date. */
  amounts: ReceivableAgingAmounts;
  total: number;
  /** Days past due of the oldest overdue invoice; 0 when nothing is overdue. */
  maxDaysOverdue: number;
}

export interface ReceivablesAgingDto {
  /** The day the ages are counted to (today). */
  asOf: string;
  totals: ReceivableAgingAmounts;
  total: number;
  rows: ReceivablesAgingRowDto[];
}

const DAY_MS = 86_400_000;

const isoDay = (value: string): number => Date.parse(`${value.slice(0, 10)}T00:00:00.000Z`);

/** `YYYY-MM-DD` plus whole days. */
export const addIsoDays = (date: string, days: number): string =>
  new Date(isoDay(date) + days * DAY_MS).toISOString().slice(0, 10);

/**
 * Due date of an outgoing invoice: the one saved with it, otherwise the invoice date plus the
 * firm's payment days (invoices issued before the due date was kept).
 */
export const invoiceDueDate = (
  invoicedAt: string,
  savedDueDate: string | null,
  paymentDays: number,
): string => savedDueDate ?? addIsoDays(invoicedAt, paymentDays);

/** Whole days after the due date; 0 on or before it. */
export const daysPastDue = (dueDate: string, asOf: string): number =>
  Math.max(0, Math.round((isoDay(asOf) - isoDay(dueDate)) / DAY_MS));

export const receivableAgingBucket = (
  dueDate: string | null,
  asOf: string,
): ReceivableAgingBucket => {
  if (!dueDate) {
    return 'NO_DUE_DATE';
  }

  const days = daysPastDue(dueDate, asOf);

  if (days === 0) return 'NOT_DUE';
  if (days <= 30) return 'DAYS_1_30';
  if (days <= 60) return 'DAYS_31_60';
  if (days <= 90) return 'DAYS_61_90';

  return 'OVER_90';
};

export const emptyReceivableAgingAmounts = (): ReceivableAgingAmounts => ({
  NOT_DUE: 0,
  DAYS_1_30: 0,
  DAYS_31_60: 0,
  DAYS_61_90: 0,
  OVER_90: 0,
  NO_DUE_DATE: 0,
});
