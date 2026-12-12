import {
  computeTripSettlement,
  tripClientDisplayName,
  tripRouteLabel,
  type DeleteTripExpenseResult,
  type TripDto,
  type TripExpenseDto,
  type TripExpenseCategory,
  type TripExpensePaymentMethod,
  type TripExpenseWriteRequest,
  type TripSettlementDto,
  type TripSettlementWriteRequest,
} from '@rental-admin/shared';

import { prisma, type TransactionClient } from '../config/prisma';
import { badRequest, notFound } from '../utils/app-error';
import { financeWrite } from '../utils/finance-write';
import { logger } from '../utils/logger';
import { toTripDto } from '../utils/trip-mapper';
import { toTripExpenseDto, type TripExpenseRecord } from '../utils/trip-expense-mapper';
import { assertUploadedFile, deleteAttachedFile } from './file-attachment.service';
import { deleteOperationalPosting, postOperationalExpense } from './finance-posting.service';
import {
  assertDriversExist,
  parseDate,
  syncTripDrivers,
  syncTripRevenue,
  tripInclude,
} from './trip.service';
import { lastKnownOdometerKm, odometerFloorIssues } from './driver-portal.service';
import { applyTripVehicleKm } from './trip-vehicle-km.service';

const expenseInclude = {
  file: true,
  paymentCard: { select: { id: true, name: true } },
  tripDriver: {
    select: { driver: { select: { id: true, firstName: true, lastName: true } } },
  },
} as const;

const tripExpenseCategory = (category: TripExpenseCategory) => {
  if (category === 'FUEL') return 'FUEL' as const;
  if (category === 'ROADSIDE_REPAIR') return 'PARTS' as const;
  if (category === 'PER_DIEM') return 'SALARY' as const;
  return 'OTHER' as const;
};

const tripExpensePaymentMethod = (paymentMethod: TripExpensePaymentMethod) =>
  paymentMethod === 'CASH' ? ('CASH' as const) : ('ACCOUNT' as const);

const resolveTripDriverId = async (
  tx: TransactionClient,
  tripId: string,
  input: Pick<TripExpenseWriteRequest, 'driverId' | 'paymentMethod'>,
): Promise<string | null> => {
  if (!input.driverId) return null;

  const assignment = await tx.tripDriver.findUnique({
    where: { tripId_driverId: { tripId, driverId: input.driverId } },
    select: { id: true, advanceAmount: true, advanceStatus: true },
  });

  if (!assignment) {
    throw badRequest('Izabrani vozač nije raspoređen na ovu vožnju.');
  }

  if (
    input.paymentMethod !== 'CASH' ||
    assignment.advanceStatus === 'DRAFT' ||
    (assignment.advanceAmount ?? 0) <= 0
  ) {
    throw badRequest('Trošak može da se veže samo za isplaćenu akontaciju vozača.');
  }

  return assignment.id;
};

const postTripExpense = async (
  tx: TransactionClient,
  expense: {
    id: string;
    category: TripExpenseCategory;
    amount: number;
    paymentMethod: TripExpensePaymentMethod;
    note: string | null;
    tripDriver: { driver: { id: string } } | null;
  },
  trip: TripDto,
): Promise<void> => {
  await postOperationalExpense(
    {
      sourceType: 'TRIP_EXPENSE',
      sourceId: expense.id,
      category: tripExpenseCategory(expense.category),
      amount: expense.amount,
      paymentMethod: tripExpensePaymentMethod(expense.paymentMethod),
      occurredAt: trip.departureDate,
      vehicleId: trip.vehicles[0]?.id ?? null,
      driverId: expense.tripDriver?.driver.id ?? null,
      partner: tripClientDisplayName(trip) || null,
      route: tripRouteLabel(trip),
      note: expense.note ?? `Trošak vožnje — ${trip.referenceNumber ?? tripRouteLabel(trip)}`,
    },
    tx,
  );
};

const loadTrip = async (tripId: string) => {
  const record = await prisma.trip.findUnique({ where: { id: tripId }, include: tripInclude });

  if (!record) {
    throw notFound('Vožnja nije pronađena.');
  }

  return record;
};

