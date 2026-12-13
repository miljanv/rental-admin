import { describe, expect, it } from 'vitest';

import {
  addIsoDays,
  daysPastDue,
  invoiceDueDate,
  receivableAgingBucket,
} from './receivables-aging';

describe('invoiceDueDate', () => {
  it('prefers the due date saved with the invoice', () => {
    expect(invoiceDueDate('2026-11-01', '2026-11-30', 15)).toBe('2026-11-30');
  });

  it('adds the payment days to the invoice date, across a month end', () => {
    expect(invoiceDueDate('2026-11-20', null, 15)).toBe('2026-12-05');
    expect(addIsoDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('receivableAgingBucket', () => {
  const asOf = '2026-12-13';

  it('is not due on the due date itself', () => {
    expect(receivableAgingBucket('2026-12-13', asOf)).toBe('NOT_DUE');
    expect(receivableAgingBucket('2026-12-20', asOf)).toBe('NOT_DUE');
  });

  it('puts each day past due in its bucket', () => {
    expect(receivableAgingBucket('2026-12-12', asOf)).toBe('DAYS_1_30');
    expect(receivableAgingBucket(addIsoDays(asOf, -30), asOf)).toBe('DAYS_1_30');
    expect(receivableAgingBucket(addIsoDays(asOf, -31), asOf)).toBe('DAYS_31_60');
    expect(receivableAgingBucket(addIsoDays(asOf, -60), asOf)).toBe('DAYS_31_60');
    expect(receivableAgingBucket(addIsoDays(asOf, -61), asOf)).toBe('DAYS_61_90');
    expect(receivableAgingBucket(addIsoDays(asOf, -90), asOf)).toBe('DAYS_61_90');
    expect(receivableAgingBucket(addIsoDays(asOf, -91), asOf)).toBe('OVER_90');
  });

  it('keeps documents without a due date apart', () => {
    expect(receivableAgingBucket(null, asOf)).toBe('NO_DUE_DATE');
  });

  it('counts whole days past due', () => {
    expect(daysPastDue('2026-12-01', asOf)).toBe(12);
    expect(daysPastDue('2026-12-20', asOf)).toBe(0);
  });
});
