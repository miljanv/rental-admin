import {
  CLOSED_VEHICLE_FAULT_STATUSES,
  WORK_ORDER_FAULT_STATUS,
  type VehicleFaultDto,
  type VehicleFaultStatus,
  type PreviewUrlResult,
  type VehicleOffRoadWarningDto,
  type VehicleWorkOrderDto,
  type WorkOrderWriteRequest,
  type WorkshopFaultDetailDto,
  type WorkshopFaultDismissRequest,
  type WorkshopFaultListQuery,
  type WorkshopSummaryDto,
  type WorkshopVehicleDto,
  type WorkshopVehicleHistoryDto,
  type WorkshopWorkOrderDetailDto,
} from '@rental-admin/shared';

import { prisma, type TransactionClient } from '../config/prisma';
import type { Prisma } from '../generated/prisma/client';
import { badRequest, conflict, notFound } from '../utils/app-error';
import { logger } from '../utils/logger';
import { requireOrganizationId } from '../utils/tenant-context';
import { recordAuditEvent } from './audit.service';
import { assertReceipt, portalTodayIso } from './driver-portal.service';
import {
  assertOdometerNotBelowKnown,
  faultInclude,
  fileSelect,
  toVehicleFaultDto,
  vehicleSelect,
} from './driver-workplace.service';
import { deleteAttachedFile } from './file-attachment.service';
import * as fileService from './file.service';

const personName = (person: { firstName: string; lastName: string }): string =>
  `${person.firstName} ${person.lastName}`.trim();
const toIsoDate = (value: Date): string => value.toISOString().slice(0, 10);
const parseDate = (isoDate: string): Date => new Date(`${isoDate}T00:00:00.000Z`);

const closedFaultStatuses: VehicleFaultStatus[] = [...CLOSED_VEHICLE_FAULT_STATUSES];
const openFaultWhere = { status: { notIn: closedFaultStatuses } };
const openWorkOrderWhere = { status: { not: 'DONE' } } as const;

// ---------------------------------------------------------------------------
// Mapping
// ---------------------------------------------------------------------------

const workshopVehicleSelect = {
  ...vehicleSelect,
  status: true,
  currentMileage: true,
  _count: {
    select: {
      faults: { where: openFaultWhere },
      workOrders: { where: openWorkOrderWhere },
    },
  },
} as const;

type WorkshopVehicleRecord = Prisma.VehicleGetPayload<{ select: typeof workshopVehicleSelect }>;

const toWorkshopVehicleDto = (record: WorkshopVehicleRecord): WorkshopVehicleDto => ({
  id: record.id,
  licensePlate: record.licensePlate,
  make: record.make,
  model: record.model,
  status: record.status,
  currentMileage: record.currentMileage,
  openFaults: record._count.faults,
  openWorkOrders: record._count.workOrders,
});

const workOrderInclude = {
  vehicle: { select: vehicleSelect },
  mechanic: { select: { id: true, firstName: true, lastName: true } },
  receiptFile: { select: fileSelect },
  beforePhoto: { select: fileSelect },
  afterPhoto: { select: fileSelect },
} as const;

type WorkOrderRecord = Prisma.VehicleWorkOrderGetPayload<{ include: typeof workOrderInclude }>;

export const toWorkOrderDto = (record: WorkOrderRecord): VehicleWorkOrderDto => ({
  id: record.id,
  number: record.number,
  vehicle: record.vehicle,
  faultId: record.faultId,
  mechanic: record.mechanic ? { id: record.mechanic.id, name: personName(record.mechanic) } : null,
  status: record.status,
  startedAt: record.startedAt,
  odometerKm: record.odometerKm,
  workDone: record.workDone,
  partsUsed: record.partsUsed,
  laborHours: record.laborHours,
  externalService: record.externalService,
  externalServiceName: record.externalServiceName,
  externalAmount: record.externalAmount,
  receiptFile: record.receiptFile,
  beforePhoto: record.beforePhoto,
  afterPhoto: record.afterPhoto,
  waitingPart: record.waitingPart,
  partExpectedAt: record.partExpectedAt ? toIsoDate(record.partExpectedAt) : null,
  completedAt: record.completedAt?.toISOString() ?? null,
  createdAt: record.createdAt.toISOString(),
  updatedAt: record.updatedAt.toISOString(),
});

