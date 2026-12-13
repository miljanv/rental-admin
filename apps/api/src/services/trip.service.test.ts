import type { TripDto, TripInvoiceWriteRequest, TripWriteRequest } from '@rental-admin/shared';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../config/prisma', () => ({ prisma: {}, prismaUnscoped: {} }));
vi.mock('./payment-terms.service', () => ({ getInvoicePaymentDays: vi.fn(async () => 15) }));

import { assignmentDetailsChanged, resolveInvoiceDueDate } from './trip.service';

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
