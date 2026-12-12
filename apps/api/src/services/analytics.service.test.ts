import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock, coveredSourcesMock } = vi.hoisted(() => ({
  prismaMock: {
    paymentAllocation: { groupBy: vi.fn() },
    vehicle: { findMany: vi.fn() },
    supplier: { findMany: vi.fn() },
    partner: { findMany: vi.fn() },
    trip: { findMany: vi.fn() },
    companyExpense: { findMany: vi.fn() },
    fuelLog: { findMany: vi.fn() },
    vehicleMaintenance: { findMany: vi.fn() },
    financeTransaction: { findMany: vi.fn() },
    tripDriver: { findMany: vi.fn() },
  },
  coveredSourcesMock: vi.fn(),
}));

vi.mock('../config/prisma', () => ({ prisma: prismaMock }));
vi.mock('./finance-posting.service', () => ({
  loadInvoiceCoveredSources: coveredSourcesMock,
  invoiceCoveredKey: (sourceType: string, sourceId: string) => `${sourceType}:${sourceId}`,
}));

import { getBusinessAnalytics } from './analytics.service';

const query = { from: '2026-09-01', to: '2026-09-30' };

beforeEach(() => {
  vi.clearAllMocks();
  for (const model of Object.values(prismaMock)) {
    for (const fn of Object.values(model)) fn.mockResolvedValue([]);
  }
  prismaMock.vehicle.findMany.mockResolvedValue([
    { id: 'bus-1', make: 'Setra', model: 'S 515', licensePlate: 'BG-001' },
  ]);
  coveredSourcesMock.mockResolvedValue(new Set<string>());
});

describe('business analytics', () => {
  it('counts only payments made by the end of the period as collected', async () => {
    await getBusinessAnalytics(query);

    expect(prismaMock.paymentAllocation.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { transaction: { occurredAt: { lte: new Date('2026-09-30T00:00:00.000Z') } } },
      }),
    );
  });

  it('counts paid per diems in their own currency and only handed-over advances', async () => {
    prismaMock.tripDriver.findMany.mockResolvedValue([
      {
        driverId: 'driver-1',
        perDiemStatus: 'PAID',
        perDiemPaidAmount: 120,
        perDiemCurrency: 'EUR',
        advanceStatus: 'PAID',
        advanceAmount: 10_000,
        driver: { firstName: 'Petar', lastName: 'Petrović' },
        trip: { id: 'trip-1', distanceKm: 500 },
      },
      {
        driverId: 'driver-1',
        perDiemStatus: 'APPROVED',
        perDiemPaidAmount: null,
        perDiemCurrency: 'RSD',
        advanceStatus: 'DRAFT',
        advanceAmount: 8_000,
        driver: { firstName: 'Petar', lastName: 'Petrović' },
        trip: { id: 'trip-2', distanceKm: 300 },
      },
      {
        driverId: 'driver-1',
        perDiemStatus: 'PAID',
        perDiemPaidAmount: 3_000,
        perDiemCurrency: 'RSD',
        advanceStatus: 'DRAFT',
        advanceAmount: null,
        driver: { firstName: 'Petar', lastName: 'Petrović' },
        trip: { id: 'trip-3', distanceKm: 200 },
      },
    ]);

    const report = await getBusinessAnalytics(query);

    expect(report.drivers).toEqual([
      expect.objectContaining({
        tripCount: 3,
        perDiemAmount: 3_000,
        perDiemEurAmount: 120,
        advanceAmount: 10_000,
        totalPayout: 13_000,
      }),
    ]);
  });

  it('counts a supplier invoice that covers a fuel fill once, as fuel', async () => {
    prismaMock.companyExpense.findMany.mockResolvedValue([
      {
        id: 'invoice-1',
        supplier: 'OMV',
        supplierId: 'omv',
        amountWithVat: 12_000,
        vehicleId: 'bus-1',
        operationalSourceType: 'FUEL_LOG',
      },
    ]);
    prismaMock.fuelLog.findMany.mockResolvedValue([
      { id: 'fuel-1', supplier: 'OMV', supplierId: 'omv', cost: 12_000, vehicleId: 'bus-1' },
      { id: 'fuel-2', supplier: 'OMV', supplierId: 'omv', cost: 5_000, vehicleId: 'bus-1' },
    ]);
    coveredSourcesMock.mockResolvedValue(new Set(['FUEL_LOG:fuel-1']));

    const report = await getBusinessAnalytics(query);

    expect(report.summary).toMatchObject({
      fuelExpense: 17_000,
      maintenanceExpense: 0,
      totalExpense: 17_000,
    });
    expect(report.vehicles[0]).toMatchObject({ fuelExpense: 17_000, maintenanceExpense: 0 });
  });
});