// ---------------------------------------------------------------------------
// Lookups
// ---------------------------------------------------------------------------

const loadWorkshopVehicle = async (vehicleId: string): Promise<WorkshopVehicleDto> => {
  const vehicle = await prisma.vehicle.findFirst({
    where: { id: vehicleId, isEnabled: true },
    select: workshopVehicleSelect,
  });

  if (!vehicle) {
    throw notFound('Vozilo nije pronađeno.');
  }

  return toWorkshopVehicleDto(vehicle);
};

const loadFault = async (faultId: string) => {
  const fault = await prisma.vehicleFault.findUnique({
    where: { id: faultId },
    include: {
      ...faultInclude,
      driver: { select: { id: true, firstName: true, lastName: true, phone: true } },
    },
  });

  if (!fault) {
    throw notFound('Prijava kvara nije pronađena.');
  }

  return fault;
};

const loadWorkOrder = async (id: string): Promise<WorkOrderRecord> => {
  const workOrder = await prisma.vehicleWorkOrder.findUnique({
    where: { id },
    include: workOrderInclude,
  });

  if (!workOrder) {
    throw notFound('Radni nalog nije pronađen.');
  }

  return workOrder;
};

export const getWorkshopSummary = async (): Promise<WorkshopSummaryDto> => {
  const [newFaults, openFaults, vehicles] = await Promise.all([
    prisma.vehicleFault.count({ where: { status: 'REPORTED' } }),
    prisma.vehicleFault.count({ where: openFaultWhere }),
    prisma.vehicle.count({ where: { isEnabled: true } }),
  ]);

  return { newFaults, openFaults, vehicles };
};

export const listWorkshopFaults = async (
  query: WorkshopFaultListQuery,
): Promise<VehicleFaultDto[]> => {
  const where =
    query.filter === 'open'
      ? openFaultWhere
      : query.filter === 'closed'
        ? { status: { in: closedFaultStatuses } }
        : {};
  const records = await prisma.vehicleFault.findMany({
    where,
    include: faultInclude,
    orderBy: [{ reportedAt: 'desc' }, { createdAt: 'desc' }],
    take: 200,
  });

  return records.map(toVehicleFaultDto);
};

export const listWorkshopVehicles = async (): Promise<WorkshopVehicleDto[]> => {
  const records = await prisma.vehicle.findMany({
    where: { isEnabled: true },
    select: workshopVehicleSelect,
    orderBy: { licensePlate: 'asc' },
  });

  return records.map(toWorkshopVehicleDto);
};

export const getWorkshopFault = async (faultId: string): Promise<WorkshopFaultDetailDto> => {
  const fault = await loadFault(faultId);
  const [vehicle, workOrder] = await Promise.all([
    loadWorkshopVehicle(fault.vehicleId),
    fault.workOrder ? loadWorkOrder(fault.workOrder.id) : Promise.resolve(null),
  ]);

  return {
    fault: toVehicleFaultDto(fault),
    driverPhone: fault.driver?.phone ?? null,
    vehicle,
    workOrder: workOrder ? toWorkOrderDto(workOrder) : null,
  };
};

export const getWorkOrder = async (id: string): Promise<WorkshopWorkOrderDetailDto> => {
  const workOrder = await loadWorkOrder(id);
  const [fault, vehicle] = await Promise.all([
    workOrder.faultId ? loadFault(workOrder.faultId) : Promise.resolve(null),
    loadWorkshopVehicle(workOrder.vehicleId),
  ]);

  return {
    workOrder: toWorkOrderDto(workOrder),
    fault: fault ? toVehicleFaultDto(fault) : null,
    driverPhone: fault?.driver?.phone ?? null,
    vehicle,
  };
};