const loadExpense = async (tripId: string, expenseId: string): Promise<TripExpenseRecord> => {
  const record = await prisma.tripExpense.findFirst({
    where: { id: expenseId, tripId },
    include: expenseInclude,
  });

  if (!record) {
    throw notFound('Trošak nije pronađen.');
  }

  return record;
};

/**
 * Posts only an actually paid RSD per-diem. A planned/approved entitlement is
 * not cash movement and therefore never appears in Finance. Travel advances
 * remain marked as advances, so they do not reduce the trip result or P&L.
 * Keyed by the TripDriver assignment's own id, not the driver's id, so two
 * trips with the same driver never collide.
 */
export const syncTripDriverPayouts = async (tripId: string): Promise<void> => {
  const trip = toTripDto(await loadTrip(tripId));
  const assignments = await prisma.tripDriver.findMany({
    where: { tripId },
    include: { driver: { select: { firstName: true, lastName: true } } },
  });

  for (const assignment of assignments) {
    const driverName = `${assignment.driver.firstName} ${assignment.driver.lastName}`;
    const label = trip.referenceNumber ?? tripRouteLabel(trip);
    const shared = {
      occurredAt: trip.departureDate,
      vehicleId: trip.vehicles[0]?.id ?? null,
      driverId: assignment.driverId,
      partner: tripClientDisplayName(trip) || null,
      route: tripRouteLabel(trip),
    };

    await postOperationalExpense({
      ...shared,
      sourceType: 'TRIP_DRIVER_PER_DIEM',
      sourceId: assignment.id,
      category: 'SALARY',
      amount: assignment.perDiemStatus === 'PAID' ? assignment.perDiemPaidAmount : null,
      paymentMethod: assignment.perDiemStatus === 'PAID' ? 'CASH' : null,
      occurredAt: assignment.perDiemPaidAt?.toISOString().slice(0, 10) ?? trip.departureDate,
      note: `Dnevnica — ${driverName} (${label})`,
    });

    await postOperationalExpense({
      ...shared,
      sourceType: 'TRIP_DRIVER_ADVANCE',
      sourceId: assignment.id,
      category: 'OTHER',
      amount: assignment.advanceStatus === 'DRAFT' ? null : assignment.advanceAmount,
      paymentMethod: assignment.advanceStatus === 'DRAFT' ? null : 'CASH',
      occurredAt: assignment.advancePaidAt?.toISOString().slice(0, 10) ?? trip.departureDate,
      advanceType: 'DRIVER_ADVANCE',
      status: assignment.advanceStatus === 'SETTLED' ? 'SETTLED' : 'OPEN',
      note: `Akontacija za putne troškove — ${driverName} (${label})`,
    });
  }
};

const assertCarrierExists = async (carrierId: string | null): Promise<void> => {
  if (!carrierId) {
    return;
  }

  const partner = await prisma.partner.findUnique({
    where: { id: carrierId },
    select: { id: true },
  });

  if (!partner) {
    throw badRequest('Izabrani prevoznik ne postoji.');
  }
};

export const listTripExpenses = async (tripId: string): Promise<TripExpenseDto[]> => {
  await loadTrip(tripId);

  const records = await prisma.tripExpense.findMany({
    where: { tripId },
    include: expenseInclude,
    orderBy: { createdAt: 'asc' },
  });

  return records.map((record: TripExpenseRecord) => toTripExpenseDto(record));
};

/** A card is kept only for a company-card payment, and only one this firm has. */
export const resolvePaymentCardId = async (
  input: {
    paymentMethod: TripExpensePaymentMethod;
    paymentCardId: string | null;
  },
  tx: TransactionClient = prisma,
): Promise<string | null> => {
  if (input.paymentMethod !== 'COMPANY_CARD' || !input.paymentCardId) {
    return null;
  }

  const card = await tx.paymentCard.findFirst({
    where: { id: input.paymentCardId },
    select: { id: true },
  });

  if (!card) {
    throw badRequest('Izabrana kartica nije pronađena.');
  }

  return card.id;
};

