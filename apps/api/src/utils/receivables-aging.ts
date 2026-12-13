import {
  daysPastDue,
  emptyReceivableAgingAmounts,
  RECEIVABLE_AGING_BUCKETS,
  receivableAgingBucket,
  type ReceivableAgingAmounts,
  type ReceivablesAgingDto,
  type ReceivablesAgingRowDto,
  type SettlementTargetDto,
} from '@rental-admin/shared';

const MONEY_EPSILON = 0.005;

const roundMoney = (value: number): number => Math.round(value * 100) / 100;

const roundAmounts = (amounts: ReceivableAgingAmounts): ReceivableAgingAmounts => {
  const rounded = emptyReceivableAgingAmounts();

  for (const bucket of RECEIVABLE_AGING_BUCKETS) {
    rounded[bucket] = roundMoney(amounts[bucket]);
  }

  return rounded;
};

const overdueAmount = (amounts: ReceivableAgingAmounts): number =>
  amounts.DAYS_1_30 + amounts.DAYS_31_60 + amounts.DAYS_61_90 + amounts.OVER_90;

/** Today's date in Serbia, where the due dates are counted. */
export const belgradeToday = (now: Date = new Date()): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Belgrade' }).format(now);

/**
 * Open customer invoices grouped by buyer and by how long they are past due. Only allocated
 * payments close an invoice, so a payment not yet allocated still shows the invoice as open.
 */
export const buildReceivablesAging = (
  targets: SettlementTargetDto[],
  asOf: string,
): ReceivablesAgingDto => {
  const rows = new Map<string, ReceivablesAgingRowDto>();
  const totals = emptyReceivableAgingAmounts();

  for (const target of targets) {
    if (target.remainingAmount <= MONEY_EPSILON) {
      continue;
    }

    const name = target.counterparty.trim() || 'Bez partnera';
    const key = target.counterpartyId
      ? `id:${target.counterpartyId}`
      : `name:${name.toLocaleLowerCase('sr-Latn')}`;
    const row = rows.get(key) ?? {
      counterpartyKey: key,
      counterpartyId: target.counterpartyId,
      counterparty: name,
      openItemCount: 0,
      amounts: emptyReceivableAgingAmounts(),
      total: 0,
      maxDaysOverdue: 0,
    };
    const bucket = receivableAgingBucket(target.dueDate, asOf);

    row.openItemCount += 1;
    row.amounts[bucket] += target.remainingAmount;
    row.total += target.remainingAmount;
    totals[bucket] += target.remainingAmount;

    if (target.dueDate) {
      row.maxDaysOverdue = Math.max(row.maxDaysOverdue, daysPastDue(target.dueDate, asOf));
    }

    rows.set(key, row);
  }

  const sortedRows = [...rows.values()]
    .map((row) => ({ ...row, amounts: roundAmounts(row.amounts), total: roundMoney(row.total) }))
    .sort(
      (left, right) =>
        overdueAmount(right.amounts) - overdueAmount(left.amounts) ||
        right.total - left.total ||
        left.counterparty.localeCompare(right.counterparty, 'sr'),
    );

  return {
    asOf,
    totals: roundAmounts(totals),
    total: roundMoney(sortedRows.reduce((sum, row) => sum + row.total, 0)),
    rows: sortedRows,
  };
};
