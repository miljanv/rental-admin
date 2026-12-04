import { describe, expect, it } from 'vitest';

import { daysUntil, deadlineLabel, deadlineTone, tripNeedsPermit } from './transport-permit';

describe('deadline helpers', () => {
  it('counts whole days', () => {
    expect(daysUntil('2026-04-15', '2026-04-01')).toBe(14);
    expect(daysUntil('2026-04-15', '2026-04-18')).toBe(-3);
  });

  it('labels the remaining time', () => {
    expect(deadlineLabel('2026-04-15', '2026-04-14')).toBe('Još 1 dan');
    expect(deadlineLabel('2026-04-15', '2026-04-15')).toBe('Ističe danas');
    expect(deadlineLabel('2026-04-15', '2026-04-18')).toBe('Kasni 3 dana');
  });

  it('warns two weeks ahead', () => {
    expect(deadlineTone('2026-04-15', '2026-03-01')).toBe('ok');
    expect(deadlineTone('2026-04-15', '2026-04-01')).toBe('soon');
    expect(deadlineTone('2026-04-15', '2026-04-16')).toBe('late');
  });
});

describe('tripNeedsPermit', () => {
  it('is true only for a foreign country', () => {
    expect(tripNeedsPermit('Austrija')).toBe(true);
    expect(tripNeedsPermit(' Srbija ')).toBe(false);
    expect(tripNeedsPermit('')).toBe(false);
    expect(tripNeedsPermit(null)).toBe(false);
  });
});
