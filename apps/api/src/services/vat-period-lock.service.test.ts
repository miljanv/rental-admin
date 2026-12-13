import { describe, expect, it, vi } from 'vitest';

vi.mock('../config/prisma', () => ({ prisma: {} }));

import {
  affectedVatMonths,
  assertVatPeriodsOpen,
  expenseVatEffect,
  tripVatEffect,
} from './vat-period-lock.service';

const invoice = {
  paymentMethod: 'ACCOUNT',
  invoiceVatAmount: 1_000,
  invoiceSupplyDate: '2026-10-31',
  invoicedAt: '2026-11-02',
};

describe('VAT effect of a document', () => {
  it('puts an account invoice in the month of its supply date, else its invoice date', () => {
    expect(tripVatEffect(invoice)).toEqual({ month: '2026-10', vatAmount: 1_000 });
    expect(tripVatEffect({ ...invoice, invoiceSupplyDate: null })).toEqual({
      month: '2026-11',
      vatAmount: 1_000,
    });
  });

  it('leaves out cash trips and trips that were never invoiced', () => {
    expect(tripVatEffect({ ...invoice, paymentMethod: 'CASH' })).toBeNull();
    expect(tripVatEffect({ ...invoice, invoiceVatAmount: null })).toBeNull();
  });

  it('counts only bills paid through the account', () => {
    const bill = {
      paymentMethod: 'ACCOUNT',
      vatAmount: 200,
      supplyDate: new Date('2026-09-30T00:00:00.000Z'),
      issuedAt: '2026-10-01',
    };

    expect(expenseVatEffect(bill)).toEqual({ month: '2026-09', vatAmount: 200 });
    expect(expenseVatEffect({ ...bill, paymentMethod: 'CASH' })).toBeNull();
  });
});

describe('affectedVatMonths', () => {
  it('ignores a change that keeps month and amount', () => {
    expect(
      affectedVatMonths([{ before: tripVatEffect(invoice), after: tripVatEffect(invoice) }]),
    ).toEqual([]);
  });

  it('lists both months when an invoice moves, and the month whose amount changes', () => {
    expect(
      affectedVatMonths([
        {
          before: tripVatEffect(invoice),
          after: tripVatEffect({ ...invoice, invoiceSupplyDate: '2026-11-01' }),
        },
        { before: { month: '2026-08', vatAmount: 10 }, after: { month: '2026-08', vatAmount: 11 } },
        { before: null, after: { month: '2026-07', vatAmount: 0 } },
      ]),
    ).toEqual(['2026-07', '2026-08', '2026-10', '2026-11']);
  });
});

describe('assertVatPeriodsOpen', () => {
  it('asks only about filed returns of the months the change touches', async () => {
    const findFirst = vi.fn().mockResolvedValue(null);

    await assertVatPeriodsOpen([{ before: tripVatEffect(invoice), after: null }], {
      vatReturn: { findFirst },
    } as never);

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { filedAt: { not: null }, OR: [{ year: 2026, month: 10 }] },
      }),
    );
  });

  it('explains how to reopen a filed month', async () => {
    const findFirst = vi
      .fn()
      .mockResolvedValue({ year: 2026, month: 10, filedAt: new Date('2026-11-14T00:00:00Z') });

    await expect(
      assertVatPeriodsOpen([{ before: tripVatEffect(invoice), after: null }], {
        vatReturn: { findFirst },
      } as never),
    ).rejects.toMatchObject({
      statusCode: 409,
      message:
        'PDV prijava za 10/2026 je podneta 14.11.2026. Ova izmena bi promenila PDV tog meseca. ' +
        'Ako je izmena zaista potrebna, prvo u PDV prijavi obrišite datum podnošenja.',
    });
  });

  it('does not query when nothing changes', async () => {
    const findFirst = vi.fn();

    await assertVatPeriodsOpen([{ before: null, after: null }], {
      vatReturn: { findFirst },
    } as never);

    expect(findFirst).not.toHaveBeenCalled();
  });
});
