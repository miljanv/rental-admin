import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../config/prisma', () => ({
  prisma: {
    supplier: { findUnique: vi.fn() },
    companyExpense: { findMany: vi.fn() },
    fuelLog: { findMany: vi.fn() },
    vehicleMaintenance: { findMany: vi.fn() },
    financeTransaction: { findMany: vi.fn() },
    paymentAllocation: { findMany: vi.fn() },
  },
}));
vi.mock('./opening-balance.service', () => ({
  openingLedgerEntries: vi.fn(async () => []),
}));
vi.mock('../utils/supplier-mapper', () => ({
  toSupplierDto: (record: unknown) => record,
}));

import { prisma } from '../config/prisma';
import { getSupplierLedger, supplierTextWhere } from './supplier.service';

const day = (value: string): Date => new Date(`${value}T00:00:00.000Z`);

const bill = (id: string, amount: number, on: string) => ({
  id,
  issuedAt: day(on),
  supplyDate: day(on),
  invoiceNumber: `R-${id}`,
  description: 'Prevoz',
  amountWithVat: amount,
});

describe('getSupplierLedger', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.supplier.findUnique).mockResolvedValue({
      id: 'supplier-1',
      name: 'Gojko',
    } as never);
    vi.mocked(prisma.fuelLog.findMany).mockResolvedValue([]);
    vi.mocked(prisma.vehicleMaintenance.findMany).mockResolvedValue([]);
    vi.mocked(prisma.financeTransaction.findMany).mockResolvedValue([]);
  });

  it('lists the payments that closed each bill so a wrong link can be found', async () => {
    vi.mocked(prisma.companyExpense.findMany)
      .mockResolvedValueOnce([
        bill('paid', 150000, '2026-08-01'),
        bill('open', 150000, '2026-08-05'),
      ] as never)
      .mockResolvedValueOnce([]);
    vi.mocked(prisma.paymentAllocation.findMany).mockResolvedValue([
      {
        targetId: 'paid',
        transactionId: 'tx-1',
        amount: 135000,
        note: 'Automatski iz izvoda',
        transaction: { occurredAt: day('2026-09-11') },
      },
      {
        targetId: 'paid',
        transactionId: 'tx-2',
        amount: 15000,
        transaction: { occurredAt: day('2026-09-30') },
      },
    ] as never);

    const ledger = await getSupplierLedger('supplier-1', { from: '2026-01-01', to: '2026-12-31' });

    expect(prisma.paymentAllocation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          targetType: 'COMPANY_EXPENSE',
          targetId: { in: ['paid', 'open'] },
          transaction: { occurredAt: { lte: day('2026-12-31') } },
        },
      }),
    );
    const paid = ledger.entries.find((entry) => entry.sourceId === 'paid');
    const open = ledger.entries.find((entry) => entry.sourceId === 'open');
    expect(paid?.settledBy).toEqual([
      { transactionId: 'tx-1', occurredAt: '2026-09-11', amount: 135000, automatic: true },
      { transactionId: 'tx-2', occurredAt: '2026-09-30', amount: 15000, automatic: false },
    ]);
    expect(open?.settledBy).toEqual([]);
  });

  it('skips the allocation lookup when the supplier has no bills', async () => {
    vi.mocked(prisma.companyExpense.findMany).mockResolvedValue([]);

    await getSupplierLedger('supplier-1', { from: '2026-01-01', to: '2026-12-31' });

    expect(prisma.paymentAllocation.findMany).not.toHaveBeenCalled();
  });

  it('leaves cash out on both sides: neither a cash bill nor a cash payment moves the balance', async () => {
    vi.mocked(prisma.companyExpense.findMany).mockResolvedValue([]);

    await getSupplierLedger('supplier-1', { from: '2026-01-01', to: '2026-12-31' });

    expect(prisma.companyExpense.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ paymentMethod: 'ACCOUNT' }) }),
    );
    expect(prisma.financeTransaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ paymentMethod: 'ACCOUNT' }) }),
    );
  });
});

describe('supplierTextWhere', () => {
  it('matches a typed name only at the start and only on rows not linked to another supplier', () => {
    const where = supplierTextWhere({ id: 'nis', name: 'NIS' });

    expect(where.OR).toEqual([
      { supplierId: 'nis' },
      { supplierId: null, supplier: { equals: 'NIS', mode: 'insensitive' } },
      { supplierId: null, supplier: { startsWith: 'NIS ', mode: 'insensitive' } },
      { supplierId: null, supplier: { startsWith: 'NIS,', mode: 'insensitive' } },
      { supplierId: null, supplier: { startsWith: 'NIS.', mode: 'insensitive' } },
    ]);
    // "MINISTARSTVO" and "DENIS" contain "nis" but match none of these.
    expect(JSON.stringify(where)).not.toContain('contains');
  });
});
