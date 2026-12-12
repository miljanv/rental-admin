import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock, postOperationalExpenseMock } = vi.hoisted(() => ({
  prismaMock: {
    trip: { findUnique: vi.fn() },
    tripDriver: { findUnique: vi.fn() },
    tripExpense: { create: vi.fn() },
    paymentCard: { findFirst: vi.fn() },
  },
  postOperationalExpenseMock: vi.fn(),
}));

vi.mock('../config/prisma', () => ({ prisma: prismaMock }));
vi.mock('../utils/finance-write', () => ({
  financeWrite: (work: (tx: typeof prismaMock) => unknown) => work(prismaMock),
}));
vi.mock('../utils/trip-mapper', () => ({ toTripDto: (record: unknown) => record }));
vi.mock('./file-attachment.service', () => ({
  assertUploadedFile: vi.fn(),
  deleteAttachedFile: vi.fn(),
}));
vi.mock('./finance-posting.service', () => ({
  postOperationalExpense: postOperationalExpenseMock,
  deleteOperationalPosting: vi.fn(),
}));
vi.mock('./trip.service', () => ({
  tripInclude: {},
  assertDriversExist: vi.fn(),
  parseDate: vi.fn(),
  syncTripDrivers: vi.fn(),
  syncTripRevenue: vi.fn(),
}));
vi.mock('./driver-portal.service', () => ({
  lastKnownOdometerKm: vi.fn(),
  odometerFloorIssues: vi.fn(() => []),
}));
vi.mock('./trip-vehicle-km.service', () => ({ applyTripVehicleKm: vi.fn() }));

import { createTripExpense } from './trip-expense.service';

const trip = {
  id: 'trip-1',
  departureDate: '2026-12-10',
  origin: 'Beograd',
  destination: 'Novi Sad',
  referenceNumber: 'RN 1-2026',
  clientName: 'Kupac',
  partner: null,
  vehicles: [{ id: 'vehicle-1' }],
};

const createdExpense = {
  id: 'expense-1',
  tripId: 'trip-1',
  category: 'TOLL',
  amount: 2_000,
  paymentMethod: 'CASH',
  paymentCard: null,
  note: null,
  fileId: null,
  file: null,
  tripDriver: {
    driver: { id: 'driver-1', firstName: 'Petar', lastName: 'Petrović' },
  },
  createdAt: new Date('2026-12-10T10:00:00.000Z'),
  updatedAt: new Date('2026-12-10T10:00:00.000Z'),
};

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.trip.findUnique.mockResolvedValue(trip);
  prismaMock.tripDriver.findUnique.mockResolvedValue({
    id: 'assignment-1',
    advanceAmount: 10_000,
    advanceStatus: 'PAID',
  });
  prismaMock.tripExpense.create.mockResolvedValue(createdExpense);
});

describe('trip expense finance integration', () => {
  it('stores the exact advance assignment and posts finance in the same transaction', async () => {
    const result = await createTripExpense('trip-1', {
      category: 'TOLL',
      amount: 2_000,
      paymentMethod: 'CASH',
      paymentCardId: null,
      driverId: 'driver-1',
      note: null,
      fileId: null,
    });

    expect(prismaMock.tripExpense.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ tripDriverId: 'assignment-1' }),
      }),
    );
    expect(postOperationalExpenseMock).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceType: 'TRIP_EXPENSE',
        sourceId: 'expense-1',
        amount: 2_000,
        driverId: 'driver-1',
      }),
      prismaMock,
    );
    expect(result.advanceDriver).toEqual({
      id: 'driver-1',
      firstName: 'Petar',
      lastName: 'Petrović',
    });
  });

  it('rejects linking an expense to an advance that has not been paid', async () => {
    prismaMock.tripDriver.findUnique.mockResolvedValue({
      id: 'assignment-1',
      advanceAmount: 10_000,
      advanceStatus: 'DRAFT',
    });

    await expect(
      createTripExpense('trip-1', {
        category: 'TOLL',
        amount: 2_000,
        paymentMethod: 'CASH',
        paymentCardId: null,
        driverId: 'driver-1',
        note: null,
        fileId: null,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.tripExpense.create).not.toHaveBeenCalled();
    expect(postOperationalExpenseMock).not.toHaveBeenCalled();
  });
});
