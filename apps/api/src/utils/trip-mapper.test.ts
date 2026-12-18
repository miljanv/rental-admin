import { describe, expect, it } from 'vitest';

import { toTripDto, toTripVehicleDto, type TripRecord } from './trip-mapper';

const record: TripRecord = {
  id: 'trip_1',
  referenceNumber: 'RN-1',
  departureDate: new Date('2026-09-01T00:00:00.000Z'),
  returnDate: null,
  country: 'Srbija',
  origin: 'Novi Sad',
  destination: 'Beograd',
  passengerCount: 40,
  partnerId: null,
  clientName: 'Škola',
  notes: null,
  price: 80_000,
  priceIncludesVat: null,
  invoiceDescription: null,
  invoiceDomesticAmount: null,
  invoiceForeignAmount: null,
  invoiceDomesticKm: null,
  invoiceTotalKm: null,
  invoiceNetAmount: null,
  invoiceVatAmount: null,
  invoiceGrossAmount: null,
  invoiceGroupId: null,
  invoiceCurrency: 'RSD',
  invoiceExchangeRate: null,
  invoiceCurrencyGrossAmount: null,
  invoiceExtraAmount: null,
  invoiceExtraDescription: null,
  cashRecipient: null,
  cashRecordedAt: null,
  cashAmount: null,
  cashDescription: null,
  paymentMethod: 'ACCOUNT',
  status: 'PLANNED',
  contractId: null,
  distanceKm: null,
  seriesId: null,
  paidAt: new Date('2026-09-05T00:00:00.000Z'),
  invoicedAt: new Date('2026-09-02T00:00:00.000Z'),
  invoiceVoidedAt: null,
  invoiceVoidStatus: null,
  invoiceSupplyDate: new Date('2026-09-01T00:00:00.000Z'),
  invoiceDueDate: new Date('2026-09-17T00:00:00.000Z'),
  startKm: 120_000,
  endKm: 120_480,
  fuelLiters: 85.5,
  carrierId: 'partner_carrier',
  vehicleCount: 1,
  createdAt: new Date('2026-08-16T10:00:00.000Z'),
  updatedAt: new Date('2026-08-16T10:00:00.000Z'),
  partner: null,
  carrier: {
    id: 'partner_carrier',
    type: 'BUS_OPERATOR',
    companyName: 'Drugi prevoznik',
    firstName: null,
    lastName: null,
  },
  contract: null,
  vehicles: [],
  drivers: [
    {
      perDiemAmount: 8_000,
      advanceAmount: 2_000,
      driver: { id: 'drv_1', firstName: 'Marko', lastName: 'Marković' },
    },
  ],
};

describe('toTripDto', () => {
  it('exposes paidAt, carrier and per-driver allowances', () => {
    expect(toTripDto(record)).toMatchObject({
      paidAt: '2026-09-05',
      invoicedAt: '2026-09-02',
      invoiceSupplyDate: '2026-09-01',
      invoiceDueDate: '2026-09-17',
      startKm: 120_000,
      endKm: 120_480,
      fuelLiters: 85.5,
      carrierId: 'partner_carrier',
      carrier: { id: 'partner_carrier', companyName: 'Drugi prevoznik' },
      drivers: [{ id: 'drv_1', perDiemAmount: 8_000, advanceAmount: 2_000 }],
    });
  });
});

describe('toTripVehicleDto', () => {
  const vehicle = { id: 'veh_1', make: 'Setra', model: 'S 516', licensePlate: 'BG-123-AA' };

  it('exposes the readings, the distance and who entered them', () => {
    expect(
      toTripVehicleDto({
        vehicle,
        garageStartKm: 184_330,
        startKm: 184_350,
        endKm: 184_512,
        garageEndKm: 184_540,
        kmSource: 'DRIVER',
        kmUpdatedAt: new Date('2026-11-10T08:00:00.000Z'),
      }),
    ).toEqual({
      ...vehicle,
      startKm: 184_350,
      endKm: 184_512,
      distanceKm: 162,
      garageStartKm: 184_330,
      garageEndKm: 184_540,
      garageDistanceKm: 210,
      kmSource: 'DRIVER',
      kmUpdatedAt: '2026-11-10T08:00:00.000Z',
    });
  });

  it('has no distance until both readings are known', () => {
    expect(toTripVehicleDto({ vehicle, startKm: 184_350 })).toMatchObject({
      startKm: 184_350,
      endKm: null,
      distanceKm: null,
      kmSource: null,
    });
  });
});
