import type { DriverFuelEntryDto } from '@rental-admin/shared';
import { describe, expect, it } from 'vitest';

import { fuelEntryCorrections } from './corrections';

const entry: DriverFuelEntryDto = {
  id: 'fuel_1',
  driver: { id: 'drv_1', name: 'Milenko Simić' },
  vehicle: { id: 'veh_1', licensePlate: 'NS 765-RT', make: 'VDL', model: 'Magiq' },
  fueledAt: '2026-12-09T11:58',
  odometerKm: 352899,
  liters: 512,
  amount: 119000,
  fuelType: 'DIESEL',
  paymentMethod: 'COMPANY_CARD',
  paymentCard: { id: 'card_1', name: 'OMV' },
  file: null,
  note: null,
  status: 'PENDING',
  rejectionReason: null,
  reviewedAt: null,
  createdAt: '2026-12-09T11:00:00.000Z',
  officeEditedAt: null,
  original: null,
};

describe('fuelEntryCorrections', () => {
  it('is empty for an entry the office never touched', () => {
    expect(fuelEntryCorrections(entry)).toEqual([]);
  });

  it('lists only the fields that differ from what the driver sent', () => {
    const corrections = fuelEntryCorrections({
      ...entry,
      officeEditedAt: '2026-12-09T12:30:00.000Z',
      original: {
        driverName: 'Milenko Simić',
        licensePlate: 'NS 765-RT',
        fueledAt: '2026-12-09T11:58',
        odometerKm: 352899,
        liters: 512,
        amount: 119,
        fuelType: 'DIESEL',
        payment: 'Gotovina',
        note: null,
        receiptName: null,
      },
    });

    expect(corrections.map((row) => row.label)).toEqual(['Iznos', 'Plaćeno']);
    expect(corrections[1]).toMatchObject({ from: 'Gotovina', to: 'OMV' });
  });
});
