import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock, postOperationalExpenseMock } = vi.hoisted(() => ({
  prismaMock: {
    vehicle: { findUnique: vi.fn(), updateMany: vi.fn() },
    driver: { findUnique: vi.fn() },
    fuelLog: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  },
  postOperationalExpenseMock: vi.fn(),
}));

vi.mock('../config/prisma', () => ({ prisma: prismaMock }));
vi.mock('../utils/finance-write', () => ({
  financeWrite: (work: (tx: typeof prismaMock) => unknown) => work(prismaMock),
}));
vi.mock('../utils/opening-cutover', () => ({ assertAfterOpeningCutover: vi.fn() }));
vi.mock('./finance-posting.service', () => ({
  deleteOperationalPosting: vi.fn(),
  postOperationalExpense: postOperationalExpenseMock,
  unlinkSupplierInvoiceSource: vi.fn(),
}));
vi.mock('./supplier.service', () => ({
  findSupplierIdByName: vi.fn().mockResolvedValue('supplier-1'),
  listSupplierNames: vi.fn(),
}));
vi.mock('./vehicle-enabled.service', () => ({ assertVehiclesEnabled: vi.fn() }));

import { createFuelLog, updateFuelLog } from './fuel-log.service';

const created = {
  id: 'fuel-new',
  vehicleId: 'vehicle-1',
  fueledAt: new Date('2026-12-13T00:00:00.000Z'),
  location: 'Beograd',
  driverId: null,
  fuelType: 'DIESEL' as const,
  litersFilled: 40,
  odometerKm: 100_500,
  cost: null,
  paymentMethod: null,
  supplier: 'NIS',
  supplierId: 'supplier-1',
  note: null,
  kmDriven: 500,
  consumptionPer100Km: 8,
  createdAt: new Date('2026-12-13T10:00:00.000Z'),
  updatedAt: new Date('2026-12-13T10:00:00.000Z'),
  driver: null,
  vehicle: { id: 'vehicle-1', make: 'Setra', model: 'S 516', licensePlate: 'BG-765-AA' },
};

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.vehicle.findUnique.mockResolvedValue({ id: 'vehicle-1' });
  prismaMock.vehicle.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.fuelLog.findFirst.mockResolvedValue({ odometerKm: 100_000 });
  prismaMock.fuelLog.create.mockResolvedValue(created);
  prismaMock.fuelLog.findMany.mockResolvedValue([
    {
      id: 'fuel-old',
      odometerKm: 100_000,
      litersFilled: 35,
      kmDriven: null,
      consumptionPer100Km: null,
    },
    {
      id: 'fuel-new',
      odometerKm: 100_500,
      litersFilled: 40,
      kmDriven: 500,
      consumptionPer100Km: 8,
    },
  ]);
});

describe('fuel consumption sequence', () => {
  it('uses and refreshes only readings of the same fuel type', async () => {
    await createFuelLog({
      vehicleId: 'vehicle-1',
      fueledAt: '2026-12-13',
      location: 'Beograd',
      driverId: null,
      fuelType: 'DIESEL',
      litersFilled: 40,
      odometerKm: 100_500,
      cost: null,
      paymentMethod: null,
      supplier: 'NIS',
      note: null,
    });

    expect(prismaMock.fuelLog.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ vehicleId: 'vehicle-1', fuelType: 'DIESEL' }),
      }),
    );
    expect(prismaMock.fuelLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { vehicleId: 'vehicle-1', fuelType: 'DIESEL' } }),
    );
    expect(postOperationalExpenseMock).toHaveBeenCalledOnce();
  });
});

describe('updateFuelLog', () => {
  it("refuses to owe a driver's fuel to the station: the trip report already booked it", async () => {
    prismaMock.fuelLog.findFirst.mockResolvedValueOnce({
      ...created,
      driverReportExpense: { id: 'expense-1' },
    });

    await expect(
      updateFuelLog('fuel-new', {
        vehicleId: 'vehicle-1',
        fueledAt: '2026-12-13',
        location: 'Lapovo',
        driverId: null,
        fuelType: 'DIESEL',
        litersFilled: 40,
        odometerKm: 100_500,
        cost: 9000,
        paymentMethod: 'ACCOUNT',
        supplier: 'OMV Lapovo',
        note: null,
      }),
    ).rejects.toThrow('trošak je već knjižen na vožnji');
    expect(prismaMock.fuelLog.update).not.toHaveBeenCalled();
  });
});
