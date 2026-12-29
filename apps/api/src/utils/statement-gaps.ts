import type { MissingBankStatementGap } from '@rental-admin/shared';

export interface StatementNumberRow {
  /** The firm's account the statement is for; null for rows typed in by hand. */
  account: string | null;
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

const sequenceKey = (row: ParsedStatement): string => `${row.firstDate.slice(0, 4)}|${row.prefix}`;

/**
 * A row typed in by hand does not say which account it is for. It joins the account with the
 * closest number in the same year, so it still fills a gap there.
 */
const withAccounts = (rows: ParsedStatement[]): ParsedStatement[] => {
  const known = rows.filter((row) => row.account !== null);

  return rows.map((row) => {
    if (row.account !== null) return row;

    const closest = known
      .filter((candidate) => sequenceKey(candidate) === sequenceKey(row))
      .sort(
        (left, right) => Math.abs(left.number - row.number) - Math.abs(right.number - row.number),
      )[0];

    return { ...row, account: closest?.account ?? null };
  });
};

const formatNumber = (prefix: string, number: number, width: number): string =>
  `${prefix}${String(number).padStart(width, '0')}`;

/**
 * Banks number statements in a row and start again each year, and only print one on a day the
 * account moved. Every account has its own numbering. A number missing between two imported ones is a statement nobody imported.
 */
export const findStatementGaps = (rows: StatementNumberRow[]): MissingBankStatementGap[] => {
  const sequences = new Map<string, ParsedStatement[]>();

  for (const parsed of withAccounts(rows.flatMap((row) => parseStatementNumber(row) ?? []))) {
    const key = `${parsed.account ?? ''}|${sequenceKey(parsed)}`;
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
        account: next.account,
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
