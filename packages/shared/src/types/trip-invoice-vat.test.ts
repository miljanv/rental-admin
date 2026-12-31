import { describe, expect, it } from 'vitest';

import {
  computeCurrencyTransportFare,
  computeSeriesMonthFare,
  computeSplitTransportFare,
  invoiceMonthBounds,
  seriesInvoiceGroupId,
} from './trip-invoice-vat';

describe('computeSplitTransportFare', () => {
  it('adds 10% only to a net domestic fare and leaves the foreign fare untaxed', () => {
    expect(
      computeSplitTransportFare({
        domesticAmount: 511_280,
        domesticIncludesVat: false,
        foreignAmount: 237_160,
      }),
    ).toEqual({
      netAmount: 748_440,
      domesticNet: 511_280,
      foreignNet: 237_160,
      domesticGross: 562_408,
      vatBase: 511_280,
      vatRate: 10,
      vatAmount: 51_128,
      extraAmount: 0,
      grossAmount: 799_568,
    });
  });

  it('backs VAT out of a domestic fare that was typed with VAT, then adds the foreign fare', () => {
    expect(
      computeSplitTransportFare({
        domesticAmount: 562_408,
        domesticIncludesVat: true,
        foreignAmount: 237_160,
      }),
    ).toMatchObject({
      domesticNet: 511_280,
      vatAmount: 51_128,
      domesticGross: 562_408,
      grossAmount: 799_568,
    });
  });

  it('taxes a Serbia-only fare and treats a missing foreign amount as zero', () => {
    expect(
      computeSplitTransportFare({
        domesticAmount: 20_000,
        domesticIncludesVat: false,
        foreignAmount: 0,
      }),
    ).toMatchObject({
      domesticNet: 20_000,
      foreignNet: 0,
      vatAmount: 2_000,
      extraAmount: 0,
      grossAmount: 22_000,
    });
  });

  it('leaves an abroad-only fare without VAT', () => {
    expect(
      computeSplitTransportFare({
        domesticAmount: 0,
        domesticIncludesVat: false,
        foreignAmount: 237_160,
      }),
    ).toMatchObject({
      vatAmount: 0,
      extraAmount: 0,
      grossAmount: 237_160,
    });
  });
});

describe('computeSeriesMonthFare', () => {
  const sum = (values: number[]): number =>
    Math.round(values.reduce((total, value) => total + value, 0) * 100) / 100;

  it('multiplies a round daily fare by the days of the month', () => {
    const month = computeSeriesMonthFare(
      { domesticAmount: 20_000, domesticIncludesVat: false, foreignAmount: 0 },
      30,
    );

    expect(month.total).toMatchObject({
      netAmount: 600_000,
      vatAmount: 60_000,
      grossAmount: 660_000,
    });
    expect(month.days).toHaveLength(30);
    expect(month.days[0]).toMatchObject({
      netAmount: 20_000,
      vatAmount: 2_000,
      grossAmount: 22_000,
    });
  });

  it('gets the agreed month total back from a daily price with four decimals', () => {
    // 30 days x 19,200 + 2 shifts x 12,800 = 601,600, typed as 601,600 / 31 a day.
    const month = computeSeriesMonthFare(
      { domesticAmount: 19_406.4516, domesticIncludesVat: false, foreignAmount: 0 },
      31,
    );

    expect(month.total).toMatchObject({
      netAmount: 601_600,
      vatAmount: 60_160,
      grossAmount: 661_760,
    });
    expect(sum(month.days.map((day) => day.netAmount))).toBe(601_600);
    expect(sum(month.days.map((day) => day.vatAmount))).toBe(60_160);
    expect(sum(month.days.map((day) => day.grossAmount))).toBe(661_760);
    expect(new Set(month.days.map((day) => day.netAmount))).toEqual(
      new Set([19_406.45, 19_406.46]),
    );
  });

  it('charges VAT on the month base, not day by day', () => {
    const month = computeSeriesMonthFare(
      { domesticAmount: 19_406.45, domesticIncludesVat: false, foreignAmount: 0 },
      31,
    );

    expect(month.total).toMatchObject({
      netAmount: 601_599.95,
      vatAmount: 60_160,
      grossAmount: 661_759.95,
    });
    expect(sum(month.days.map((day) => day.vatAmount))).toBe(60_160);
  });

  it('backs VAT out of a month typed with VAT and keeps the foreign fare untaxed', () => {
    const month = computeSeriesMonthFare(
      { domesticAmount: 11_000, domesticIncludesVat: true, foreignAmount: 500 },
      3,
    );

    expect(month.total).toMatchObject({
      domesticNet: 30_000,
      vatAmount: 3_000,
      foreignNet: 1_500,
      netAmount: 31_500,
      grossAmount: 34_500,
    });
    expect(month.days[2]).toMatchObject({
      domesticNet: 10_000,
      foreignNet: 500,
      grossAmount: 11_500,
    });
  });

  it('has no days to bill without a day count', () => {
    const month = computeSeriesMonthFare(
      { domesticAmount: 20_000, domesticIncludesVat: false, foreignAmount: 0 },
      0,
    );

    expect(month.days).toEqual([]);
    expect(month.total.grossAmount).toBe(0);
  });
});

