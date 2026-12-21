import {
  closestEarlierOdometer,
  computeFuelLogDerivedFields,
  mergeFuelSuppliers,
  recomputeFuelConsumptionSequence,
  summarizeFuelLogs,
} from '@rental-admin/shared';
import type {
  DeleteFuelLogResult,
  FuelConsumptionHistoryDto,
  FuelConsumptionQuery,
  FuelLogBulkWriteRequest,
  FuelLogCreateRequest,
  FuelLogDto,
  FuelLogFuelType,
  FuelLogSuppliersDto,
  FuelLogWriteRequest,
  ListFuelLogsQuery,
} from '@rental-admin/shared';

import { prisma, type TransactionClient } from '../config/prisma';
import { financeWrite } from '../utils/finance-write';
import { assertAfterOpeningCutover } from '../utils/opening-cutover';
import { badRequest, notFound } from '../utils/app-error';
import { toFuelLogDto, type FuelLogRecord } from '../utils/fuel-log-mapper';
import { logger } from '../utils/logger';
import { findSupplierIdByName, listSupplierNames } from './supplier.service';
import {
  deleteOperationalPosting,
  postOperationalExpense,
  unlinkSupplierInvoiceSource,
} from './finance-posting.service';
import { assertVehiclesEnabled } from './vehicle-enabled.service';

const parseDate = (isoDate: string): Date => new Date(`${isoDate}T00:00:00.000Z`);

const fuelLogInclude = {
  driver: { select: { id: true, firstName: true, lastName: true } },
  vehicle: { select: { id: true, make: true, model: true, licensePlate: true } },
  driverReportExpense: { select: { id: true } },
} as const;

const expenseNote = (input: {
  note: string | null;
  location: string;
  supplier: string;
}): string => {
  if (input.note) {
    return input.note;
  }

  if (input.location) {
    return `Točenje · ${input.location}`;
  }

  return `Točenje · ${input.supplier}`;
};

const assertVehicleExists = async (vehicleId: string): Promise<void> => {
  const vehicle = await prisma.vehicle.findUnique({
    where: { id: vehicleId },
    select: { id: true },
  });

  if (!vehicle) {
    throw notFound('Vozilo nije pronađeno.');
  }
};

const assertDriverExists = async (driverId: string | null): Promise<void> => {
  if (!driverId) {
    return;
  }

  const driver = await prisma.driver.findUnique({ where: { id: driverId }, select: { id: true } });

  if (!driver) {
    throw badRequest('Izabrani vozač ne postoji.');
  }
};

