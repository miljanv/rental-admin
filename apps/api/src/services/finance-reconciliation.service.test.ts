import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock, txMock, postOperationalExpenseMock, coveredSourcesMock, state } = vi.hoisted(
  () => ({
    prismaMock: {
      fuelLog: { findMany: vi.fn(), findUnique: vi.fn() },
      vehicleMaintenance: { findMany: vi.fn() },
      vehicleInspection: { findMany: vi.fn() },
      tachographCalibration: { findMany: vi.fn() },
      vehicleSafetyEquipment: { findMany: vi.fn() },
      tripExpense: { findMany: vi.fn() },
      tripDriver: { findMany: vi.fn() },
      companyExpense: { findMany: vi.fn(), findUnique: vi.fn() },
      financeTransaction: { findMany: vi.fn() },
    },
    txMock: {
      companyExpense: { findFirst: vi.fn(), update: vi.fn() },
      financeTransaction: { findMany: vi.fn(), deleteMany: vi.fn() },
    },
    postOperationalExpenseMock: vi.fn(),
    coveredSourcesMock: vi.fn(),
    state: { postings: [] as Array<Record<string, unknown>> },
  }),
);

vi.mock('../config/prisma', () => ({ prisma: prismaMock }));
vi.mock('../utils/finance-write', () => ({
  financeWrite: (work: (tx: typeof txMock) => Promise<unknown>) => work(txMock),
}));
vi.mock('./finance-posting.service', () => ({
  postOperationalExpense: postOperationalExpenseMock,
  loadInvoiceCoveredSources: coveredSourcesMock,
  invoiceCoveredKey: (sourceType: string, sourceId: string) => `${sourceType}:${sourceId}`,
}));

import {
  getFinanceReconciliation,
  linkDuplicateCompanyExpense,
  runFinanceReconciliation,
} from './finance-reconciliation.service';

const omvInvoice = {
  id: 'invoice-1',
  supplyDate: new Date('2026-12-10T00:00:00.000Z'),
  issuedAt: new Date('2026-12-10T00:00:00.000Z'),
  amountWithVat: 12_000,
  supplier: 'OMV',
  supplierId: 'supplier-1',
  vehicleId: 'vehicle-1',
  operationalSourceType: null,
  operationalSourceId: null,
};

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
  coveredSourcesMock.mockResolvedValue(new Set<string>());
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

  it('wants no posting for fuel a linked supplier invoice stands for', async () => {
    coveredSourcesMock.mockResolvedValue(new Set(['FUEL_LOG:fuel-1']));
    state.postings = [posting()];

    const report = await getFinanceReconciliation();

    expect(report.issues).toEqual([
      expect.objectContaining({
        code: 'POSTING_MISMATCH',
        sourceId: 'fuel-1',
        message: 'Stavka je pokrivena računom dobavljača, a i dalje ima svoje knjiženje.',
      }),
    ]);
  });

  it('reports nothing once the covered fuel has no posting of its own', async () => {
    coveredSourcesMock.mockResolvedValue(new Set(['FUEL_LOG:fuel-1']));

    const report = await getFinanceReconciliation();

    expect(report.summary.totalIssues).toBe(0);
  });

  it('does not post fuel that may be the same bill as a supplier invoice', async () => {
    prismaMock.companyExpense.findMany.mockResolvedValue([omvInvoice]);

    const result = await runFinanceReconciliation({ mode: 'APPLY' });

    expect(postOperationalExpenseMock).not.toHaveBeenCalled();
    expect(result.repaired).toBe(0);
    expect(result.summary).toMatchObject({ missingPostings: 1, possibleDuplicateExpenses: 1 });
  });

  it('links the invoice and removes the fuel posting in one write', async () => {
    prismaMock.companyExpense.findUnique.mockResolvedValue(omvInvoice);
    prismaMock.fuelLog.findUnique.mockResolvedValue(fuelLog);
    txMock.companyExpense.findFirst.mockResolvedValue(null);
    txMock.financeTransaction.findMany.mockResolvedValue([
      { id: 'finance-1', status: 'OPEN', _count: { paymentAllocations: 0 } },
    ]);

    await linkDuplicateCompanyExpense({
      companyExpenseId: 'invoice-1',
      sourceType: 'FUEL_LOG',
      sourceId: 'fuel-1',
    });

    expect(txMock.companyExpense.update).toHaveBeenCalledWith({
      where: { id: 'invoice-1' },
      data: { operationalSourceType: 'FUEL_LOG', operationalSourceId: 'fuel-1' },
    });
    expect(txMock.financeTransaction.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['finance-1'] } },
    });
  });

  it('refuses to link when the fuel posting is already settled', async () => {
    prismaMock.companyExpense.findUnique.mockResolvedValue(omvInvoice);
    prismaMock.fuelLog.findUnique.mockResolvedValue(fuelLog);
    txMock.companyExpense.findFirst.mockResolvedValue(null);
    txMock.financeTransaction.findMany.mockResolvedValue([
      { id: 'finance-1', status: 'SETTLED', _count: { paymentAllocations: 0 } },
    ]);

    await expect(
      linkDuplicateCompanyExpense({
        companyExpenseId: 'invoice-1',
        sourceType: 'FUEL_LOG',
        sourceId: 'fuel-1',
      }),
    ).rejects.toThrow('već zatvoreno');
    expect(txMock.companyExpense.update).not.toHaveBeenCalled();
    expect(txMock.financeTransaction.deleteMany).not.toHaveBeenCalled();
  });
});
