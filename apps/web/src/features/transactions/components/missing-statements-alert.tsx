'use client';

import { formatBankAccountNumber, type MissingBankStatementGap } from '@rental-admin/shared';

import { Button } from '@/components/ui/button';
import { useMissingBankStatements } from '@/features/transactions/hooks/use-missing-bank-statements';
import { formatDate } from '@/lib/format';

const VISIBLE_GAPS = 5;

const gapLabel = (gap: MissingBankStatementGap): string =>
  gap.missingCount === 1
    ? `Izvod ${gap.firstMissing}`
    : `Izvodi ${gap.firstMissing}–${gap.lastMissing} (${gap.missingCount})`;

/**
 * Statements are numbered in a row, so a skipped number is a statement nobody imported: its
 * payments stay off the invoices until it is.
 */
export function MissingStatementsAlert({
  onShowPeriod,
}: {
  onShowPeriod: (from: string, to: string) => void;
}) {
  const missing = useMissingBankStatements();
  const gaps = missing.data?.gaps ?? [];

  // A failed check must not block the statements below it; the list has its own error state.
  if (gaps.length === 0) {
    return null;
  }

  const hidden = gaps.length - VISIBLE_GAPS;
  const missingCount = gaps.reduce((sum, gap) => sum + gap.missingCount, 0);
  const headline =
    missingCount === 1
      ? 'Fali jedan izvod u nizu.'
      : `${missingCount % 10 >= 2 && missingCount % 10 <= 4 && (missingCount % 100 < 12 || missingCount % 100 > 14) ? 'Fale' : 'Fali'} ${missingCount} izvoda u nizu.`;

  return (
    <div
      role="status"
      className="mb-6 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100"
    >
      <p className="font-medium">
        {headline} Uplate sa njih nisu povezane sa računima dok se izvod ne uveze.
      </p>
      <ul className="mt-2 space-y-1.5">
        {gaps.slice(0, VISIBLE_GAPS).map((gap) => (
          <li
            key={`${gap.account}:${gap.previous.statementNumber}:${gap.next.statementNumber}`}
            className="flex flex-wrap items-center gap-x-3 gap-y-1"
          >
            <span>
              <span className="font-semibold">{gapLabel(gap)}</span>
              {gap.account ? ` · račun ${formatBankAccountNumber(gap.account)}` : ''} — između
              izvoda {gap.previous.statementNumber} ({formatDate(gap.previous.date)}) i{' '}
              {gap.next.statementNumber} ({formatDate(gap.next.date)})
            </span>
            <Button
              variant="outline"
              size="sm"
              className="h-7"
              onClick={() => onShowPeriod(gap.previous.date, gap.next.date)}
            >
              Prikaži period
            </Button>
          </li>
        ))}
      </ul>
      {hidden > 0 ? <p className="mt-2 text-xs">I još {hidden} ranije.</p> : null}
    </div>
  );
}