export const createTripExpense = async (
  tripId: string,
  input: TripExpenseWriteRequest,
): Promise<TripExpenseDto> => {
  await assertUploadedFile(input.fileId);
  const trip = toTripDto(await loadTrip(tripId));

  const record = await financeWrite(async (tx) => {
    const created = await tx.tripExpense.create({
      data: {
        tripId,
        tripDriverId: await resolveTripDriverId(tx, tripId, input),
        category: input.category,
        amount: input.amount,
        paymentMethod: input.paymentMethod,
        paymentCardId: await resolvePaymentCardId(input, tx),
        note: input.note,
        fileId: input.fileId,
      },
      include: expenseInclude,
    });

    await postTripExpense(tx, created, trip);
    return created;
  });

  logger.info('Trip expense created', { tripId, expenseId: record.id });

  return toTripExpenseDto(record);
};

export const updateTripExpense = async (
  tripId: string,
  expenseId: string,
  input: TripExpenseWriteRequest,
): Promise<TripExpenseDto> => {
  const existing = await loadExpense(tripId, expenseId);
  await assertUploadedFile(input.fileId);
  const trip = toTripDto(await loadTrip(tripId));

  const record = await financeWrite(async (tx) => {
    const updated = await tx.tripExpense.update({
      where: { id: expenseId },
      data: {
        tripDriverId: await resolveTripDriverId(tx, tripId, input),
        category: input.category,
        amount: input.amount,
        paymentMethod: input.paymentMethod,
        paymentCardId: await resolvePaymentCardId(input, tx),
        note: input.note,
        fileId: input.fileId,
      },
      include: expenseInclude,
    });

    await postTripExpense(tx, updated, trip);
    return updated;
  });

  if (existing.fileId && existing.fileId !== input.fileId) {
    await deleteAttachedFile(existing.fileId);
  }

  logger.info('Trip expense updated', { tripId, expenseId });

  return toTripExpenseDto(record);
};

export const deleteTripExpense = async (
  tripId: string,
  expenseId: string,
): Promise<DeleteTripExpenseResult> => {
  const existing = await loadExpense(tripId, expenseId);

  await financeWrite(async (tx) => {
    await deleteOperationalPosting('TRIP_EXPENSE', expenseId, undefined, tx);
    // An expense a driver reported and the office accepted counts as rejected once deleted.
    await tx.driverTripReportExpense.updateMany({
      where: { tripExpenseId: expenseId },
      data: {
        status: 'REJECTED',
        tripExpenseId: null,
        rejectionReason: 'Trošak je obrisan u kancelariji.',
      },
    });
    await tx.tripExpense.delete({ where: { id: expenseId } });
  });
  await deleteAttachedFile(existing.fileId);
  logger.info('Trip expense deleted', { tripId, expenseId });

  return { id: expenseId, deleted: true };
};

/** For each vehicle on the trip, the odometer it already showed before the trip's day. */
const loadVehicleMinKm = async (
  trip: Pick<TripDto, 'id' | 'departureDate' | 'vehicles'>,
): Promise<Record<string, number | null>> =>
  Object.fromEntries(
    await Promise.all(
      trip.vehicles.map(
        async (vehicle) =>
          [
            vehicle.id,
            await lastKnownOdometerKm(
              vehicle.id,
              trip.id,
              new Date(`${trip.departureDate}T00:00:00.000Z`),
              false,
            ),
          ] as const,
      ),
    ),
  );

export const getTripSettlement = async (tripId: string): Promise<TripSettlementDto> => {
  const trip = toTripDto(await loadTrip(tripId));
  const expenses = await listTripExpenses(tripId);
  const totals = computeTripSettlement({
    price: trip.price,
    expenses,
    drivers: trip.drivers,
  });

  return {
    tripId,
    paymentMethod: trip.paymentMethod,
    paidAt: trip.paidAt,
    startKm: trip.startKm,
    endKm: trip.endKm,
    fuelLiters: trip.fuelLiters,
    vehicles: trip.vehicles,
    vehicleMinKm: await loadVehicleMinKm(trip),
    carrierId: trip.carrierId,
    carrier: trip.carrier,
    revenue: totals.revenue,
    expenses,
    expensesTotal: totals.expensesTotal,
    byCategory: totals.byCategory,
    drivers: trip.drivers,
    perDiemTotal: totals.perDiemTotal,
    foreignPerDiemTotal: totals.foreignPerDiemTotal,
    perDiemPaidTotal: totals.perDiemPaidTotal,
    advanceTotal: totals.advanceTotal,
    netResult: totals.netResult,
  };
};

