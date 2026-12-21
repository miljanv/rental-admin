import type { TripDto, TripInvoiceWriteRequest, TripWriteRequest } from '@rental-admin/shared';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../config/prisma', () => ({ prisma: {}, prismaUnscoped: {} }));
vi.mock('./payment-terms.service', () => ({ getInvoicePaymentDays: vi.fn(async () => 15) }));

import { prisma } from '../config/prisma';
import {
  assertInvoiceNumberFree,
  assignmentDetailsChanged,
  resolveInvoiceDueDate,
} from './trip.service';

const current = {
  departureDate: '2026-11-20',
  returnDate: null,
  departureTime: '07:30',
  pickupLocation: 'Autobuska stanica Novi Sad',
  origin: 'Novi Sad',
  destination: 'Beč',
  itinerary: 'Dan 1: Novi Sad – Beč',
  vehicles: [{ id: 'veh_1' }, { id: 'veh_2' }],
} as unknown as TripDto;

const input = (overrides: Partial<TripWriteRequest> = {}): TripWriteRequest =>
  ({
    departureDate: '2026-11-20',
    returnDate: null,
    departureTime: '07:30',
    pickupLocation: 'Autobuska stanica Novi Sad',
    origin: 'Novi Sad',
    destination: 'Beč',
    itinerary: 'Dan 1: Novi Sad – Beč',
    vehicleIds: ['veh_2', 'veh_1'],
    ...overrides,
  }) as TripWriteRequest;

describe('assignmentDetailsChanged', () => {
  it('ignores changes the driver does not confirm, and vehicle order', () => {
    expect(assignmentDetailsChanged(current, input({ notes: 'Interno' }))).toBe(false);
  });

  it('asks the driver again when time, pickup, program or vehicles change', () => {
    expect(assignmentDetailsChanged(current, input({ departureTime: '08:00' }))).toBe(true);
    expect(assignmentDetailsChanged(current, input({ pickupLocation: 'Hotel Park' }))).toBe(true);
    expect(assignmentDetailsChanged(current, input({ itinerary: 'Novi program' }))).toBe(true);
    expect(assignmentDetailsChanged(current, input({ vehicleIds: ['veh_1'] }))).toBe(true);
  });
});

describe('resolveInvoiceDueDate', () => {
  const invoice = (overrides: Partial<TripInvoiceWriteRequest>): TripInvoiceWriteRequest =>
    ({
      invoicedAt: '2026-12-01',
      paymentMethod: 'ACCOUNT',
      dueDate: null,
      ...overrides,
    }) as TripInvoiceWriteRequest;

  it('keeps the due date typed on the invoice', async () => {
    await expect(resolveInvoiceDueDate(invoice({ dueDate: '2026-12-31' }))).resolves.toBe(
      '2026-12-31',
    );
  });

  it("falls back to the invoice date plus the firm's payment days", async () => {
    await expect(resolveInvoiceDueDate(invoice({}))).resolves.toBe('2026-12-16');
  });

  it('gives a cash trip no due date', async () => {
    await expect(
      resolveInvoiceDueDate(invoice({ paymentMethod: 'CASH', dueDate: '2026-12-31' })),
    ).resolves.toBeNull();
  });
});

describe('assertInvoiceNumberFree', () => {
  const findFirst = vi.fn();
  (prisma as unknown as { trip: { findFirst: typeof findFirst } }).trip = { findFirst };
  const day = { id: 'trip_pip', seriesId: 'series_pip', departureDate: '2026-07-15' };
  const invoice = (
    overrides: Partial<TripInvoiceWriteRequest> = {},
  ): Pick<TripInvoiceWriteRequest, 'paymentMethod' | 'referenceNumber' | 'billSeriesMonth'> => ({
    paymentMethod: 'ACCOUNT',
    referenceNumber: '26-RN002000271',
    billSeriesMonth: true,
    ...overrides,
  });

  it('refuses a number already on another invoice, naming its customer and day', async () => {
    findFirst.mockResolvedValueOnce({
      departureDate: new Date('2026-07-03T00:00:00.000Z'),
      clientName: null,
      partner: {
        type: 'COMPANY',
        companyName: 'PROMONT GROUP DOO',
        firstName: null,
        lastName: null,
      },
    });

    await expect(assertInvoiceNumberFree(day, invoice())).rejects.toThrow(
      'Broj računa 26-RN002000271 već postoji na fakturi za PROMONT GROUP DOO (vožnja 03.07.2026.)',
    );
  });

  it('counts the other days of the same series month as the same invoice', async () => {
    findFirst.mockResolvedValueOnce(null);

    await expect(assertInvoiceNumberFree(day, invoice())).resolves.toBeUndefined();
    expect(findFirst.mock.lastCall?.[0].where).toMatchObject({
      id: { not: 'trip_pip' },
      referenceNumber: { equals: '26-RN002000271', mode: 'insensitive' },
      invoicedAt: { not: null },
      invoiceVoidedAt: null,
      OR: [
        { seriesId: null },
        { seriesId: { not: 'series_pip' } },
        { departureDate: { lt: new Date('2026-07-01T00:00:00.000Z') } },
        { departureDate: { gt: new Date('2026-07-31T00:00:00.000Z') } },
      ],
    });
  });

  it('checks every other trip when only one day is invoiced', async () => {
    findFirst.mockResolvedValueOnce(null);

    await assertInvoiceNumberFree(day, invoice({ billSeriesMonth: false }));
    expect(findFirst.mock.lastCall?.[0].where).not.toHaveProperty('OR');
  });

  it('skips cash trips and invoices without a number', async () => {
    findFirst.mockClear();

    await assertInvoiceNumberFree(day, invoice({ paymentMethod: 'CASH' }));
    await assertInvoiceNumberFree(day, invoice({ referenceNumber: '  ' }));
    expect(findFirst).not.toHaveBeenCalled();
  });
});