export const getWorkshopVehicleHistory = async (
  vehicleId: string,
): Promise<WorkshopVehicleHistoryDto> => {
  const vehicle = await loadWorkshopVehicle(vehicleId);
  const [faults, workOrders] = await Promise.all([
    prisma.vehicleFault.findMany({
      where: { vehicleId },
      include: faultInclude,
      orderBy: [{ reportedAt: 'desc' }, { createdAt: 'desc' }],
      take: 100,
    }),
    listWorkOrderRecords(vehicleId),
  ]);

  return {
    vehicle,
    faults: faults.map(toVehicleFaultDto),
    workOrders: workOrders.map(toWorkOrderDto),
  };
};

const listWorkOrderRecords = (vehicleId: string): Promise<WorkOrderRecord[]> =>
  prisma.vehicleWorkOrder.findMany({
    where: { vehicleId },
    include: workOrderInclude,
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

/**
 * Short-lived link to a picture the workshop may see: a fault photo or a work order's receipt or
 * photos. Other files of the firm stay closed to the link.
 */
export const createWorkshopFilePreview = async (fileId: string): Promise<PreviewUrlResult> => {
  const [faults, workOrders] = await Promise.all([
    prisma.vehicleFault.count({ where: { fileId } }),
    prisma.vehicleWorkOrder.count({
      where: {
        OR: [
          { receiptFileId: fileId },
          { beforePhotoFileId: fileId },
          { afterPhotoFileId: fileId },
        ],
      },
    }),
  ]);

  if (faults + workOrders === 0) {
    throw notFound('Slika nije pronađena.');
  }

  return fileService.createPreviewUrl(fileId);
};

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

/** Readings only go up: a newer one moves the vehicle's odometer, an older one leaves it. */
const bumpVehicleMileage = (
  tx: TransactionClient,
  vehicleId: string,
  odometerKm: number | null,
): Promise<unknown> =>
  odometerKm === null
    ? Promise.resolve()
    : tx.vehicle.updateMany({
        where: { id: vehicleId, currentMileage: { lt: odometerKm } },
        data: { currentMileage: odometerKm },
      });

/** The mechanic checked the fault and it needs no repair: close it with the finding. */
export const dismissFault = async (
  mechanicId: string,
  faultId: string,
  input: WorkshopFaultDismissRequest,
): Promise<WorkshopFaultDetailDto> => {
  const fault = await loadFault(faultId);

  if (fault.workOrder) {
    throw conflict('Za ovu prijavu je već otvoren radni nalog. Završite ga u nalogu.');
  }

  if (CLOSED_VEHICLE_FAULT_STATUSES.includes(fault.status)) {
    throw conflict('Ova prijava je već zatvorena.');
  }

  await prisma.$transaction(async (tx) => {
    await tx.vehicleFault.update({
      where: { id: faultId },
      data: { status: 'NOT_A_FAULT', officeNote: input.note, resolvedAt: new Date() },
    });
    await tx.vehicle.update({
      where: { id: fault.vehicleId },
      data: { status: input.vehicleStatus, workshopUpdatedAt: new Date() },
    });
  });

  await recordAuditEvent({
    action: 'VEHICLE_FAULT_CHECKED',
    entityType: 'VehicleFault',
    entityId: faultId,
    actorUserId: null,
    metadata: { mechanicId, verdict: 'NOT_A_FAULT', vehicleStatus: input.vehicleStatus },
  });

  return getWorkshopFault(faultId);
};

const assertFiles = async (input: WorkOrderWriteRequest): Promise<void> => {
  for (const fileId of [input.receiptFileId, input.beforePhotoFileId, input.afterPhotoFileId]) {
    if (fileId) {
      await assertReceipt(fileId);
    }
  }
};

/** The odometer may not go under what the vehicle already showed before the work started. */
const assertWorkOrderKm = async (vehicleId: string, input: WorkOrderWriteRequest) => {
  if (input.odometerKm === null) {
    return;
  }

  const day = input.startedAt?.slice(0, 10) ?? portalTodayIso();

  await assertOdometerNotBelowKnown(vehicleId, day, input.odometerKm);
};

const workOrderData = (input: WorkOrderWriteRequest, completedAt: Date | null) => ({
  status: input.status,
  startedAt: input.startedAt,
  odometerKm: input.odometerKm,
  workDone: input.workDone,
  partsUsed: input.partsUsed,
  laborHours: input.laborHours,
  externalService: input.externalService,
  externalServiceName: input.externalServiceName,
  externalAmount: input.externalAmount,
  receiptFileId: input.receiptFileId,
  beforePhotoFileId: input.beforePhotoFileId,
  afterPhotoFileId: input.afterPhotoFileId,
  waitingPart: input.waitingPart,
  partExpectedAt: input.partExpectedAt ? parseDate(input.partExpectedAt) : null,
  completedAt: input.status === 'DONE' ? (completedAt ?? new Date()) : null,
});

/** Moves the driver's fault along with the work order and leaves the mechanic's note on it. */
const syncFault = async (
  tx: TransactionClient,
  faultId: string | null,
  input: WorkOrderWriteRequest,
): Promise<void> => {
  if (!faultId) {
    return;
  }

  const status = WORK_ORDER_FAULT_STATUS[input.status];

  await tx.vehicleFault.update({
    where: { id: faultId },
    data: {
      status,
      resolvedAt: status === 'RESOLVED' ? new Date() : null,
      ...(input.driverNote !== null ? { officeNote: input.driverNote } : {}),
    },
  });
};

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';

/** Opens a work order: for a driver's fault, or a service the workshop starts itself. */
export const createWorkOrder = async (
  mechanicId: string,
  input: WorkOrderWriteRequest,
): Promise<WorkshopWorkOrderDetailDto> => {
  await loadWorkshopVehicle(input.vehicleId);

  if (input.faultId) {
    const fault = await loadFault(input.faultId);

    if (fault.vehicleId !== input.vehicleId) {
      throw badRequest('Prijava kvara je za drugo vozilo.');
    }

    if (fault.workOrder) {
      throw conflict('Za ovu prijavu je već otvoren radni nalog.');
    }

    if (CLOSED_VEHICLE_FAULT_STATUSES.includes(fault.status)) {
      throw conflict('Ova prijava je već zatvorena.');
    }
  }

  await assertFiles(input);
  await assertWorkOrderKm(input.vehicleId, input);

  const organizationId = requireOrganizationId();

  // Two mechanics saving at once can take the same number; the unique index catches it, so retry.
  for (let attempt = 0; ; attempt += 1) {
    try {
      const id = await prisma.$transaction(async (tx) => {
        const last = await tx.vehicleWorkOrder.aggregate({
          where: { organizationId },
          _max: { number: true },
        });
        const created = await tx.vehicleWorkOrder.create({
          data: {
            organizationId,
            number: (last._max.number ?? 0) + 1,
            vehicleId: input.vehicleId,
            faultId: input.faultId,
            mechanicId,
            ...workOrderData(input, null),
          },
          select: { id: true },
        });

        await syncFault(tx, input.faultId, input);
        await tx.vehicle.update({
          where: { id: input.vehicleId },
          data: { status: input.vehicleStatus, workshopUpdatedAt: new Date() },
        });
        await bumpVehicleMileage(tx, input.vehicleId, input.odometerKm);

        return created.id;
      });

      await recordAuditEvent({
        action: 'VEHICLE_WORK_ORDER_SAVED',
        entityType: 'VehicleWorkOrder',
        entityId: id,
        actorUserId: null,
        metadata: { mechanicId, faultId: input.faultId, status: input.status, created: true },
      });
      logger.info('Work order created', { workOrderId: id, vehicleId: input.vehicleId });

      return getWorkOrder(id);
    } catch (error) {
      if (attempt < 2 && isUniqueViolation(error)) {
        continue;
      }

      throw error;
    }
  }
};

/** Saves changes to a work order. Its vehicle and fault stay as they were opened. */
export const updateWorkOrder = async (
  mechanicId: string,
  id: string,
  input: WorkOrderWriteRequest,
): Promise<WorkshopWorkOrderDetailDto> => {
  const existing = await loadWorkOrder(id);

  if (existing.vehicleId !== input.vehicleId) {
    throw badRequest('Vozilo na radnom nalogu ne može da se promeni.');
  }

  await assertFiles(input);
  await assertWorkOrderKm(existing.vehicleId, input);

  await prisma.$transaction(async (tx) => {
    await tx.vehicleWorkOrder.update({
      where: { id },
      data: workOrderData(input, existing.completedAt),
    });
    await syncFault(tx, existing.faultId, input);
    await tx.vehicle.update({
      where: { id: existing.vehicleId },
      data: { status: input.vehicleStatus, workshopUpdatedAt: new Date() },
    });
    await bumpVehicleMileage(tx, existing.vehicleId, input.odometerKm);
  });

  // Pictures that were replaced or removed are no longer referenced anywhere.
  const replaced = [
    [existing.receiptFileId, input.receiptFileId],
    [existing.beforePhotoFileId, input.beforePhotoFileId],
    [existing.afterPhotoFileId, input.afterPhotoFileId],
  ].filter(([before, after]) => before && before !== after);

  for (const [before] of replaced) {
    await deleteAttachedFile(before);
  }

  await recordAuditEvent({
    action: 'VEHICLE_WORK_ORDER_SAVED',
    entityType: 'VehicleWorkOrder',
    entityId: id,
    actorUserId: null,
    metadata: { mechanicId, from: existing.status, to: input.status },
  });

  return getWorkOrder(id);
};

// ---------------------------------------------------------------------------
// Office
// ---------------------------------------------------------------------------

/** The office opened the vehicle's maintenance tab: its workshop changes are seen. */
export const markVehicleWorkshopSeen = async (vehicleId: string): Promise<{ id: string }> => {
  await prisma.vehicle.updateMany({
    where: { id: vehicleId, workshopUpdatedAt: { not: null } },
    data: { workshopUpdatedAt: null },
  });

  return { id: vehicleId };
};

export const listVehicleWorkOrders = async (vehicleId: string): Promise<VehicleWorkOrderDto[]> => {
  const vehicle = await prisma.vehicle.findUnique({
    where: { id: vehicleId },
    select: { id: true },
  });

  if (!vehicle) {
    throw notFound('Vozilo nije pronađeno.');
  }

  const records = await listWorkOrderRecords(vehicleId);

  return records.map(toWorkOrderDto);
};

/**
 * Vehicles the workshop marked as not fit to drive that still have trips from today on, so the
 * office can swap the vehicle before the day comes.
 */
export const listVehicleOffRoadWarnings = async (
  now: Date = new Date(),
): Promise<VehicleOffRoadWarningDto[]> => {
  const today = parseDate(portalTodayIso(now));
  const vehicles = await prisma.vehicle.findMany({
    where: { isEnabled: true, status: { not: 'ACTIVE' } },
    select: {
      ...vehicleSelect,
      status: true,
      tripAssignments: {
        where: {
          trip: {
            status: { in: ['PLANNED', 'IN_PROGRESS'] },
            // A trip that started earlier and is still on the road counts too.
            OR: [{ departureDate: { gte: today } }, { returnDate: { gte: today } }],
          },
        },
        select: {
          trip: { select: { id: true, departureDate: true, origin: true, destination: true } },
        },
        orderBy: { trip: { departureDate: 'asc' } },
        take: 20,
      },
    },
    orderBy: { licensePlate: 'asc' },
  });

  return vehicles
    .filter((vehicle) => vehicle.tripAssignments.length > 0)
    .map((vehicle) => ({
      vehicle: {
        id: vehicle.id,
        licensePlate: vehicle.licensePlate,
        make: vehicle.make,
        model: vehicle.model,
      },
      status: vehicle.status,
      trips: vehicle.tripAssignments.map(({ trip }) => ({
        id: trip.id,
        departureDate: toIsoDate(trip.departureDate),
        origin: trip.origin,
        destination: trip.destination,
      })),
    }));
};
