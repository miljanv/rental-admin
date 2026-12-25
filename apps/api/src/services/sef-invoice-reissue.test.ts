import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: { sefInvoice: { findMany: vi.fn() }, trip: { findMany: vi.fn() } },
}));

vi.mock('../config/prisma', () => ({ prisma: prismaMock, prismaUnscoped: prismaMock }));

import type { TransactionClient } from '../config/prisma';
import { loadStornoedInvoice, releaseStornoedInvoice } from './sef-invoice-reissue';

const trip = { id: 'trip-1', invoiceGroupId: 'group-1', invoiceVoidStatus: 'STORNO' as const };
const input = { paymentMethod: 'ACCOUNT' as const, billSeriesMonth: true, referenceNumber: null };
const voidedAt = new Date('2026-12-25T13:46:00Z');
const supplyDate = new Date('2026-12-31T00:00:00Z');
const storno = {
  id: 'sef-1',
  status: 'STORNO',
  invoiceNumber: '26-RN002000436',
  voidedAt: null as Date | null,
};
const day = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  paidAt: null,
  invoicedAt: supplyDate,
  invoiceSupplyDate: supplyDate,
  invoiceVoidedAt: voidedAt,
  clientName: 'OMV',
  partner: null,
  ...overrides,
});

beforeEach(() => {
  prismaMock.sefInvoice.findMany.mockReset().mockResolvedValue([storno]);
  prismaMock.trip.findMany.mockReset().mockResolvedValue([day('trip-1'), day('trip-2')]);
});

describe('loadStornoedInvoice', () => {
  it('covers every day of the stornoed month and keeps its dates', async () => {
    await expect(loadStornoedInvoice(trip, input)).resolves.toEqual({
      sefInvoiceId: 'sef-1',
      invoiceNumber: '26-RN002000436',
      tripIds: ['trip-1', 'trip-2'],
      voidedAt,
      supplyDate,
      customerName: 'OMV',
    });
  });

  it.each([null, 'REJECTED' as const])(
    'refuses a trip that is not stornoed (%s)',
    async (status) => {
      await expect(
        loadStornoedInvoice({ ...trip, invoiceVoidStatus: status }, input),
      ).rejects.toMatchObject({ statusCode: 409 });
    },
  );

  it('refuses when the latest SEF invoice is live or already replaced', async () => {
    prismaMock.sefInvoice.findMany.mockResolvedValueOnce([{ ...storno, status: 'SENT' }, storno]);
    await expect(loadStornoedInvoice(trip, input)).rejects.toMatchObject({ statusCode: 409 });

    prismaMock.sefInvoice.findMany.mockResolvedValueOnce([{ ...storno, voidedAt }]);
    await expect(loadStornoedInvoice(trip, input)).rejects.toMatchObject({ statusCode: 409 });
  });

  it('refuses one day of a stornoed month, cash, the old number and a paid trip', async () => {
    await expect(loadStornoedInvoice(trip, { ...input, billSeriesMonth: false })).rejects.toThrow(
      'ceo mesec',
    );
    await expect(loadStornoedInvoice(trip, { ...input, paymentMethod: 'CASH' })).rejects.toThrow(
      'preko računa',
    );
    await expect(
      loadStornoedInvoice(trip, { ...input, referenceNumber: '26-rn002000436' }),
    ).rejects.toThrow('već iskorišćen');

    prismaMock.trip.findMany.mockResolvedValueOnce([day('trip-1', { paidAt: voidedAt })]);
    await expect(loadStornoedInvoice(trip, input)).rejects.toThrow('plaćena');
  });
});

describe('releaseStornoedInvoice', () => {
  const tx = {
    sefInvoice: { updateMany: vi.fn() },
    tripBillingDocument: { updateMany: vi.fn() },
    trip: { updateMany: vi.fn() },
  };
  const release = async () =>
    releaseStornoedInvoice(
      tx as unknown as TransactionClient,
      await loadStornoedInvoice(trip, input),
    );

  beforeEach(() => vi.clearAllMocks());

  it('keeps the void dates on the old invoice and frees its trips and Račun number', async () => {
    tx.sefInvoice.updateMany.mockResolvedValue({ count: 1 });
    await release();

    expect(tx.sefInvoice.updateMany).toHaveBeenCalledWith({
      where: { id: 'sef-1', status: 'STORNO', voidedAt: null },
      data: { voidedAt, voidedSupplyDate: supplyDate },
    });
    expect(tx.tripBillingDocument.updateMany.mock.calls[0]![0].data.tripId).toBeNull();
    expect(tx.trip.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['trip-1', 'trip-2'] } },
      data: expect.objectContaining({ invoiceVoidStatus: null, invoiceGroupId: null }),
    });
  });

  it('lets only one of two simultaneous requests through', async () => {
    tx.sefInvoice.updateMany.mockResolvedValue({ count: 0 });

    await expect(release()).rejects.toMatchObject({ statusCode: 409 });
    expect(tx.trip.updateMany).not.toHaveBeenCalled();
  });
});