/** Closest earlier odometer reading for this vehicle and fuel type. */
const findPreviousOdometerKm = async (
  vehicleId: string,
  fuelType: FuelLogFuelType,
  odometerKm: number,
  excludeId?: string,
): Promise<number | null> => {
  const previous = await prisma.fuelLog.findFirst({
    where: {
      vehicleId,
      fuelType,
      odometerKm: { lt: odometerKm },
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    orderBy: { odometerKm: 'desc' },
    select: { odometerKm: true },
  });

  return previous?.odometerKm ?? null;
};

/**
 * Derived consumption is stored for dashboard/report queries. Refreshing the
 * complete fuel-type sequence also repairs a later row when an older fill-up
 * is entered, edited or deleted afterwards.
 */
const refreshFuelConsumptionSequence = async (
  tx: TransactionClient,
  vehicleId: string,
  fuelType: FuelLogFuelType,
): Promise<void> => {
  const rows = await tx.fuelLog.findMany({
    where: { vehicleId, fuelType },
    orderBy: [{ odometerKm: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      odometerKm: true,
      litersFilled: true,
      kmDriven: true,
      consumptionPer100Km: true,
    },
  });
  const calculated = recomputeFuelConsumptionSequence(rows);

  await Promise.all(
    calculated
      .filter(
        (row) =>
          row.kmDriven !== row.calculatedKmDriven ||
          row.consumptionPer100Km !== row.calculatedConsumptionPer100Km,
      )
      .map((row) =>
        tx.fuelLog.update({
          where: { id: row.id },
          data: {
            kmDriven: row.calculatedKmDriven,
            consumptionPer100Km: row.calculatedConsumptionPer100Km,
          },
        }),
      ),
  );
};

/** Keeps the vehicle's headline mileage in sync with the highest known reading. */
const bumpVehicleMileage = async (vehicleId: string, odometerKm: number): Promise<void> => {
  await prisma.vehicle.updateMany({
    where: { id: vehicleId, currentMileage: { lt: odometerKm } },
    data: { currentMileage: odometerKm },
  });
};

const toCreateInput = (vehicleId: string, input: FuelLogWriteRequest): FuelLogCreateRequest => ({
  ...input,
  vehicleId,
});

export const listFuelLogs = async (query: ListFuelLogsQuery): Promise<FuelLogDto[]> => {
  if (query.vehicleId) {
    await assertVehicleExists(query.vehicleId);
  }

  const records = await prisma.fuelLog.findMany({
    where: {
      ...(query.vehicleId ? { vehicleId: query.vehicleId } : {}),
      ...(query.supplier
        ? { supplier: { contains: query.supplier, mode: 'insensitive' as const } }
        : {}),
      ...(query.fuelType ? { fuelType: query.fuelType } : {}),
      ...(query.driverId ? { driverId: query.driverId } : {}),
      ...(query.from || query.to
        ? {
            fueledAt: {
              ...(query.from ? { gte: parseDate(query.from) } : {}),
              ...(query.to ? { lte: parseDate(query.to) } : {}),
            },
          }
        : {}),
    },
    include: fuelLogInclude,
    orderBy: [{ fueledAt: query.sortOrder }, { odometerKm: query.sortOrder }],
  });

  return records.map((record: FuelLogRecord) => toFuelLogDto(record));
};

export const getFuelLog = async (fuelLogId: string, vehicleId?: string): Promise<FuelLogDto> => {
  const record = await prisma.fuelLog.findFirst({
    where: { id: fuelLogId, ...(vehicleId ? { vehicleId } : {}) },
    include: fuelLogInclude,
  });

  if (!record) {
    throw notFound('Zapis o točenju nije pronađen.');
  }

  return toFuelLogDto(record);
};

export const createFuelLog = async (
  input: FuelLogCreateRequest,
  previousOdometerOverride?: number | null,
): Promise<FuelLogDto> => {
  await assertVehicleExists(input.vehicleId);
  await assertVehiclesEnabled([input.vehicleId]);
  await assertDriverExists(input.driverId);

  const previousFromDb = await findPreviousOdometerKm(
    input.vehicleId,
    input.fuelType,
    input.odometerKm,
  );
  const previousOdometerKm =
    previousOdometerOverride !== undefined
      ? closestEarlierOdometer(input.odometerKm, [previousFromDb, previousOdometerOverride])
      : previousFromDb;
  const { kmDriven, consumptionPer100Km } = computeFuelLogDerivedFields(
    input.odometerKm,
    previousOdometerKm,
    input.litersFilled,
  );

  const supplierId = await findSupplierIdByName(input.supplier);
  const record = await financeWrite(async (tx) => {
    if (input.cost !== null)
      await assertAfterOpeningCutover(tx, {
        supplierId,
        occurredAt: parseDate(input.fueledAt),
        paymentMethod: input.paymentMethod,
      });
    const created = await tx.fuelLog.create({
      data: {
        vehicleId: input.vehicleId,
        fueledAt: parseDate(input.fueledAt),
        location: input.location,
        driverId: input.driverId,
        fuelType: input.fuelType,
        litersFilled: input.litersFilled,
        odometerKm: input.odometerKm,
        cost: input.cost,
        paymentMethod: input.paymentMethod,
        supplier: input.supplier,
        supplierId,
        note: input.note,
        kmDriven,
        consumptionPer100Km,
      },
      include: fuelLogInclude,
    });

    await postOperationalExpense(
      {
        sourceType: 'FUEL_LOG',
        sourceId: created.id,
        category: 'FUEL',
        amount: input.cost,
        paymentMethod: input.paymentMethod,
        occurredAt: input.fueledAt,
        vehicleId: input.vehicleId,
        driverId: input.driverId,
        supplier: input.supplier,
        note: expenseNote(input),
      },
      tx,
    );
    await refreshFuelConsumptionSequence(tx, input.vehicleId, input.fuelType);
    return created;
  });

  await bumpVehicleMileage(input.vehicleId, input.odometerKm);

  logger.info('Fuel log created', {
    vehicleId: input.vehicleId,
    fuelLogId: record.id,
    fuelType: record.fuelType,
  });

  return toFuelLogDto(record);
};

export const createFuelLogsBulk = async (input: FuelLogBulkWriteRequest): Promise<FuelLogDto[]> => {
  const vehicleIds = [...new Set(input.rows.map((row) => row.vehicleId))];
  const vehicles = await prisma.vehicle.findMany({
    where: { id: { in: vehicleIds } },
    select: { id: true },
  });

  if (vehicles.length !== vehicleIds.length) {
    throw badRequest('Jedno ili više vozila ne postoji.');
  }

  await assertVehiclesEnabled(vehicleIds);

  const created: FuelLogDto[] = [];
  const lastOdometerByVehicleAndFuelType = new Map<string, number>();
  const sortedRows = [...input.rows].sort((left, right) => {
    if (left.vehicleId !== right.vehicleId) {
      return left.vehicleId.localeCompare(right.vehicleId);
    }

    return left.odometerKm - right.odometerKm;
  });

  for (const row of sortedRows) {
    const fuelType = row.fuelType ?? input.fuelType;
    const sequenceKey = `${row.vehicleId}:${fuelType}`;
    const dto = await createFuelLog(
      {
        vehicleId: row.vehicleId,
        fueledAt: input.fueledAt,
        location: input.location,
        supplier: input.supplier,
        driverId: row.driverId,
        fuelType,
        litersFilled: row.litersFilled,
        odometerKm: row.odometerKm,
        cost: row.cost,
        paymentMethod: row.paymentMethod,
        note: row.note,
      },
      lastOdometerByVehicleAndFuelType.get(sequenceKey) ?? null,
    );

    lastOdometerByVehicleAndFuelType.set(sequenceKey, row.odometerKm);
    created.push(dto);
  }

  return created;
};

export const updateFuelLog = async (
  fuelLogId: string,
  input: FuelLogCreateRequest,
): Promise<FuelLogDto> => {
  const existing = await prisma.fuelLog.findFirst({
    where: { id: fuelLogId },
    include: { driverReportExpense: { select: { id: true } } },
  });

  if (!existing) {
    throw notFound('Zapis o točenju nije pronađen.');
  }

  // The driver's trip report already booked this cost; owing it to the station as well put it on
  // the supplier card a second time, next to the station's monthly invoice.
  if (existing.driverReportExpense && input.paymentMethod === 'ACCOUNT') {
    throw badRequest(
      'Ovo sipanje je uneo vozač i trošak je već knjižen na vožnji. Ne može se voditi i kao dug pumpi „na račun”.',
    );
  }

  await assertVehicleExists(input.vehicleId);
  await assertVehiclesEnabled([input.vehicleId], [existing.vehicleId]);
  await assertDriverExists(input.driverId);

  const previousOdometerKm = await findPreviousOdometerKm(
    input.vehicleId,
    input.fuelType,
    input.odometerKm,
    fuelLogId,
  );
  const { kmDriven, consumptionPer100Km } = computeFuelLogDerivedFields(
    input.odometerKm,
    previousOdometerKm,
    input.litersFilled,
  );

  const supplierId = await findSupplierIdByName(input.supplier);
  const record = await financeWrite(async (tx) => {
    if (input.cost !== null)
      await assertAfterOpeningCutover(tx, {
        supplierId,
        occurredAt: parseDate(input.fueledAt),
        paymentMethod: input.paymentMethod,
      });
    const updated = await tx.fuelLog.update({
      where: { id: fuelLogId },
      data: {
        vehicleId: input.vehicleId,
        fueledAt: parseDate(input.fueledAt),
        location: input.location,
        driverId: input.driverId,
        fuelType: input.fuelType,
        litersFilled: input.litersFilled,
        odometerKm: input.odometerKm,
        cost: input.cost,
        paymentMethod: input.paymentMethod,
        supplier: input.supplier,
        supplierId,
        note: input.note,
        kmDriven,
        consumptionPer100Km,
      },
      include: fuelLogInclude,
    });

    await postOperationalExpense(
      {
        sourceType: 'FUEL_LOG',
        sourceId: updated.id,
        category: 'FUEL',
        amount: input.cost,
        paymentMethod: input.paymentMethod,
        occurredAt: input.fueledAt,
        vehicleId: input.vehicleId,
        driverId: input.driverId,
        supplier: input.supplier,
        note: expenseNote(input),
      },
      tx,
    );
    const affectedSequences = new Map<string, { vehicleId: string; fuelType: FuelLogFuelType }>([
      [
        `${existing.vehicleId}:${existing.fuelType}`,
        { vehicleId: existing.vehicleId, fuelType: existing.fuelType },
      ],
      [
        `${input.vehicleId}:${input.fuelType}`,
        { vehicleId: input.vehicleId, fuelType: input.fuelType },
      ],
    ]);
    for (const sequence of affectedSequences.values()) {
      await refreshFuelConsumptionSequence(tx, sequence.vehicleId, sequence.fuelType);
    }
    return updated;
  });

  await bumpVehicleMileage(input.vehicleId, input.odometerKm);

  logger.info('Fuel log updated', { vehicleId: input.vehicleId, fuelLogId });

  return toFuelLogDto(record);
};

export const deleteFuelLog = async (fuelLogId: string): Promise<DeleteFuelLogResult> => {
  const existing = await prisma.fuelLog.findFirst({ where: { id: fuelLogId } });

  if (!existing) {
    throw notFound('Zapis o točenju nije pronađen.');
  }

  await financeWrite(async (tx) => {
    await deleteOperationalPosting('FUEL_LOG', fuelLogId, undefined, tx);
    await unlinkSupplierInvoiceSource(tx, 'FUEL_LOG', fuelLogId);
    await tx.fuelLog.delete({ where: { id: fuelLogId } });
    await refreshFuelConsumptionSequence(tx, existing.vehicleId, existing.fuelType);
  });
  logger.info('Fuel log deleted', { vehicleId: existing.vehicleId, fuelLogId });

  return { id: fuelLogId, deleted: true };
};

export const listFuelSuppliers = async (): Promise<FuelLogSuppliersDto> => {
  const [registeredSuppliers, rows] = await Promise.all([
    listSupplierNames(),
    prisma.fuelLog.findMany({
      where: { supplier: { not: '' } },
      distinct: ['supplier'],
      select: { supplier: true },
      orderBy: { supplier: 'asc' },
    }),
  ]);

  return {
    suppliers: mergeFuelSuppliers([...registeredSuppliers, ...rows.map((row) => row.supplier)]),
  };
};

export const getFuelConsumption = async (
  query: FuelConsumptionQuery,
): Promise<FuelConsumptionHistoryDto> => {
  const items = await listFuelLogs({
    vehicleId: query.vehicleId,
    from: query.from,
    to: query.to,
    sortOrder: 'asc',
  });

  return {
    vehicleId: query.vehicleId,
    from: query.from ?? null,
    to: query.to ?? null,
    items,
    diesel: summarizeFuelLogs(items.filter((item) => item.fuelType === 'DIESEL')),
    adblue: summarizeFuelLogs(items.filter((item) => item.fuelType === 'ADBLUE')),
  };
};

export const createVehicleFuelLog = async (
  vehicleId: string,
  input: FuelLogWriteRequest,
): Promise<FuelLogDto> => createFuelLog(toCreateInput(vehicleId, input));

export const updateVehicleFuelLog = async (
  vehicleId: string,
  fuelLogId: string,
  input: FuelLogWriteRequest,
): Promise<FuelLogDto> => {
  const existing = await prisma.fuelLog.findFirst({ where: { id: fuelLogId, vehicleId } });

  if (!existing) {
    throw notFound('Zapis o točenju nije pronađen.');
  }

  return updateFuelLog(fuelLogId, toCreateInput(vehicleId, input));
};

export const deleteVehicleFuelLog = async (
  vehicleId: string,
  fuelLogId: string,
): Promise<DeleteFuelLogResult> => {
  const existing = await prisma.fuelLog.findFirst({ where: { id: fuelLogId, vehicleId } });

  if (!existing) {
    throw notFound('Zapis o točenju nije pronađen.');
  }

  return deleteFuelLog(fuelLogId);
};
