import { describe, expect, it } from 'vitest';

import { tripExpenseWriteSchema, tripSettlementWriteSchema } from './trip-expense';

describe('tripExpenseWriteSchema', () => {
  it('accepts a cash fuel expense and normalizes an empty note', () => {
    const result = tripExpenseWriteSchema.safeParse({
      category: 'FUEL',
      amount: 12_500,
      paymentMethod: 'CASH',
      note: '',
    });

    expect(result.success).toBe(true);
    expect(result.data?.note).toBeNull();
    expect(result.data?.fileId).toBeNull();
    expect(result.data?.driverId).toBeNull();
  });

  it('allows an assigned driver only for a cash expense', () => {
    expect(
      tripExpenseWriteSchema.safeParse({
        category: 'TOLL',
        amount: 1_000,
        paymentMethod: 'CASH',
        driverId: 'drv_1',
      }).success,
    ).toBe(true);
    expect(
      tripExpenseWriteSchema.safeParse({
        category: 'TOLL',
        amount: 1_000,
        paymentMethod: 'INVOICE',
        driverId: 'drv_1',
      }).success,
    ).toBe(false);
  });

  it('rejects a zero amount', () => {
    expect(
      tripExpenseWriteSchema.safeParse({
        category: 'TOLL',
        amount: 0,
        paymentMethod: 'INVOICE',
      }).success,
    ).toBe(false);
  });

  it('rejects a finance-module payment method that is not one of the three trip methods', () => {
    expect(
      tripExpenseWriteSchema.safeParse({
        category: 'PARKING',
        amount: 800,
        paymentMethod: 'ACCOUNT',
      }).success,
    ).toBe(false);
  });
});

describe('tripSettlementWriteSchema', () => {
  it('normalizes empty paidAt and carrierId to null', () => {
    const result = tripSettlementWriteSchema.safeParse({ paidAt: '', carrierId: '' });

    expect(result.success).toBe(true);
    expect(result.data?.paidAt).toBeNull();
    expect(result.data?.carrierId).toBeNull();
  });

  it('rejects an ending odometer below the start', () => {
    const result = tripSettlementWriteSchema.safeParse({
      startKm: 500,
      endKm: 400,
    });

    expect(result.success).toBe(false);
  });

  it('derives nothing and keeps empty odometer fields null', () => {
    const result = tripSettlementWriteSchema.safeParse({ startKm: '', endKm: '', fuelLiters: '' });

    expect(result.success).toBe(true);
    expect(result.data?.startKm).toBeNull();
    expect(result.data?.endKm).toBeNull();
    expect(result.data?.fuelLiters).toBeNull();
  });

  it('accepts per-driver allowances', () => {
    const result = tripSettlementWriteSchema.safeParse({
      drivers: [{ driverId: 'drv_1', perDiemAmount: 8_000, advanceAmount: '' }],
    });

    expect(result.success).toBe(true);
    expect(result.data?.drivers?.[0]?.advanceAmount).toBeNull();
    expect(result.data?.drivers?.[0]?.perDiemStatus).toBe('DRAFT');
    expect(result.data?.drivers?.[0]?.advanceStatus).toBe('DRAFT');
  });

  it('requires an actual RSD payment before a per-diem can be marked paid', () => {
    expect(
      tripSettlementWriteSchema.safeParse({
        drivers: [
          {
            driverId: 'drv_1',
            perDiemAmount: 90,
            perDiemCurrency: 'EUR',
            perDiemStatus: 'PAID',
            perDiemPaidAmount: '',
          },
        ],
      }).success,
    ).toBe(false);
  });
});

describe('tripSettlementWriteSchema vehicleKm', () => {
  it('accepts readings per vehicle, including an unfinished one', () => {
    const result = tripSettlementWriteSchema.safeParse({
      vehicleKm: [
        { vehicleId: 'veh_1', startKm: 100, endKm: 260 },
        { vehicleId: 'veh_2', startKm: 5_000, endKm: '' },
      ],
    });

    expect(result.success).toBe(true);
    expect(result.data?.vehicleKm?.[1]).toEqual({
      vehicleId: 'veh_2',
      garageStartKm: null,
      startKm: 5_000,
      endKm: null,
      garageEndKm: null,
    });
  });

  it('keeps the four readings in order: garage, departure, drop-off, garage', () => {
    const ok = tripSettlementWriteSchema.safeParse({
      vehicleKm: [
        { vehicleId: 'veh_1', garageStartKm: 90, startKm: 100, endKm: 260, garageEndKm: 275 },
      ],
    });
    expect(ok.success).toBe(true);

    const back = tripSettlementWriteSchema.safeParse({
      vehicleKm: [{ vehicleId: 'veh_1', garageStartKm: 120, startKm: 100, garageEndKm: 90 }],
    });
    expect(back.success).toBe(false);
    expect(back.error?.issues.map((issue) => issue.path.at(-1))).toEqual([
      'startKm',
      'garageEndKm',
    ]);
  });

  it('rejects an end reading below the start on that vehicle', () => {
    const result = tripSettlementWriteSchema.safeParse({
      vehicleKm: [{ vehicleId: 'veh_1', startKm: 260, endKm: 100 }],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['vehicleKm', 0, 'endKm']);
  });

  it('rejects the same vehicle twice', () => {
    const result = tripSettlementWriteSchema.safeParse({
      vehicleKm: [
        { vehicleId: 'veh_1', startKm: 100, endKm: 200 },
        { vehicleId: 'veh_1', startKm: 300, endKm: 400 },
      ],
    });

    expect(result.success).toBe(false);
  });
});
