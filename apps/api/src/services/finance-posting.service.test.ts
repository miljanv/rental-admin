import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../config/prisma', () => ({
  prisma: {
    financeTransaction: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
    companyExpense: {
      findFirst: vi.fn(),
      updateMany: vi.fn(),
    },
  },
}));
vi.mock('../utils/tenant-context', () => ({ requireOrganizationId: () => 'org-test' }));
vi.mock('./supplier.service', () => ({ findSupplierIdByName: vi.fn(() => null) }));

import { prisma } from '../config/prisma';
import {
  deleteOperationalPosting,
  postOperationalExpense,
  unlinkSupplierInvoiceSource,
  type OperationalPostingInput,
} from './finance-posting.service';

const posting: OperationalPostingInput = {
  sourceType: 'FUEL_LOG',
  sourceId: 'fuel-1',
  category: 'FUEL',
  amount: 12_000,
  paymentMethod: 'ACCOUNT',
  occurredAt: '2026-12-12',
  vehicleId: 'vehicle-1',
  supplier: 'OMV',
};

beforeEach(() => {
  vi.resetAllMocks();
});

describe('central finance posting', () => {
  it('creates one posting identified by source type and id', async () => {
    vi.mocked(prisma.financeTransaction.findFirst).mockResolvedValue(null);

    await postOperationalExpense(posting, prisma);

    expect(prisma.financeTransaction.findFirst).toHaveBeenCalledWith({
      where: { sourceType: 'FUEL_LOG', sourceId: 'fuel-1' },
      select: { id: true, status: true },
    });
    expect(prisma.financeTransaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: 'org-test',
        sourceType: 'FUEL_LOG',
        sourceId: 'fuel-1',
        isAdvance: false,
        advanceType: null,
      }),
    });
  });

  it('updates an existing driver advance instead of leaving stale values', async () => {
    vi.mocked(prisma.financeTransaction.findFirst).mockResolvedValue({
      id: 'advance-1',
      status: 'OPEN',
    } as never);

    await postOperationalExpense(
      {
        ...posting,
        sourceType: 'TRIP_DRIVER_ADVANCE',
        sourceId: 'trip-driver-1',
        amount: 25_000,
        paymentMethod: 'CASH',
        advanceType: 'DRIVER_ADVANCE',
        status: 'SETTLED',
      },
      prisma,
    );

    expect(prisma.financeTransaction.update).toHaveBeenCalledWith({
      where: { id: 'advance-1' },
      data: expect.objectContaining({
        amount: 25_000,
        isAdvance: true,
        advanceType: 'DRIVER_ADVANCE',
        status: 'SETTLED',
      }),
    });
    expect(prisma.financeTransaction.create).not.toHaveBeenCalled();
  });

  it('does not overwrite a settled posting unless the source owns its status', async () => {
    vi.mocked(prisma.financeTransaction.findFirst).mockResolvedValue({
      id: 'posting-1',
      status: 'SETTLED',
    } as never);

    await postOperationalExpense(posting, prisma);

    expect(prisma.financeTransaction.update).not.toHaveBeenCalled();
  });

  it('removes an open posting when the source no longer has a payable amount', async () => {
    vi.mocked(prisma.financeTransaction.findFirst).mockResolvedValue({
      id: 'posting-1',
      status: 'OPEN',
    } as never);

    await postOperationalExpense({ ...posting, amount: null }, prisma);

    expect(prisma.financeTransaction.delete).toHaveBeenCalledWith({ where: { id: 'posting-1' } });
  });

  it('deletes only the posting owned by the requested source', async () => {
    await deleteOperationalPosting('MAINTENANCE', 'maintenance-1', undefined, prisma);

    expect(prisma.financeTransaction.deleteMany).toHaveBeenCalledWith({
      where: {
        sourceType: 'MAINTENANCE',
        sourceId: 'maintenance-1',
        status: { not: 'SETTLED' },
      },
    });
  });

  it('does not post a fuel fill a supplier invoice already stands for', async () => {
    vi.mocked(prisma.companyExpense.findFirst).mockResolvedValue({ id: 'invoice-1' } as never);
    vi.mocked(prisma.financeTransaction.findFirst).mockResolvedValue({
      id: 'fuel-posting',
      status: 'OPEN',
    } as never);

    await postOperationalExpense(posting, prisma);

    expect(prisma.companyExpense.findFirst).toHaveBeenCalledWith({
      where: { operationalSourceType: 'FUEL_LOG', operationalSourceId: 'fuel-1' },
      select: { id: true },
    });
    expect(prisma.financeTransaction.delete).toHaveBeenCalledWith({
      where: { id: 'fuel-posting' },
    });
    expect(prisma.financeTransaction.create).not.toHaveBeenCalled();
    expect(prisma.financeTransaction.update).not.toHaveBeenCalled();
  });

  it('never looks for an invoice link on sources an invoice cannot cover', async () => {
    vi.mocked(prisma.financeTransaction.findFirst).mockResolvedValue(null);

    await postOperationalExpense(
      { ...posting, sourceType: 'INSPECTION', sourceId: 'inspection-1' },
      prisma,
    );

    expect(prisma.companyExpense.findFirst).not.toHaveBeenCalled();
    expect(prisma.financeTransaction.create).toHaveBeenCalled();
  });

  it('drops the invoice link when the fuel fill is deleted', async () => {
    await unlinkSupplierInvoiceSource(prisma, 'FUEL_LOG', 'fuel-1');

    expect(prisma.companyExpense.updateMany).toHaveBeenCalledWith({
      where: { operationalSourceType: 'FUEL_LOG', operationalSourceId: 'fuel-1' },
      data: { operationalSourceType: null, operationalSourceId: null },
    });
  });
});
