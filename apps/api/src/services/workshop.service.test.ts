import { workOrderWriteSchema } from '@rental-admin/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => {
  const mock = {
    vehicle: { findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    vehicleFault: { findUnique: vi.fn(), update: vi.fn() },
    vehicleWorkOrder: { aggregate: vi.fn(), create: vi.fn(), findUnique: vi.fn() },
    $transaction: vi.fn(),
  };
  mock.$transaction.mockImplementation((run: (tx: typeof mock) => unknown) => run(mock));
  return { prismaMock: mock };
});

vi.mock('../config/prisma', () => ({ prisma: prismaMock, prismaUnscoped: prismaMock }));
vi.mock('./audit.service', () => ({ recordAuditEvent: vi.fn() }));
vi.mock('./file-attachment.service', () => ({ deleteAttachedFile: vi.fn() }));
vi.mock('../utils/tenant-context', () => ({ requireOrganizationId: () => 'org_1' }));
vi.mock('./driver-portal.service', () => ({
  assertReceipt: vi.fn(),
  lastKnownOdometerKm: vi.fn().mockResolvedValue(1000),
  portalTodayIso: () => '2026-12-03',
}));

import { createWorkOrder, dismissFault } from './workshop.service';

const vehicle = {
  id: 'veh_1',
  licensePlate: 'NS 754-RT',
  make: 'VDL',
  model: 'Magiq',
  status: 'ACTIVE',
  currentMileage: 958_120,
  _count: { faults: 1, workOrders: 0 },
};

const fault = (overrides: Record<string, unknown> = {}) => ({
  id: 'flt_1',
  vehicleId: 'veh_1',
  reportedAt: new Date('2026-12-01T00:00:00.000Z'),
  odometerKm: 958_120,
  description: 'Klima ne hladi',
  status: 'REPORTED',
  officeNote: null,
  resolvedAt: null,
  createdAt: new Date('2026-12-01T08:00:00.000Z'),
  vehicle,
  driver: { id: 'drv_1', firstName: 'Milenko', lastName: 'Jović', phone: '0601234567' },
  file: null,
  workOrder: null,
  ...overrides,
});

const order = {
  id: 'wo_1',
  number: 7,
  vehicleId: 'veh_1',
  faultId: 'flt_1',
  mechanicId: 'mech_1',
  status: 'WAITING_PART',
  startedAt: null,
  odometerKm: null,
  workDone: '',
  partsUsed: '',
  laborHours: null,
  externalService: false,
  externalServiceName: null,
  externalAmount: null,
  receiptFileId: null,
  beforePhotoFileId: null,
  afterPhotoFileId: null,
  waitingPart: 'Kompresor klime',
  partExpectedAt: null,
  completedAt: null,
  createdAt: new Date('2026-12-03T08:00:00.000Z'),
  updatedAt: new Date('2026-12-03T08:00:00.000Z'),
  vehicle,
  mechanic: { id: 'mech_1', firstName: 'Savo', lastName: 'Bikić' },
  receiptFile: null,
  beforePhoto: null,
  afterPhoto: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.vehicle.findFirst.mockResolvedValue(vehicle);
});

describe('dismissFault', () => {
  it('closes the fault as not a fault and sets whether the vehicle may drive', async () => {
    prismaMock.vehicleFault.findUnique.mockResolvedValue(fault());

    await dismissFault('mech_1', 'flt_1', { note: 'Senzor, ispravno.', vehicleStatus: 'ACTIVE' });

    expect(prismaMock.vehicleFault.update).toHaveBeenCalledWith({
      where: { id: 'flt_1' },
      data: expect.objectContaining({ status: 'NOT_A_FAULT', officeNote: 'Senzor, ispravno.' }),
    });
    expect(prismaMock.vehicle.update).toHaveBeenCalledWith({
      where: { id: 'veh_1' },
      data: { status: 'ACTIVE', workshopUpdatedAt: expect.any(Date) },
    });
  });

  it('refuses a fault that already has a work order', async () => {
    prismaMock.vehicleFault.findUnique.mockResolvedValue(
      fault({ workOrder: { id: 'wo_1', number: 7, status: 'IN_REPAIR' } }),
    );

    await expect(
      dismissFault('mech_1', 'flt_1', { note: 'Senzor, ispravno.', vehicleStatus: 'ACTIVE' }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.vehicleFault.update).not.toHaveBeenCalled();
  });
});

describe('createWorkOrder', () => {
  const input = workOrderWriteSchema.parse({
    vehicleId: 'veh_1',
    faultId: 'flt_1',
    status: 'WAITING_PART',
    vehicleStatus: 'IN_SERVICE',
    waitingPart: 'Kompresor klime',
    odometerKm: 958_300,
    driverNote: 'Čeka se kompresor.',
  });

  it('numbers the order, moves the fault to waiting for a part and takes the vehicle off the road', async () => {
    prismaMock.vehicleFault.findUnique.mockResolvedValue(fault());
    prismaMock.vehicleWorkOrder.aggregate.mockResolvedValue({ _max: { number: 6 } });
    prismaMock.vehicleWorkOrder.create.mockResolvedValue({ id: 'wo_1' });
    prismaMock.vehicleWorkOrder.findUnique.mockResolvedValue(order);

    const result = await createWorkOrder('mech_1', input);

    expect(prismaMock.vehicleWorkOrder.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ number: 7, faultId: 'flt_1', mechanicId: 'mech_1' }),
      }),
    );
    expect(prismaMock.vehicleFault.update).toHaveBeenCalledWith({
      where: { id: 'flt_1' },
      data: { status: 'WAITING_PART', resolvedAt: null, officeNote: 'Čeka se kompresor.' },
    });
    expect(prismaMock.vehicle.update).toHaveBeenCalledWith({
      where: { id: 'veh_1' },
      data: { status: 'IN_SERVICE', workshopUpdatedAt: expect.any(Date) },
    });
    expect(prismaMock.vehicle.updateMany).toHaveBeenCalledWith({
      where: { id: 'veh_1', currentMileage: { lt: 958_300 } },
      data: { currentMileage: 958_300 },
    });
    expect(result.workOrder).toMatchObject({ number: 7, mechanic: { name: 'Savo Bikić' } });
    expect(result.driverPhone).toBe('0601234567');
  });

  it('refuses a fault reported on another vehicle', async () => {
    prismaMock.vehicleFault.findUnique.mockResolvedValue(fault({ vehicleId: 'veh_2' }));

    await expect(createWorkOrder('mech_1', input)).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.vehicleWorkOrder.create).not.toHaveBeenCalled();
  });

  it('refuses an odometer below what the vehicle already showed', async () => {
    prismaMock.vehicleFault.findUnique.mockResolvedValue(fault());

    await expect(createWorkOrder('mech_1', { ...input, odometerKm: 900 })).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(prismaMock.vehicleWorkOrder.create).not.toHaveBeenCalled();
  });
});