describe('invoiceMonthBounds', () => {
  it('covers September 2026', () => {
    expect(invoiceMonthBounds('2026-09-14')).toEqual({
      from: '2026-09-01',
      to: '2026-09-30',
      year: 2026,
      month: 9,
    });
    expect(seriesInvoiceGroupId('series_1', '2026-09-14')).toBe('series:series_1:2026-09');
  });
});

describe('computeCurrencyTransportFare', () => {
  it('matches a BizniSoft EUR invoice: converts each line, then computes VAT in dinars', () => {
    const fare = computeCurrencyTransportFare({
      domesticAmount: 430,
      domesticIncludesVat: false,
      foreignAmount: 1_670,
      exchangeRate: 117.4007,
    });

    expect(fare.currencyGrossAmount).toBe(2_143);
    expect(fare.dinars.domesticNet).toBe(50_482.3);
    expect(fare.dinars.foreignNet).toBe(196_059.17);
    expect(fare.dinars.vatAmount).toBe(5_048.23);
    expect(fare.dinars.grossAmount).toBe(251_589.7);
  });

  it('keeps dinar invoices unchanged when there is no rate', () => {
    const fare = computeCurrencyTransportFare({
      domesticAmount: 1_000,
      domesticIncludesVat: false,
      foreignAmount: 500,
      exchangeRate: null,
    });

    expect(fare.currencyGrossAmount).toBe(1_600);
    expect(fare.dinars.grossAmount).toBe(1_600);
  });
});

describe('extra costs (tolls)', () => {
  it('adds tolls to the amount due without VAT', () => {
    const fare = computeSplitTransportFare({
      domesticAmount: 142_100,
      domesticIncludesVat: false,
      foreignAmount: 116_800,
      extraAmount: 14_380,
    });

    expect(fare.vatBase).toBe(142_100);
    expect(fare.vatAmount).toBe(14_210);
    expect(fare.extraAmount).toBe(14_380);
    expect(fare.grossAmount).toBe(287_490);
  });

  it('converts EUR tolls at the invoice rate, still outside VAT', () => {
    const fare = computeCurrencyTransportFare({
      domesticAmount: 430,
      domesticIncludesVat: false,
      foreignAmount: 1_670,
      extraAmount: 50,
      exchangeRate: 117.4007,
    });

    expect(fare.currencyGrossAmount).toBe(2_193);
    expect(fare.dinars.vatAmount).toBe(5_048.23);
    expect(fare.dinars.extraAmount).toBe(5_870.04);
    expect(fare.dinars.grossAmount).toBe(257_459.74);
  });
});
