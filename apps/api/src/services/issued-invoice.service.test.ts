import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../config/prisma', () => ({
  prisma: {
    trip: { findMany: vi.fn(), count: vi.fn() },
    paymentAllocation: { groupBy: vi.fn() },
    sefInvoice: { findMany: vi.fn() },
  },
}));
vi.mock('./payment-terms.service', () => ({
  getInvoicePaymentDays: vi.fn(async () => 15),
}));
vi.mock('../utils/receivables-aging', () => ({
  belgradeToday: () => '2026-12-18',
}));

import { issuedInvoiceListQuerySchema } from '@rental-admin/shared';

import { prisma } from '../config/prisma';
import { listIssuedInvoices } from './issued-invoice.service';

const day = (value: string): Date => new Date(`${value}T00:00:00.000Z`);

const trip = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  referenceNumber: `RN-${id}`,
  departureDate: day('2026-11-01'),
  origin: 'Novi Sad',
  destination: 'Beograd',
  clientName: null,
  price: null,
  paidAt: null,
  invoicedAt: day('2026-11-01'),
  invoiceSupplyDate: null,
  invoiceDueDate: null,
  invoiceDescription: null,
  invoiceGrossAmount: 10000,
  invoiceGroupId: null,
  invoiceVoidStatus: null,
  invoiceCurrency: 'RSD',
  invoiceCurrencyGrossAmount: null,
  partner: { type: 'COMPANY', companyName: 'OŠ Bratstvo', firstName: null, lastName: null },
  ...overrides,
});

const list = (input: Record<string, unknown> = {}) =>
  listIssuedInvoices(issuedInvoiceListQuerySchema.parse(input));

describe('listIssuedInvoices', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.trip.count).mockResolvedValue(4);
    vi.mocked(prisma.sefInvoice.findMany).mockResolvedValue([]);
    vi.mocked(prisma.trip.findMany).mockResolvedValue([
      trip('late'),
      trip('partial', { invoicedAt: day('2026-12-10') }),
      trip('paid', { paidAt: day('2026-11-05') }),
      trip('rejected', { invoiceVoidStatus: 'REJECTED' }),
      trip('day-1', { invoiceGroupId: 'g1', invoicedAt: day('2026-12-15') }),
      trip('day-2', { invoiceGroupId: 'g1', invoicedAt: day('2026-12-15') }),
    ] as never);
    vi.mocked(prisma.paymentAllocation.groupBy).mockImplementation((async (args: {
      where: { targetType: string };
    }) =>
      args.where.targetType === 'TRIP_INVOICE'
        ? [{ targetId: 'partial', _sum: { amount: 4000 } }]
        : [{ targetId: 'g1', _sum: { amount: 20000 } }]) as never);
  });

  it('reads one row per invoice and works out what the customer still owes', async () => {
    const result = await list();
    const byKey = new Map(result.invoices.map((invoice) => [invoice.key, invoice]));

    expect(result.invoices).toHaveLength(5);
    expect(byKey.get('TRIP_INVOICE:late')).toMatchObject({
      status: 'OVERDUE',
      dueDate: '2026-11-16',
      remainingAmount: 10000,
    });
    expect(byKey.get('TRIP_INVOICE:partial')).toMatchObject({
      status: 'PARTIAL',
      paidAmount: 4000,
      remainingAmount: 6000,
    });
    expect(byKey.get('TRIP_INVOICE:paid')?.status).toBe('PAID');
    expect(byKey.get('TRIP_INVOICE:rejected')?.status).toBe('VOIDED');
    expect(byKey.get('TRIP_SERIES_INVOICE:g1')).toMatchObject({
      tripCount: 2,
      totalAmount: 20000,
      status: 'PAID',
    });
    expect(result.summary).toMatchObject({
      unpaidCount: 2,
      unpaidAmount: 16000,
      overdueCount: 1,
      overdueAmount: 10000,
      uninvoicedCount: 4,
    });
  });

  it('filters and searches by customer or amount', async () => {
    expect((await list({ filter: 'UNPAID' })).invoices.map((row) => row.tripId)).toEqual([
      'partial',
      'late',
    ]);
    expect((await list({ search: 'bratstvo' })).pagination.total).toBe(5);
    expect((await list({ search: '20.000' })).invoices.map((row) => row.key)).toEqual([
      'TRIP_SERIES_INVOICE:g1',
    ]);
  });

  it('splits invoices by whether they reached SEF', async () => {
    vi.mocked(prisma.sefInvoice.findMany).mockResolvedValue([
      { id: 's1', targetId: 'late', status: 'SENT', lastError: null },
      { id: 's2', targetId: 'partial', status: 'FAILED', lastError: 'Greška' },
    ] as never);

    expect((await list({ sef: 'SENT' })).invoices.map((row) => row.tripId)).toEqual(['late']);
    expect((await list({ sef: 'NOT_SENT' })).pagination.total).toBe(4);
  });
});
