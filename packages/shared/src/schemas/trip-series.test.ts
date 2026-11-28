import { describe, expect, it } from 'vitest';

import {
  bulkUpdateTripSeriesSchema,
  editTripSeriesSchema,
  generateTripSeriesSchema,
} from './trip-series';

const validSeries = {
  frequency: 'DAILY',
  startDate: '2026-09-01',
  endDate: '2026-09-30',
  referenceNumber: 'RN-COKA',
  origin: 'Čoka',
  destination: 'OŠ Čoka',
  partnerId: 'partner_1',
} as const;

describe('generateTripSeriesSchema', () => {
  it('accepts a daily series', () => {
    expect(generateTripSeriesSchema.safeParse(validSeries).success).toBe(true);
  });

  it('rejects an end date before the start date', () => {
    const result = generateTripSeriesSchema.safeParse({
      ...validSeries,
      startDate: '2026-09-30',
      endDate: '2026-09-01',
    });

    expect(result.success).toBe(false);
  });

  it('requires at least one weekday when frequency is WEEKLY', () => {
    const result = generateTripSeriesSchema.safeParse({
      ...validSeries,
      frequency: 'WEEKLY',
      daysOfWeek: [],
    });

    expect(result.success).toBe(false);
  });

  it('accepts a weekly series with weekdays selected', () => {
    const result = generateTripSeriesSchema.safeParse({
      ...validSeries,
      frequency: 'WEEKLY',
      daysOfWeek: [1, 2, 3, 4, 5],
    });

    expect(result.success).toBe(true);
  });

  it('accepts a series without a reference number — each instance gets its own later', () => {
    const { referenceNumber: _referenceNumber, ...rest } = validSeries;
    const result = generateTripSeriesSchema.safeParse(rest);

    expect(result.success).toBe(true);
    expect(result.data?.referenceNumber).toBeNull();
  });

  it('accepts an optional passenger count', () => {
    const result = generateTripSeriesSchema.safeParse({ ...validSeries, passengerCount: 45 });

    expect(result.success).toBe(true);
    expect(result.data?.passengerCount).toBe(45);
  });

  it('defaults vehicle count to 1', () => {
    const result = generateTripSeriesSchema.parse(validSeries);

    expect(result.vehicleCount).toBe(1);
  });

  it('defaults to no pauses', () => {
    const result = generateTripSeriesSchema.safeParse(validSeries);

    expect(result.success).toBe(true);
    expect(result.data?.pauses).toEqual([]);
  });

  it('accepts a pause within the series period', () => {
    const result = generateTripSeriesSchema.safeParse({
      ...validSeries,
      pauses: [{ startDate: '2026-09-10', endDate: '2026-09-15', reason: 'Kolektivni godišnji' }],
    });

    expect(result.success).toBe(true);
    expect(result.data?.pauses).toHaveLength(1);
  });

  it('rejects a pause whose end date is before its start date', () => {
    const result = generateTripSeriesSchema.safeParse({
      ...validSeries,
      pauses: [{ startDate: '2026-09-15', endDate: '2026-09-10' }],
    });

    expect(result.success).toBe(false);
  });

  it('rejects a pause that starts before the series period', () => {
    const result = generateTripSeriesSchema.safeParse({
      ...validSeries,
      pauses: [{ startDate: '2026-08-25', endDate: '2026-09-05' }],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['pauses', 0, 'startDate']);
  });

  it('rejects a pause that ends after the series period', () => {
    const result = generateTripSeriesSchema.safeParse({
      ...validSeries,
      pauses: [{ startDate: '2026-09-25', endDate: '2026-10-05' }],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['pauses', 0, 'endDate']);
  });
});

describe('bulkUpdateTripSeriesSchema', () => {
  it('rejects a payload with no field to update', () => {
    expect(bulkUpdateTripSeriesSchema.safeParse({ fromDate: '2026-09-15' }).success).toBe(false);
  });

  it('accepts a payload that only changes the vehicle', () => {
    const result = bulkUpdateTripSeriesSchema.safeParse({
      fromDate: '2026-09-15',
      vehicleIds: ['vehicle_2'],
    });

    expect(result.success).toBe(true);
  });

  it('accepts a payload that only changes the planned vehicle count', () => {
    const result = bulkUpdateTripSeriesSchema.safeParse({
      fromDate: '2026-09-15',
      vehicleCount: 3,
    });

    expect(result.success).toBe(true);
  });
});

describe('editTripSeriesSchema', () => {
  it('requires the route and applies the same vehicles to every day', () => {
    const result = editTripSeriesSchema.safeParse({
      partnerId: 'partner_1',
      origin: 'Čoka',
      destination: 'OŠ Čoka',
      country: 'Srbija',
      price: 20000,
      vehicleIds: ['vehicle_1'],
      driverIds: [],
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.vehicleCount).toBe(1);
      expect(result.data.country).toBe('Srbija');
    }
  });

  it('keeps an empty driver payment as “do not change”', () => {
    const result = editTripSeriesSchema.safeParse({
      partnerId: 'partner_1',
      origin: 'Sakule',
      destination: 'Baranda',
      driverPay: '',
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.driverPay).toBeNull();
    }
  });

  it('accepts one driver payment for every day', () => {
    const result = editTripSeriesSchema.safeParse({
      partnerId: 'partner_1',
      origin: 'Sakule',
      destination: 'Baranda',
      driverPay: 6000,
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.driverPay).toBe(6000);
    }
  });

  it('rejects a series edit without a destination', () => {
    const result = editTripSeriesSchema.safeParse({
      origin: 'Čoka',
      destination: '',
    });

    expect(result.success).toBe(false);
  });
});

describe('series client requirement', () => {
  it('rejects a new series without a customer', () => {
    const result = generateTripSeriesSchema.safeParse({ ...validSeries, partnerId: '' });

    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toContain('partnerId');
  });

  it('accepts a free-text client name instead of a partner', () => {
    expect(
      generateTripSeriesSchema.safeParse({
        ...validSeries,
        partnerId: '',
        clientName: 'OŠ Čoka',
      }).success,
    ).toBe(true);
  });

  it('rejects a series edit that clears the customer', () => {
    const result = editTripSeriesSchema.safeParse({
      origin: 'Čoka',
      destination: 'OŠ Čoka',
      partnerId: '',
      clientName: '',
    });

    expect(result.success).toBe(false);
  });
});

describe('series pickup and organizer', () => {
  it('carries pickup time, address and organizer to every day', () => {
    const result = generateTripSeriesSchema.safeParse({
      ...validSeries,
      departureTime: '07:15',
      pickupStreet: 'Glavna',
      pickupStreetNumber: '12',
      pickupCity: 'Čoka',
      organizerName: 'Saška Petrović',
      organizerPhone: '063 115 5023',
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.departureTime).toBe('07:15');
      expect(result.data.pickupCity).toBe('Čoka');
      expect(result.data.itinerary).toBeNull();
    }
  });

  it('asks for the whole address once part of it is given', () => {
    const result = generateTripSeriesSchema.safeParse({ ...validSeries, pickupStreet: 'Glavna' });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((issue) => issue.path[0])).toEqual(
        expect.arrayContaining(['pickupStreetNumber', 'pickupCity']),
      );
    }
  });

  it('checks the same address and phone on a series edit', () => {
    const result = editTripSeriesSchema.safeParse({
      partnerId: 'partner_1',
      origin: 'Čoka',
      destination: 'OŠ Čoka',
      pickupLocation: 'ispred škole',
      organizerPhone: 'zovi me',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((issue) => issue.path[0])).toEqual(
        expect.arrayContaining(['pickupStreet', 'pickupCity', 'organizerPhone']),
      );
    }
  });
});
