import { describe, expect, it } from 'vitest';

import { localNowDateTime, openFaultsLabel, phoneHref, workshopHref } from './workshop';

describe('openFaultsLabel', () => {
  it('declines the noun the Serbian way', () => {
    expect(openFaultsLabel(0)).toBe('Nema');
    expect(openFaultsLabel(1)).toBe('1 otvoren kvar');
    expect(openFaultsLabel(3)).toBe('3 otvorena kvara');
    expect(openFaultsLabel(5)).toBe('5 otvorenih kvarova');
    expect(openFaultsLabel(11)).toBe('11 otvorenih kvarova');
    expect(openFaultsLabel(12)).toBe('12 otvorenih kvarova');
    expect(openFaultsLabel(21)).toBe('21 otvoren kvar');
    expect(openFaultsLabel(22)).toBe('22 otvorena kvara');
  });
});

describe('workshopHref', () => {
  it('keeps the token in the path and encodes ids', () => {
    expect(workshopHref.home('tok')).toBe('/v/tok');
    expect(workshopHref.home('tok', 'park')).toBe('/v/tok?tab=park');
    expect(workshopHref.fault('tok', 'a/b')).toBe('/v/tok/radionica/kvar/a%2Fb');
    expect(workshopHref.newWorkOrder('tok', 'veh')).toBe('/v/tok/radionica/vozilo/veh/novi-nalog');
  });
});

describe('helpers', () => {
  it('formats the local clock and phone links', () => {
    expect(localNowDateTime(new Date(2026, 11, 3, 7, 5))).toBe('2026-12-03T07:05');
    expect(phoneHref('+381 60 123-4567')).toBe('tel:+381601234567');
  });
});
