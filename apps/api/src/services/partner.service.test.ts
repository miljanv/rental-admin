import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../config/prisma', () => ({
  prisma: {
    partner: { findUnique: vi.fn() },
    trip: { findMany: vi.fn() },
    paymentAllocation: { findMany: vi.fn() },
    financeTransaction: { findMany: vi.fn() },
  },
}));
vi.mock('./opening-balance.service', () => ({
  openingLedgerEntries: vi.fn(async () => []),
}));
vi.mock('./payment-terms.service', () => ({
  getInvoicePaymentDays: vi.fn(async () => 15),
}));
vi.mock('../utils/partner-mapper', () => ({
  toPartnerDto: (record: unknown) => record,
}));

import { prisma } from '../config/prisma';
import { getPartnerLedger } from './partner.service';

const day = (value: string): Date => new Date(`${value}T00:00:00.000Z`);

const trip = (id: string, amount: number, invoicedAt: string) => ({
  id,
  referenceNumber: `26-RN00200${id}`,
  departureDate: day(invoicedAt),
  origin: 'Novi Sad',
  destination: 'Beograd',
  price: amount,
  invoicedAt: day(invoicedAt),
  invoiceSupplyDate: null,
  invoiceDueDate: null,
  invoiceDescription: null,
  invoiceGrossAmount: amount,
  invoiceGroupId: null,
});

const allocation = (
  id: string,
  transactionId: string,
  targetId: string,
  amount: number,
  on: string,
) => ({
  id,
  transactionId,
  targetType: 'TRIP_INVOICE',
  targetId,
  amount,
  currencyAmount: null,
  exchangeDifference: null,
  transaction: { id: transactionId, occurredAt: day(on) },
});

const payment = (id: string, amount: number, on: string) => ({
  id,
  amount,
  occurredAt: day(on),
  note: null,
  partner: 'Promont',
  partnerId: 'partner-1',
  sourceType: 'BANK_STATEMENT',
  sourceId: null,
  statementNumber: '179',
  bankReference: null,
});

beforeEach(() => {
  vi.mocked(prisma.partner.findUnique).mockResolvedValue({
    id: 'partner-1',
    companyName: 'Promont',
    nickname: null,
    firstName: null,
    lastName: null,
  } as never);
  vi.mocked(prisma.trip.findMany).mockResolvedValue([
    trip('377', 1000, '2026-10-01'),
    trip('378', 500, '2026-10-02'),
  ] as never);
  vi.mocked(prisma.paymentAllocation.findMany).mockResolvedValue([
    allocation('a2', 'pay-2', '377', 400, '2026-10-20'),
    allocation('a1', 'pay-1', '377', 600, '2026-10-10'),
  ] as never);
  vi.mocked(prisma.financeTransaction.findMany).mockResolvedValue([
    payment('pay-1', 600, '2026-10-10'),
    payment('pay-2', 400, '2026-10-20'),
  ] as never);
});

describe('getPartnerLedger', () => {
  it('lists the payments that closed each invoice, oldest first', async () => {
    const ledger = await getPartnerLedger('partner-1', {});
    const paid = ledger.entries.find((entry) => entry.id === 'invoice:377');
    const open = ledger.entries.find((entry) => entry.id === 'invoice:378');

    expect(paid?.remainingAmount).toBe(0);
    expect(paid?.settledBy).toEqual([
      { transactionId: 'pay-1', occurredAt: '2026-10-10', amount: 600, automatic: false },
      { transactionId: 'pay-2', occurredAt: '2026-10-20', amount: 400, automatic: false },
    ]);
    expect(open?.remainingAmount).toBe(500);
    expect(open?.settledBy).toEqual([]);
  });

  it('leaves out payments made after the ledger period, as the remaining amount does', async () => {
    const ledger = await getPartnerLedger('partner-1', { to: '2026-10-15' });
    const invoice = ledger.entries.find((entry) => entry.id === 'invoice:377');

    expect(invoice?.remainingAmount).toBe(400);
    expect(invoice?.settledBy).toEqual([
      { transactionId: 'pay-1', occurredAt: '2026-10-10', amount: 600, automatic: false },
    ]);
  });

  it('finds the payments of a series invoice, whose id has colons of its own', async () => {
    const groupId = 'series:abc:2026-01';
    vi.mocked(prisma.trip.findMany).mockResolvedValue([
      { ...trip('014', 1000, '2026-01-31'), invoiceGroupId: groupId },
    ] as never);
    vi.mocked(prisma.paymentAllocation.findMany).mockResolvedValue([
      {
        ...allocation('a1', 'pay-1', groupId, 600, '2026-02-24'),
        targetType: 'TRIP_SERIES_INVOICE',
      },
    ] as never);

    const ledger = await getPartnerLedger('partner-1', {});
    const invoice = ledger.entries.find((entry) => entry.id === `series-invoice:${groupId}`);

    expect(prisma.paymentAllocation.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { OR: [{ targetType: 'TRIP_SERIES_INVOICE', targetId: groupId }] },
      }),
    );
    expect(invoice?.remainingAmount).toBe(400);
  });
});
