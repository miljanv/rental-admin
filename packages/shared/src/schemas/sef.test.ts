import { describe, expect, it } from 'vitest';

import { formatSefSeriesNumber, parseSefSeriesNumber } from '../types/sef';
import {
  sefPurchaseInvoiceExpenseSchema,
  sefSalesInvoiceListQuerySchema,
  sefSettingsWriteSchema,
} from './sef';

const KEY = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';

describe('sefSettingsWriteSchema', () => {
  it('accepts an environment with a GUID-style key and trims it', () => {
    expect(sefSettingsWriteSchema.parse({ environment: 'DEMO', apiKey: `  ${KEY} ` })).toEqual({
      environment: 'DEMO',
      apiKey: KEY,
      bankAccount: null,
      paymentDays: 15,
      invoiceSeries: null,
    });
  });

  it('treats a blank or missing key as "keep the saved one"', () => {
    expect(sefSettingsWriteSchema.parse({ environment: 'PRODUCTION', apiKey: '  ' }).apiKey).toBe(
      null,
    );
    expect(sefSettingsWriteSchema.parse({ environment: 'PRODUCTION' }).apiKey).toBe(null);
  });

  it('rejects a short key, odd characters and an unknown environment', () => {
    expect(sefSettingsWriteSchema.safeParse({ environment: 'DEMO', apiKey: 'abc' }).success).toBe(
      false,
    );
    expect(
      sefSettingsWriteSchema.safeParse({ environment: 'DEMO', apiKey: `${KEY}<script>` }).success,
    ).toBe(false);
    expect(sefSettingsWriteSchema.safeParse({ environment: 'TEST', apiKey: KEY }).success).toBe(
      false,
    );
  });
});

describe('SEF bank account and payment days', () => {
  it('normalizes a short account to the long form', () => {
    const parsed = sefSettingsWriteSchema.parse({
      environment: 'DEMO',
      bankAccount: ' 160-123456-78 ',
      paymentDays: '30',
    });

    expect(parsed.bankAccount).toBe('160-0000000123456-78');
    expect(parsed.paymentDays).toBe(30);
  });

  it('keeps the long form and rejects letters', () => {
    expect(
      sefSettingsWriteSchema.parse({ environment: 'DEMO', bankAccount: '160000000012345678' })
        .bankAccount,
    ).toBe('160-0000000123456-78');
    expect(
      sefSettingsWriteSchema.safeParse({ environment: 'DEMO', bankAccount: '160-ABC-78' }).success,
    ).toBe(false);
  });

  it('defaults the payment term to 15 days', () => {
    expect(sefSettingsWriteSchema.parse({ environment: 'DEMO' }).paymentDays).toBe(15);
  });
});

describe('SEF invoice series', () => {
  it('normalizes the series and leaves it empty by default', () => {
    expect(
      sefSettingsWriteSchema.parse({ environment: 'DEMO', invoiceSeries: ' rn002 ' }).invoiceSeries,
    ).toBe('RN002');
    expect(sefSettingsWriteSchema.parse({ environment: 'DEMO' }).invoiceSeries).toBe(null);
    expect(
      sefSettingsWriteSchema.parse({ environment: 'DEMO', invoiceSeries: '' }).invoiceSeries,
    ).toBe(null);
    expect(
      sefSettingsWriteSchema.safeParse({ environment: 'DEMO', invoiceSeries: '26-RN' }).success,
    ).toBe(false);
  });

  it('formats and reads back numbers like 26-RN002000424', () => {
    expect(formatSefSeriesNumber('RN002', 2026, 424)).toBe('26-RN002000424');
    expect(formatSefSeriesNumber('RN002', 2027, 1)).toBe('27-RN002000001');
    expect(parseSefSeriesNumber('RN002', ' 26-RN002000423 ')).toEqual({
      year: 2026,
      sequence: 423,
    });
    expect(parseSefSeriesNumber('RN002', '358-2026')).toBeNull();
    expect(parseSefSeriesNumber('RN002', '26-RN001000423')).toBeNull();
    expect(parseSefSeriesNumber('RN002', 'RC-2026-0004')).toBeNull();
    expect(parseSefSeriesNumber('RN002', null)).toBeNull();
  });
});

describe('sefSalesInvoiceListQuerySchema', () => {
  it('defaults to the first page of every invoice and drops a blank search', () => {
    expect(sefSalesInvoiceListQuerySchema.parse({ search: '  ' })).toEqual({
      page: 1,
      limit: 10,
      filter: 'ALL',
    });
  });

  it('reads query-string numbers and rejects an unknown group', () => {
    expect(sefSalesInvoiceListQuerySchema.parse({ page: '2', filter: 'ATTENTION' })).toMatchObject({
      page: 2,
      filter: 'ATTENTION',
    });
    expect(sefSalesInvoiceListQuerySchema.safeParse({ filter: 'LATE' }).success).toBe(false);
  });
});

describe('sefPurchaseInvoiceExpenseSchema', () => {
  const base = { description: 'Osiguranje voznog parka', paymentMethod: 'ACCOUNT' as const };

  it('books a vehicle bill for the whole fleet without a vehicle or km', () => {
    expect(
      sefPurchaseInvoiceExpenseSchema.parse({
        ...base,
        scope: 'VEHICLE',
        vehicleId: '',
        odometerKm: null,
        allVehicles: true,
      }),
    ).toMatchObject({ scope: 'VEHICLE', vehicleId: null, allVehicles: true });
  });

  it('still asks for a vehicle and km when the bill is not for all vehicles', () => {
    const result = sefPurchaseInvoiceExpenseSchema.safeParse({
      ...base,
      scope: 'VEHICLE',
      vehicleId: '',
      odometerKm: null,
    });

    expect(result.success).toBe(false);
  });

  it('allows all vehicles only on a vehicle bill', () => {
    const result = sefPurchaseInvoiceExpenseSchema.safeParse({
      ...base,
      scope: 'COMMON',
      vehicleId: '',
      odometerKm: null,
      allVehicles: true,
    });

    expect(result.success).toBe(false);
  });
});
