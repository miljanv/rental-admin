import type { SettlementTargetDto } from '@rental-admin/shared';
import { describe, expect, it } from 'vitest';

import { belgradeToday, buildReceivablesAging } from './receivables-aging';

const target = (overrides: Partial<SettlementTargetDto>): SettlementTargetDto => ({
  targetType: 'TRIP_INVOICE',
  targetId: 'trip-1',
  counterpartyId: 'partner-a',
  recommended: false,
  label: 'Faktura 1',
  counterparty: 'Alfa d.o.o.',
  issuedAt: '2026-10-01',
  dueDate: '2026-10-16',
  totalAmount: 1_000,
  allocatedAmount: 0,
  remainingAmount: 1_000,
  currency: 'RSD',
  exchangeRate: null,
  currencyTotalAmount: null,
  currencyRemainingAmount: null,
  ...overrides,
});

describe('buildReceivablesAging', () => {
  it('splits each buyer by days past due and ranks the most overdue first', () => {
    const result = buildReceivablesAging(
      [
        target({ targetId: 'a-old', dueDate: '2026-08-01', remainingAmount: 500 }),
        target({ targetId: 'a-new', dueDate: '2026-12-20', remainingAmount: 300 }),
        target({
          targetId: 'b-1',
          counterpartyId: 'partner-b',
          counterparty: 'Beta',
          dueDate: '2026-12-01',
          remainingAmount: 2_000,
        }),
        target({
          targetType: 'OPENING_BALANCE',
          targetId: 'opening',
          counterpartyId: 'partner-b',
          counterparty: 'Beta',
          dueDate: null,
          remainingAmount: 100,
        }),
      ],
      '2026-12-13',
    );

    expect(result.rows.map((row) => row.counterparty)).toEqual(['Beta', 'Alfa d.o.o.']);
    expect(result.rows[0]).toMatchObject({
      openItemCount: 2,
      total: 2_100,
      maxDaysOverdue: 12,
      amounts: { DAYS_1_30: 2_000, NO_DUE_DATE: 100 },
    });
    expect(result.rows[1]).toMatchObject({
      total: 800,
      maxDaysOverdue: 134,
      amounts: { NOT_DUE: 300, OVER_90: 500 },
    });
    expect(result.totals).toEqual({
      NOT_DUE: 300,
      DAYS_1_30: 2_000,
      DAYS_31_60: 0,
      DAYS_61_90: 0,
      OVER_90: 500,
      NO_DUE_DATE: 100,
    });
    expect(result.total).toBe(2_900);
  });

  it('leaves out invoices that are already paid', () => {
    const result = buildReceivablesAging([target({ remainingAmount: 0 })], '2026-12-13');

    expect(result.rows).toEqual([]);
    expect(result.total).toBe(0);
  });

  it('groups buyers without a partner record by name', () => {
    const result = buildReceivablesAging(
      [
        target({ counterpartyId: null, counterparty: 'Gama' }),
        target({ targetId: 'trip-2', counterpartyId: null, counterparty: ' gama ' }),
      ],
      '2026-12-13',
    );

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.openItemCount).toBe(2);
  });
});

describe('belgradeToday', () => {
  it('uses the Serbian calendar day', () => {
    expect(belgradeToday(new Date('2026-12-12T23:30:00.000Z'))).toBe('2026-12-13');
  });
});
