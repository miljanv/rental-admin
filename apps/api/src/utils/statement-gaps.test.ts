import { describe, expect, it } from 'vitest';

import { findStatementGaps } from './statement-gaps';

const row = (statementNumber: string, date: string) => ({
  statementNumber,
  firstDate: date,
  lastDate: date,
});

describe('findStatementGaps', () => {
  it('reports a statement missing between two imported ones', () => {
    expect(
      findStatementGaps([
        row('166', '2026-09-12'),
        row('168', '2026-09-15'),
        row('165', '2026-09-11'),
      ]),
    ).toEqual([
      {
        firstMissing: '167',
        lastMissing: '167',
        missingCount: 1,
        previous: { statementNumber: '166', date: '2026-09-12' },
        next: { statementNumber: '168', date: '2026-09-15' },
      },
    ]);
  });

  it('groups a run of missing numbers and keeps the bank prefix and padding', () => {
    const [gap] = findStatementGaps([row('IZV-02', '2026-10-06'), row('IZV-06', '2026-10-12')]);

    expect(gap).toMatchObject({ firstMissing: 'IZV-03', lastMissing: 'IZV-05', missingCount: 3 });
  });

  it('does not join numbering across years or report numbers before the first import', () => {
    expect(
      findStatementGaps([
        row('250', '2025-12-30'),
        row('6', '2026-01-12'),
        row('7', '2026-01-13'),
        row('bez broja', '2026-01-14'),
      ]),
    ).toEqual([]);
  });

  it('lists the newest gap first', () => {
    const gaps = findStatementGaps([
      row('10', '2026-02-01'),
      row('12', '2026-02-03'),
      row('13', '2026-03-01'),
      row('15', '2026-03-03'),
    ]);

    expect(gaps.map((gap) => gap.firstMissing)).toEqual(['14', '11']);
  });
});
