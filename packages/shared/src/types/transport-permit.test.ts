import { describe, expect, it } from 'vitest';

import { transportPermitDeadline, transportPermitState } from './transport-permit';

describe('transportPermitDeadline', () => {
  it('adds three calendar months', () => {
    expect(transportPermitDeadline('2026-01-15')).toBe('2026-04-15');
  });

  it('crosses the year', () => {
    expect(transportPermitDeadline('2026-11-10')).toBe('2027-02-10');
  });

  it('falls back to the last day of a shorter month', () => {
    expect(transportPermitDeadline('2026-11-30')).toBe('2027-02-28');
    expect(transportPermitDeadline('2027-11-30')).toBe('2028-02-29');
  });
});

describe('transportPermitState', () => {
  const base = { assignedAt: '2026-01-15', returnedAt: null, tripId: null };

  it('is available while held, unused and in time', () => {
    expect(transportPermitState(base, '2026-04-15')).toBe('AVAILABLE');
  });

  it('is used once a trip holds it', () => {
    expect(transportPermitState({ ...base, tripId: 't1' }, '2026-02-01')).toBe('USED');
  });

  it('is overdue after the deadline unless returned', () => {
    expect(transportPermitState({ ...base, tripId: 't1' }, '2026-04-16')).toBe('OVERDUE');
    expect(transportPermitState({ ...base, returnedAt: '2026-05-01' }, '2026-06-01')).toBe(
      'RETURNED',
    );
  });
});
