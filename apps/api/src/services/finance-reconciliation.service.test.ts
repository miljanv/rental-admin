import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock, postOperationalExpenseMock, state } = vi.hoisted(() => ({
  prismaMock: {
    fuelLog: { findMany: vi.fn() },
    vehicleMaintenance: { findMany: vi.fn() },
    vehicleInspection: { findMany: vi.fn() },
    tachographCalibration: { findMany: vi.fn() },
    vehicleSafetyEquipment: { findMany: vi.fn() },
    tripExpense: { findMany: vi.fn() },
    tripDriver: { findMany: vi.fn() },
    companyExpense: { findMany: vi.fn() },
    financeTransaction: { findMany: vi.fn() },
  },
  postOperationalExpenseMock: vi.fn(),
  state: { postings: [] as Array<Record<string, unknown>> },
}));

vi.mock('../config/prisma', () => ({ prisma: prismaMock }));
vi.mock('./finance-posting.service', () => ({
  postOperationalExpense: postOperationalExpenseMock,
}));

import {
  getFinanceReconciliation,
  runFinanceReconciliation,
} from './finance-reconciliation.service';

const fuelLog = {
  id: 'fuel-1',
  cost: 12_000,
  paymentMethod: 'ACCOUNT',
  fueledAt: new Date('2026-12-10T00:00:00.000Z'),
  vehicleId: 'vehicle-1',
  driverId: 'driver-1',
  supplier: 'OMV',
  supplierId: 'supplier-1',
  note: null,
};

const posting = () => ({
  id: 'finance-1',
  type: 'EXPENSE',
  category: 'FUEL',
  amount: 12_000,
  occurredAt: new Date('2026-12-10T00:00:00.000Z'),
  paymentMethod: 'ACCOUNT',
  vehicleId: 'vehicle-1',
  driverId: 'driver-1',
  isAdvance: false,
  advanceType: null,
  status: 'OPEN',
  sourceType: 'FUEL_LOG',
  sourceId: 'fuel-1',
});

beforeEach(() => {
  vi.clearAllMocks();
  state.postings = [];
  prismaMock.fuelLog.findMany.mockResolvedValue([fuelLog]);
  prismaMock.vehicleMaintenance.findMany.mockResolvedValue([]);
  prismaMock.vehicleInspection.findMany.mockResolvedValue([]);
  prismaMock.tachographCalibration.findMany.mockResolvedValue([]);
  prismaMock.vehicleSafetyEquipment.findMany.mockResolvedValue([]);
  prismaMock.tripExpense.findMany.mockResolvedValue([]);
  prismaMock.tripDriver.findMany.mockResolvedValue([]);
  prismaMock.companyExpense.findMany.mockResolvedValue([]);
  prismaMock.financeTransaction.findMany.mockImplementation((args: { where?: { OR?: unknown } }) =>
    Promise.resolve(args.where?.OR ? [] : state.postings),
  );
  postOperationalExpenseMock.mockImplementation(async () => {
    state.postings = [posting()];
  });
});

describe('finance reconciliation', () => {
  it('reports an operational source without a finance posting', async () => {
    const report = await getFinanceReconciliation();

    expect(report.summary).toMatchObject({
      checkedSources: 1,
      totalIssues: 1,
      missingPostings: 1,
    });
    expect(report.issues[0]).toMatchObject({
      code: 'MISSING_POSTING',
      sourceType: 'FUEL_LOG',
      sourceId: 'fuel-1',
      expectedAmount: 12_000,
    });
  });

  it('keeps dry-run read-only', async () => {
    const result = await runFinanceReconciliation({ mode: 'DRY_RUN' });

    expect(result.repaired).toBe(0);
    expect(result.summary.missingPostings).toBe(1);
    expect(postOperationalExpenseMock).not.toHaveBeenCalled();
  });

  it('repairs a missing posting idempotently and reports the clean result', async () => {
    const first = await runFinanceReconciliation({ mode: 'APPLY' });
    const second = await runFinanceReconciliation({ mode: 'APPLY' });

    expect(first.repaired).toBe(1);
    expect(first.summary.totalIssues).toBe(0);
    expect(second.repaired).toBe(0);
    expect(second.summary.totalIssues).toBe(0);
    expect(postOperationalExpenseMock).toHaveBeenCalledTimes(1);
  });
});
