import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    transportPermit: { findMany: vi.fn(), updateMany: vi.fn() },
  },
}));

vi.mock('../config/prisma', () => ({ prisma: prismaMock, prismaUnscoped: prismaMock }));
vi.mock('../utils/tenant-context', () => ({ requireOrganizationId: () => 'org_1' }));
vi.mock('../utils/transport-permit-mapper', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, permitToday: () => '2026-03-01' };
});

import {
  assertPermitsAvailable,
  listAvailableTransportPermits,
  syncTripPermits,
} from './transport-permit.service';

const record = (overrides: Record<string, unknown> = {}) => ({
  id: 'p1',
  number: '101',
  country: 'Austrija',
  assignedAt: new Date('2026-01-15T00:00:00.000Z'),
  returnedAt: null,
  tripId: null,
  note: null,
  createdAt: new Date('2026-01-15T08:00:00.000Z'),
  updatedAt: new Date('2026-01-15T08:00:00.000Z'),
  trip: null,
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('listAvailableTransportPermits', () => {
  it('drops a permit whose deadline ends before the departure', async () => {
    prismaMock.transportPermit.findMany.mockResolvedValue([
      record(),
      record({ id: 'p2', number: '102', assignedAt: new Date('2026-02-20T00:00:00.000Z') }),
    ]);

    const permits = await listAvailableTransportPermits({ departureDate: '2026-05-01' });

    expect(permits.map((permit) => permit.id)).toEqual(['p2']);
  });

  it('keeps the edited trip its own permits even past the deadline', async () => {
    prismaMock.transportPermit.findMany.mockResolvedValue([record({ tripId: 't1' })]);

    const permits = await listAvailableTransportPermits({
      departureDate: '2026-05-01',
      tripId: 't1',
    });

    expect(permits.map((permit) => permit.id)).toEqual(['p1']);
  });
});

describe('assertPermitsAvailable', () => {
  const held = { id: 'p1', number: '101', assignedAt: new Date('2026-01-15'), returnedAt: null };

  it('accepts a free permit in time', async () => {
    prismaMock.transportPermit.findMany.mockResolvedValue([{ ...held, tripId: null }]);

    await expect(assertPermitsAvailable(['p1'], '2026-04-15', null)).resolves.toBeUndefined();
  });

  it('rejects a permit used on another trip', async () => {
    prismaMock.transportPermit.findMany.mockResolvedValue([{ ...held, tripId: 't2' }]);

    await expect(assertPermitsAvailable(['p1'], '2026-02-01', 't1')).rejects.toThrow(
      'već iskorišćena',
    );
  });

  it('rejects a returned permit and one that runs out before departure', async () => {
    prismaMock.transportPermit.findMany.mockResolvedValue([
      { ...held, tripId: null, returnedAt: new Date('2026-02-01') },
    ]);
    await expect(assertPermitsAvailable(['p1'], '2026-02-10', null)).rejects.toThrow('razdužena');

    prismaMock.transportPermit.findMany.mockResolvedValue([{ ...held, tripId: null }]);
    await expect(assertPermitsAvailable(['p1'], '2026-04-16', null)).rejects.toThrow('rok ističe');
  });

  it('lets a trip keep the permits it already holds', async () => {
    prismaMock.transportPermit.findMany.mockResolvedValue([
      { ...held, tripId: 't1', returnedAt: new Date('2026-05-01') },
    ]);

    await expect(assertPermitsAvailable(['p1'], '2026-06-01', 't1')).resolves.toBeUndefined();
  });

  it('rejects an unknown id', async () => {
    prismaMock.transportPermit.findMany.mockResolvedValue([]);

    await expect(assertPermitsAvailable(['nope'], '2026-02-01', null)).rejects.toThrow(
      'ne postoji',
    );
  });
});

describe('syncTripPermits', () => {
  it('frees permits taken off and links the chosen ones', async () => {
    await syncTripPermits(prismaMock as never, 't1', ['p1']);

    expect(prismaMock.transportPermit.updateMany).toHaveBeenNthCalledWith(1, {
      where: { tripId: 't1', id: { notIn: ['p1'] } },
      data: { tripId: null },
    });
    expect(prismaMock.transportPermit.updateMany).toHaveBeenNthCalledWith(2, {
      where: { id: { in: ['p1'] } },
      data: { tripId: 't1' },
    });
  });
});
