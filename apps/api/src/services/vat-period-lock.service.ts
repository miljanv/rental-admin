import { prisma, type TransactionClient } from '../config/prisma';
import { conflict } from '../utils/app-error';

/** What a document adds to one month of the VAT report; null when it adds nothing. */
export interface VatEffect {
  /** `YYYY-MM`. */
  month: string;
  vatAmount: number;
}

export interface VatChange {
  before: VatEffect | null;
  after: VatEffect | null;
}

const MONEY_EPSILON = 0.005;

const isoMonth = (value: Date | string): string =>
  (typeof value === 'string' ? value : value.toISOString()).slice(0, 7);

/**
 * An account invoice counts in the month of its supply date (invoice date when it has none), the
 * same rule as the VAT report. Cash trips are not in it.
 */
export const tripVatEffect = (trip: {
  paymentMethod: string | null;
  invoiceVatAmount: number | null;
  invoiceSupplyDate: Date | string | null;
  invoicedAt: Date | string | null;
}): VatEffect | null => {
  const vatDate = trip.invoiceSupplyDate ?? trip.invoicedAt;

  if (trip.paymentMethod !== 'ACCOUNT' || trip.invoiceVatAmount === null || !vatDate) {
    return null;
  }

  return { month: isoMonth(vatDate), vatAmount: trip.invoiceVatAmount };
};

/** A supplier bill paid through the account counts in the month of its supply date. */
export const expenseVatEffect = (expense: {
  paymentMethod: string;
  vatAmount: number;
  supplyDate: Date | string | null;
  issuedAt: Date | string;
}): VatEffect | null =>
  expense.paymentMethod === 'ACCOUNT'
    ? { month: isoMonth(expense.supplyDate ?? expense.issuedAt), vatAmount: expense.vatAmount }
    : null;

const sameEffect = (left: VatEffect | null, right: VatEffect | null): boolean =>
  left?.month === right?.month &&
  Math.abs((left?.vatAmount ?? 0) - (right?.vatAmount ?? 0)) < MONEY_EPSILON;

/** Months whose VAT the changes would alter. Unchanged documents touch none. */
export const affectedVatMonths = (changes: VatChange[]): string[] => {
  const months = new Set<string>();

  for (const change of changes) {
    if (sameEffect(change.before, change.after)) {
      continue;
    }

    if (change.before) months.add(change.before.month);
    if (change.after) months.add(change.after.month);
  }

  return [...months].sort();
};

const formatMonth = (month: string): string => `${month.slice(5, 7)}/${month.slice(0, 4)}`;

const formatDay = (value: Date): string => {
  const iso = value.toISOString().slice(0, 10);

  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}.`;
};

/**
 * Refuses a change to the VAT of a month whose VAT return was filed (has a filing date), so the
 * books keep matching what was reported. Clearing the filing date on the return reopens the month.
 */
export const assertVatPeriodsOpen = async (
  changes: VatChange[],
  db: Pick<TransactionClient, 'vatReturn'> = prisma,
): Promise<void> => {
  const months = affectedVatMonths(changes);

  if (months.length === 0) {
    return;
  }

  const filed = await db.vatReturn.findFirst({
    where: {
      filedAt: { not: null },
      OR: months.map((month) => ({
        year: Number(month.slice(0, 4)),
        month: Number(month.slice(5, 7)),
      })),
    },
    orderBy: [{ year: 'asc' }, { month: 'asc' }],
    select: { year: true, month: true, filedAt: true },
  });

  if (!filed?.filedAt) {
    return;
  }

  const month = `${filed.year}-${String(filed.month).padStart(2, '0')}`;

  throw conflict(
    `PDV prijava za ${formatMonth(month)} je podneta ${formatDay(filed.filedAt)} Ova izmena bi promenila PDV tog meseca. ` +
      'Ako je izmena zaista potrebna, prvo u PDV prijavi obrišite datum podnošenja.',
  );
};
