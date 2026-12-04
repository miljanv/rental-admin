import { describe, expect, it } from 'vitest';

import { hasDriverJobTitle, hasMechanicJobTitle } from '../types/driver';
import { workOrderWriteSchema, workshopFaultDismissSchema } from './workshop';

const base = {
  vehicleId: 'veh_1',
  status: 'IN_REPAIR' as const,
  vehicleStatus: 'IN_SERVICE' as const,
};

describe('workOrderWriteSchema', () => {
  it('accepts an order in repair with empty optional fields', () => {
    const result = workOrderWriteSchema.parse({
      ...base,
      faultId: '',
      odometerKm: Number.NaN,
      laborHours: null,
      startedAt: '',
    });

    expect(result).toMatchObject({
      faultId: null,
      odometerKm: null,
      laborHours: null,
      startedAt: null,
      workDone: '',
      externalService: false,
    });
  });

  it('asks for the work done before the order is finished', () => {
    const result = workOrderWriteSchema.safeParse({ ...base, status: 'DONE' });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['workDone']);
  });

  it('asks which part is awaited', () => {
    const result = workOrderWriteSchema.safeParse({ ...base, status: 'WAITING_PART' });

    expect(result.error?.issues[0]?.path).toEqual(['waitingPart']);
  });

  it('asks for the outside service name and drops its fields when it is off', () => {
    expect(
      workOrderWriteSchema.safeParse({ ...base, externalService: true }).error?.issues[0]?.path,
    ).toEqual(['externalServiceName']);

    const result = workOrderWriteSchema.parse({
      ...base,
      externalService: false,
      externalServiceName: 'Servis Kovač',
      externalAmount: 12000,
      receiptFileId: 'file_1',
      waitingPart: 'Pumpa',
      partExpectedAt: '2026-12-10',
    });

    expect(result).toMatchObject({
      externalServiceName: null,
      externalAmount: null,
      receiptFileId: null,
      waitingPart: null,
      partExpectedAt: null,
    });
  });

  it('rejects a negative odometer', () => {
    expect(workOrderWriteSchema.safeParse({ ...base, odometerKm: -1 }).success).toBe(false);
  });
});

describe('workshopFaultDismissSchema', () => {
  it('needs a finding for the driver', () => {
    expect(
      workshopFaultDismissSchema.safeParse({ note: '', vehicleStatus: 'ACTIVE' }).success,
    ).toBe(false);
    expect(
      workshopFaultDismissSchema.safeParse({
        note: 'Lampica je od senzora, ispravno.',
        vehicleStatus: 'ACTIVE',
      }).success,
    ).toBe(true);
  });
});

describe('job title roles', () => {
  it('tells drivers and mechanics apart, including someone who is both', () => {
    expect(hasMechanicJobTitle('Automehaničar')).toBe(true);
    expect(hasMechanicJobTitle('automehaničar')).toBe(true);
    expect(hasDriverJobTitle('Automehaničar')).toBe(false);
    expect(hasDriverJobTitle('Vozač autobusa u zemlji i inostranstvu, Automehaničar')).toBe(true);
    expect(hasMechanicJobTitle('Vozač autobusa u zemlji i inostranstvu, Automehaničar')).toBe(true);
    expect(hasMechanicJobTitle('Dispečer')).toBe(false);
  });
});