export const updateTripSettlement = async (
  tripId: string,
  input: TripSettlementWriteRequest,
): Promise<TripSettlementDto> => {
  const current = toTripDto(await loadTrip(tripId));
  await assertCarrierExists(input.carrierId);

  const drivers = input.drivers;

  if (drivers) {
    await assertDriversExist(drivers.map((driver) => driver.driverId));

    await prisma.$transaction(async (tx) => {
      await syncTripDrivers(
        tx,
        tripId,
        drivers.map((driver) => driver.driverId),
      );

      const previousAdvance = new Map(
        current.drivers.map((driver) => [driver.id, driver.advanceAmount]),
      );

      for (const driver of drivers) {
        // A changed advance has to be accepted by the driver again.
        const advanceChanged =
          (previousAdvance.get(driver.driverId) ?? null) !== (driver.advanceAmount ?? null);

        await tx.tripDriver.update({
          where: { tripId_driverId: { tripId, driverId: driver.driverId } },
          data: {
            perDiemAmount: driver.perDiemAmount,
            perDiemCurrency: driver.perDiemCurrency,
            perDiemStatus: driver.perDiemStatus,
            perDiemPaidAmount: driver.perDiemStatus === 'PAID' ? driver.perDiemPaidAmount : null,
            perDiemPaidAt:
              driver.perDiemStatus === 'PAID' && driver.perDiemPaidAt
                ? parseDate(driver.perDiemPaidAt)
                : null,
            advanceAmount: driver.advanceAmount,
            advanceStatus: driver.advanceStatus,
            advancePaidAt:
              driver.advanceStatus !== 'DRAFT' && driver.advancePaidAt
                ? parseDate(driver.advancePaidAt)
                : null,
            ...(advanceChanged ? { advanceAcceptedAt: null } : {}),
          },
        });
      }
    });
  }

  // A trip with vehicles keeps odometer readings per vehicle; the trip-level
  // fields are only written directly for a trip that has no vehicle yet.
  const vehicleKm = input.vehicleKm && input.vehicleKm.length > 0 ? input.vehicleKm : null;

  if (vehicleKm) {
    // Same rule as the driver portal: the odometer never goes under what the vehicle showed before.
    const plates = new Map(current.vehicles.map((vehicle) => [vehicle.id, vehicle.licensePlate]));
    const minKm = new Map(Object.entries(await loadVehicleMinKm(current)));
    const [floorIssue] = odometerFloorIssues(vehicleKm, plates, minKm);

    if (floorIssue) {
      throw badRequest(floorIssue);
    }
  }
  const distanceKm =
    !vehicleKm && input.startKm !== null && input.endKm !== null
      ? Math.round((input.endKm - input.startKm) * 10) / 10
      : undefined;

  const record = await prisma.$transaction(async (tx) => {
    await tx.trip.update({
      where: { id: tripId },
      data: {
        ...(current.paymentMethod === 'CASH'
          ? {}
          : { paidAt: input.paidAt ? parseDate(input.paidAt) : null }),
        carrierId: input.carrierId,
        ...(vehicleKm ? {} : { startKm: input.startKm, endKm: input.endKm }),
        fuelLiters: input.fuelLiters,
        ...(distanceKm !== undefined ? { distanceKm } : {}),
      },
    });

    if (vehicleKm) {
      await applyTripVehicleKm(tripId, vehicleKm, 'ADMIN', tx);
    }

    return tx.trip.findUniqueOrThrow({ where: { id: tripId }, include: tripInclude });
  });

  await syncTripRevenue(toTripDto(record));
  await syncTripDriverPayouts(tripId);

  logger.info('Trip settlement updated', { tripId });

  return getTripSettlement(tripId);
};
