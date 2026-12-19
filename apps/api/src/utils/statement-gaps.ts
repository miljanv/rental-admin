import type { MissingBankStatementGap } from '@rental-admin/shared';

export interface StatementNumberRow {
  statementNumber: string;
  /** First booking date on the statement, `YYYY-MM-DD`. */
  firstDate: string;
  lastDate: string;
}

interface ParsedStatement extends StatementNumberRow {
  prefix: string;
  number: number;
  width: number;
}

/** "168" → 168, "IZV-05" → prefix "IZV-" and 5. Numbers the bank prints otherwise are skipped. */
const parseStatementNumber = (row: StatementNumberRow): ParsedStatement | null => {
  const match = /^(.*?)(\d+)$/.exec(row.statementNumber.trim());

  if (!match?.[2]) {
    return null;
  }

  return { ...row, prefix: match[1] ?? '', number: Number(match[2]), width: match[2].length };
};

const formatNumber = (prefix: string, number: number, width: number): string =>
  `${prefix}${String(number).padStart(width, '0')}`;

/**
 * Banks number statements in a row and start again each year, and only print one on a day the
 * account moved. A number missing between two imported ones is a statement nobody imported.
 */
export const findStatementGaps = (rows: StatementNumberRow[]): MissingBankStatementGap[] => {
  const sequences = new Map<string, ParsedStatement[]>();

  for (const row of rows) {
    const parsed = parseStatementNumber(row);

    if (!parsed) {
      continue;
    }

    const key = `${parsed.firstDate.slice(0, 4)}|${parsed.prefix}`;
    sequences.set(key, [...(sequences.get(key) ?? []), parsed]);
  }

  const gaps: MissingBankStatementGap[] = [];

  for (const sequence of sequences.values()) {
    sequence.sort((left, right) => left.number - right.number);

    for (let index = 1; index < sequence.length; index += 1) {
      const previous = sequence[index - 1];
      const next = sequence[index];

      if (!previous || !next || next.number - previous.number < 2) {
        continue;
      }

      gaps.push({
        firstMissing: formatNumber(previous.prefix, previous.number + 1, previous.width),
        lastMissing: formatNumber(previous.prefix, next.number - 1, previous.width),
        missingCount: next.number - previous.number - 1,
        previous: { statementNumber: previous.statementNumber, date: previous.lastDate },
        next: { statementNumber: next.statementNumber, date: next.firstDate },
      });
    }
  }

  return gaps.sort((left, right) => right.next.date.localeCompare(left.next.date));
};
