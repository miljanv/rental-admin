import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    driver: { findUnique: vi.fn() },
    tripDriver: { findMany: vi.fn() },
  },
}));

vi.mock('../config/prisma', () => ({ prisma: prismaMock }));

import { getDriverPerDiemLedger } from './driver-per-diem.service';

const expense = (
  id: string,
  amount: number,
  paymentMethod: string,
  tripDriverId = null as string | null,
) => ({
  id,
  category: 'TOLL',
  amount,
  paymentMethod,
  note: null,
  tripDriverId,
});

const assignment = (
  drivers: string[],
  expenses: ReturnType<typeof expense>[],
  advance: { amount: number; status: 'DRAFT' | 'PAID' | 'SETTLED' } = {
    amount: 10_000,
    status: 'PAID',
  },
) => ({
  id: 'assignment-1',
  perDiemAmount: null,
  perDiemCurrency: 'RSD',
  perDiemStatus: 'DRAFT',
  perDiemPaidAmount: null,
  perDiemPaidAt: null,
  advanceAmount: advance.amount,
  advanceStatus: advance.status,
  advancePaidAt: null,
  trip: {
    id: 'trip-1',
    departureDate: new Date('2026-12-10T00:00:00.000Z'),
    returnDate: null,
    origin: 'Beograd',
    destination: 'Beč',
    country: 'AT',
    distanceKm: 600,
    startKm: null,
    endKm: null,
    travelTimeline: null,
    perDiemDocumentNumber: null,
    perDiemDocumentGeneratedAt: null,
    vehicles: [],
    drivers: drivers.map((driverId) => ({ driverId })),
    expenses,
  },
});

const ledger = () =>
  getDriverPerDiemLedger('driver-1', { from: '2026-12-01', to: '2026-12-31' } as never);

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.driver.findUnique.mockResolvedValue({ id: 'driver-1' });
});

describe('driver advance balance', () => {
  it('takes only cash costs out of the advance', async () => {
    prismaMock.tripDriver.findMany.mockResolvedValue([
      assignment(
        ['driver-1'],
        [expense('toll', 4_000, 'COMPANY_CARD'), expense('food', 1_500, 'CASH')],
      ),
    ]);

    const [trip] = (await ledger()).trips;

    expect(trip).toMatchObject({
      expensesTotal: 5_500,
      advanceCashExpensesTotal: 1_500,
      advanceOutstanding: 8_500,
    });
  });

  it('on a shared trip counts only costs linked to this driver', async () => {
    prismaMock.tripDriver.findMany.mockResolvedValue([
      assignment(
        ['driver-1', 'driver-2'],
        [
          expense('mine', 2_000, 'CASH', 'assignment-1'),
          expense('theirs', 3_000, 'CASH', 'assignment-2'),
          expense('unlinked', 1_000, 'CASH'),
        ],
      ),
    ]);

    const [trip] = (await ledger()).trips;

    expect(trip?.expenses?.map((row) => row.id)).toEqual(['mine']);
    expect(trip).toMatchObject({ advanceCashExpensesTotal: 2_000, advanceOutstanding: 8_000 });
  });

  it('leaves a shared trip without linked costs unsplit', async () => {
    prismaMock.tripDriver.findMany.mockResolvedValue([
      assignment(['driver-1', 'driver-2'], [expense('unlinked', 1_000, 'CASH')]),
    ]);

    const [trip] = (await ledger()).trips;

    expect(trip).toMatchObject({ expenses: null, expensesTotal: null, advanceOutstanding: 10_000 });
  });
});
