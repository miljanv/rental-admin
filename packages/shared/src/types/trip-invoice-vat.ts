/** Passenger transport VAT. 10% applies only to the domestic fare. The foreign fare is never taxed. */
export const TRANSPORT_VAT_RATE = 10;

export interface SplitTransportFareInput {
  /** Domestic fare as typed: net, or already gross when `domesticIncludesVat` is set. */
  domesticAmount: number;
  domesticIncludesVat: boolean;
  /** Foreign fare. Always net. VAT is never added. */
  foreignAmount: number;
  /**
   * Extra costs passed on to the customer (tolls). Part of the amount due and of revenue, but
   * outside VAT: no VAT is added and it is not in the VAT base.
   */
  extraAmount?: number;
}

export interface TransportVatResult {
  netAmount: number;
  domesticNet: number;
  foreignNet: number;
  /** Domestic amount the customer pays, including 10% VAT. */
  domesticGross: number;
  vatBase: number;
  vatRate: number;
  vatAmount: number;
  /** Extra costs (tolls), outside VAT. */
  extraAmount: number;
  /** Domestic gross plus the untaxed foreign fare plus extra costs. */
  grossAmount: number;
}

const roundMoney = (value: number): number => Math.round(value * 100) / 100;

/**
 * Domestic fare can be typed with or without 10% VAT. The foreign fare is added as-is.
 * The amount due is those two figures added together.
 */
export const computeSplitTransportFare = (input: SplitTransportFareInput): TransportVatResult => {
  const rate = TRANSPORT_VAT_RATE / 100;
  const foreignNet = roundMoney(Math.max(0, input.foreignAmount));
  const extraAmount = roundMoney(Math.max(0, input.extraAmount ?? 0));
  const typedDomestic = roundMoney(Math.max(0, input.domesticAmount));

  const domesticNet = input.domesticIncludesVat
    ? roundMoney(typedDomestic / (1 + rate))
    : typedDomestic;
  const vatAmount = input.domesticIncludesVat
    ? roundMoney(typedDomestic - domesticNet)
    : roundMoney(domesticNet * rate);
  const domesticGross = input.domesticIncludesVat
    ? typedDomestic
    : roundMoney(domesticNet + vatAmount);

  return {
    netAmount: roundMoney(domesticNet + foreignNet + extraAmount),
    domesticNet,
    foreignNet,
    domesticGross,
    vatBase: domesticNet,
    vatRate: TRANSPORT_VAT_RATE,
    vatAmount,
    extraAmount,
    grossAmount: roundMoney(domesticGross + foreignNet + extraAmount),
  };
};

export interface CurrencyTransportFare {
  /** Dinar figures used everywhere in finance and VAT reporting. */
  dinars: TransportVatResult;
  /** Amount due in the invoice currency (equal to `dinars.grossAmount` for RSD). */
  currencyGrossAmount: number;
}

/**
 * Fare for an invoice in any currency. A foreign-currency fare is converted line by line at the
 * invoice rate first and VAT is then computed in dinars, the way Serbian invoices state it
 * (e.g. 430 EUR x 117.4007 = 50,482.30 RSD base, VAT 5,048.23 RSD).
 */
export const computeCurrencyTransportFare = (
  input: SplitTransportFareInput & { exchangeRate: number | null },
): CurrencyTransportFare => {
  const inCurrency = computeSplitTransportFare(input);
  const rate = input.exchangeRate;

  if (rate == null) {
    return { dinars: inCurrency, currencyGrossAmount: inCurrency.grossAmount };
  }

  return {
    dinars: computeSplitTransportFare({
      domesticAmount: roundMoney(Math.max(0, input.domesticAmount) * rate),
      domesticIncludesVat: input.domesticIncludesVat,
      foreignAmount: roundMoney(Math.max(0, input.foreignAmount) * rate),
      extraAmount: roundMoney(Math.max(0, input.extraAmount ?? 0) * rate),
    }),
    currencyGrossAmount: inCurrency.grossAmount,
  };
};

export interface SeriesMonthFare {
  /** The whole month: what the invoice states. */
  total: TransportVatResult;
  /** One entry per billed day, in whole paras, adding up to `total`. */
  days: TransportVatResult[];
}

/** A daily price of a monthly series invoice keeps four decimals. */
const roundDailyPrice = (value: number): number => Math.round(value * 10_000) / 10_000;

const toParas = (value: number): number => Math.round(value * 100);

/** Splits whole paras over the days so they add up exactly; the odd paras are spread evenly. */
const splitParas = (total: number, parts: number): number[] =>
  Array.from(
    { length: parts },
    (_, index) => Math.floor((total * (index + 1)) / parts) - Math.floor((total * index) / parts),
  );

/**
 * Monthly worker-transport invoice: a daily domestic price with up to four decimals, times the
 * billed days. The month is rounded once (601,600 / 31 = 19,406.4516 a day gives 601,600.00 back)
 * and VAT is computed on the month's base, the way SEF does. Each day then gets its share in whole
 * paras, so the per-day figures the rest of finance reads add up to the invoice. The foreign fare
 * and extra costs stay at two decimals a day.
 */
export const computeSeriesMonthFare = (
  input: SplitTransportFareInput,
  dayCount: number,
): SeriesMonthFare => {
  const count = Number.isInteger(dayCount) && dayCount > 0 ? dayCount : 0;
  const typed = toParas(roundDailyPrice(Math.max(0, input.domesticAmount)) * count);
  const foreign = toParas(Math.max(0, input.foreignAmount));
  const extra = toParas(Math.max(0, input.extraAmount ?? 0));
  const net = input.domesticIncludesVat
    ? Math.round((typed * 100) / (100 + TRANSPORT_VAT_RATE))
    : typed;
  const vat = input.domesticIncludesVat
    ? typed - net
    : Math.round((net * TRANSPORT_VAT_RATE) / 100);

  const fare = (netParas: number, vatParas: number, days: number): TransportVatResult => ({
    netAmount: (netParas + (foreign + extra) * days) / 100,
    domesticNet: netParas / 100,
    foreignNet: (foreign * days) / 100,
    domesticGross: (netParas + vatParas) / 100,
    vatBase: netParas / 100,
    vatRate: TRANSPORT_VAT_RATE,
    vatAmount: vatParas / 100,
    extraAmount: (extra * days) / 100,
    grossAmount: (netParas + vatParas + (foreign + extra) * days) / 100,
  });

  const vatShares = splitParas(vat, count);

  return {
    total: fare(net, vat, count),
    days: splitParas(net, count).map((share, index) => fare(share, vatShares[index] ?? 0, 1)),
  };
};

/** First and last calendar day of the month that contains `isoDate` (`YYYY-MM-DD`). */
export const invoiceMonthBounds = (
  isoDate: string,
): { from: string; to: string; year: number; month: number } => {
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const monthText = String(month).padStart(2, '0');

  return {
    from: `${year}-${monthText}-01`,
    to: `${year}-${monthText}-${String(lastDay).padStart(2, '0')}`,
    year,
    month,
  };
};

export const seriesInvoiceGroupId = (seriesId: string, isoDate: string): string =>
  `series:${seriesId}:${isoDate.slice(0, 7)}`;
