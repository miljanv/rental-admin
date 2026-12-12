import {
  canRecordFuelLog,
  DRIVER_PORTAL_DAYS_BACK,
  driverReportExpenseOriginalSchema,
  TRIP_EXPENSE_PAYMENT_METHOD_LABELS,
  tripClientDisplayName,
  tripVehicleDistanceKm,
  type AcceptDriverReportRequest,
  type DriverReportAdminDto,
  type DriverReportExpenseOriginalDto,
  type DriverReportMissingDto,
  type DriverReportPendingCountDto,
  type DriverReportExpenseStatus,
  type DriverReportStatus,
  type ListDriverReportsQuery,
  type PaginationMeta,
  type ReturnDriverReportRequest,
} from '@rental-admin/shared';

import { prisma } from '../config/prisma';
import { badRequest, conflict, notFound } from '../utils/app-error';
import { buildPaginationMeta } from '../utils/api-response';
import { logger } from '../utils/logger';
import { getTenantContext } from '../utils/tenant-context';
import { recordAuditEvent } from './audit.service';
import { addDays, parseBorderCrossings, portalTodayIso } from './driver-portal.service';
import { createFuelLog } from './fuel-log.service';
import { createTripExpense } from './trip-expense.service';

const reportInclude = {
  driver: { select: { id: true, firstName: true, lastName: true } },
  reviewedBy: { select: { id: true, username: true } },
  trip: {
    select: {
      id: true,
      departureDate: true,
      returnDate: true,
      origin: true,
      destination: true,
      clientName: true,
      partner: {
        select: { id: true, type: true, companyName: true, firstName: true, lastName: true },
      },
      vehicles: {
        select: {
          vehicleId: true,
          kmSource: true,
          vehicle: { select: { licensePlate: true } },
        },
      },
    },
  },
  vehicles: {
    select: {
      vehicleId: true,
      garageStartKm: true,
      startKm: true,
      endKm: true,
      garageEndKm: true,
    },
  },
  expenses: {
    orderBy: { createdAt: 'asc' as const },
    include: {
      file: { select: { id: true, originalName: true, mimeType: true } },
      paymentCard: { select: { id: true, name: true } },
    },
  },
} as const;

type ReportRecord = NonNullable<
  Awaited<ReturnType<typeof prisma.driverTripReport.findFirst<{ include: typeof reportInclude }>>>
>;

const toIsoDate = (value: Date): string => value.toISOString().slice(0, 10);

/** `originalValues` is free JSON in the database; anything that is not our snapshot reads as none. */
const readOriginalExpense = (value: unknown): DriverReportExpenseOriginalDto | null => {
  const parsed = driverReportExpenseOriginalSchema.safeParse(value);

  return parsed.success ? parsed.data : null;
};

export const toDriverReportAdminDto = (record: ReportRecord): DriverReportAdminDto => {
  const plates = new Map(
    record.trip.vehicles.map((row) => [row.vehicleId, row.vehicle.licensePlate]),
  );
  const sources = new Map(record.trip.vehicles.map((row) => [row.vehicleId, row.kmSource]));
  const pending = record.expenses.filter((expense) => expense.status === 'PENDING');
  const clientName = tripClientDisplayName({
    partner: record.trip.partner,
    clientName: record.trip.clientName,
  });

  return {
    id: record.id,
    status: record.status,
    note: record.note,
    adminComment: record.adminComment,
    submittedAt: record.submittedAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    reviewedAt: record.reviewedAt?.toISOString() ?? null,
    reviewedBy: record.reviewedBy,
    startedAt: record.startedAt,
    finishedAt: record.finishedAt,
    borderCrossings: parseBorderCrossings(record.borderCrossings),
    driver: record.driver,
    trip: {
      id: record.trip.id,
      departureDate: toIsoDate(record.trip.departureDate),
      returnDate: record.trip.returnDate ? toIsoDate(record.trip.returnDate) : null,
      origin: record.trip.origin,
      destination: record.trip.destination,
      clientName: clientName || null,
    },
    vehicles: record.vehicles.map((row) => ({
      vehicleId: row.vehicleId,
      licensePlate: plates.get(row.vehicleId) ?? '—',
      garageStartKm: row.garageStartKm,
      startKm: row.startKm,
      endKm: row.endKm,
      garageEndKm: row.garageEndKm,
      distanceKm: tripVehicleDistanceKm(row.startKm, row.endKm),
      garageDistanceKm: tripVehicleDistanceKm(row.garageStartKm, row.garageEndKm),
      currentKmSource: sources.get(row.vehicleId) ?? null,
    })),
    expenses: record.expenses.map((expense) => ({
      id: expense.id,
      category: expense.category,
      amount: expense.amount,
      paymentMethod: expense.paymentMethod,
      paymentCard: expense.paymentCard,
      note: expense.note,
      status: expense.status,
      rejectionReason: expense.rejectionReason,
      file: expense.file,
      tripExpenseId: expense.tripExpenseId,
      vehicleId: expense.vehicleId,
      fuelLiters: expense.fuelLiters,
      fuelType: expense.fuelType,
      fuelOdometerKm: expense.fuelOdometerKm,
      fuelStation: expense.fuelStation,
      fuelLogId: expense.fuelLogId,
      original: readOriginalExpense(expense.originalValues),
    })),
    pendingCount: pending.length,
    pendingTotal: Math.round(pending.reduce((sum, expense) => sum + expense.amount, 0) * 100) / 100,
  };
};

export const listDriverReports = async (
  query: ListDriverReportsQuery,
): Promise<{ reports: DriverReportAdminDto[]; pagination: PaginationMeta }> => {
  const where = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.driverId ? { driverId: query.driverId } : {}),
    ...(query.tripId ? { tripId: query.tripId } : {}),
    ...(query.from || query.to
      ? {
          trip: {
            departureDate: {
              ...(query.from ? { gte: new Date(`${query.from}T00:00:00.000Z`) } : {}),
              ...(query.to ? { lte: new Date(`${query.to}T00:00:00.000Z`) } : {}),
            },
          },
        }
      : {}),
  };

  const [total, records] = await Promise.all([
    prisma.driverTripReport.count({ where }),
    prisma.driverTripReport.findMany({
      where,
      include: reportInclude,
      orderBy: { submittedAt: 'desc' },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
  ]);

  return {
    reports: records.map(toDriverReportAdminDto),
    pagination: buildPaginationMeta({ page: query.page, limit: query.limit, total }),
  };
};

const loadReport = async (id: string): Promise<ReportRecord> => {
  const record = await prisma.driverTripReport.findFirst({ where: { id }, include: reportInclude });

  if (!record) {
    throw notFound('Unos vozača nije pronađen.');
  }

  return record;
};

export const getDriverReport = async (id: string): Promise<DriverReportAdminDto> =>
  toDriverReportAdminDto(await loadReport(id));

/**
 * Records an accepted fuel expense in the fuel log as well, for consumption.
 * The money is already booked through the trip expense, so the fuel log entry
 * carries no cost. A failure here is logged and does not undo the acceptance.
 * Returns 1 when an entry was created.
 */
const recordFuelLog = async (
  report: ReportRecord,
  expense: ReportRecord['expenses'][number],
): Promise<number> => {
  if (!expense.vehicleId || expense.fuelLiters === null || expense.fuelOdometerKm === null) {
    return 0;
  }

  try {
    const fuelLog = await createFuelLog({
      vehicleId: expense.vehicleId,
      fueledAt: toIsoDate(report.trip.departureDate),
      location: expense.fuelStation ?? '',
      driverId: report.driverId,
      fuelType: expense.fuelType ?? 'DIESEL',
      litersFilled: expense.fuelLiters,
      odometerKm: expense.fuelOdometerKm,
      cost: null,
      paymentMethod: null,
      supplier: expense.fuelStation ?? 'Pumpa (unos vozača)',
      note: 'Iz unosa vozača; trošak je knjižen na vožnji.',
    });

    await prisma.driverTripReportExpense.update({
      where: { id: expense.id },
      data: { fuelLogId: fuelLog.id },
    });

    return 1;
  } catch (error) {
    logger.error('Fuel log from a driver report not recorded', error, {
      reportId: report.id,
      expenseId: expense.id,
    });

    return 0;
  }
};

export const countPendingDriverReports = async (): Promise<DriverReportPendingCountDto> => ({
  count: await prisma.driverTripReport.count({ where: { status: 'SUBMITTED' } }),
});

/**
 * Finished trips of the last week where an assigned driver has a portal link
 * but sent nothing yet, so the office knows whom to call.
 */
export const listMissingDriverReports = async (
  now: Date = new Date(),
): Promise<DriverReportMissingDto[]> => {
  const today = portalTodayIso(now);
  const rows = await prisma.tripDriver.findMany({
    where: {
      driver: { accessTokens: { some: { revokedAt: null } } },
      trip: {
        status: { notIn: ['CANCELLED', 'FREE'] },
        departureDate: {
          gte: new Date(`${addDays(today, -DRIVER_PORTAL_DAYS_BACK)}T00:00:00.000Z`),
          lte: new Date(`${addDays(today, -1)}T00:00:00.000Z`),
        },
      },
    },
    orderBy: { trip: { departureDate: 'desc' } },
    select: {
      driver: { select: { id: true, firstName: true, lastName: true } },
      trip: {
        select: {
          id: true,
          departureDate: true,
          returnDate: true,
          origin: true,
          destination: true,
          driverReports: { select: { driverId: true } },
        },
      },
    },
  });

  return rows
    .filter(
      (row) =>
        toIsoDate(row.trip.returnDate ?? row.trip.departureDate) < today &&
        !row.trip.driverReports.some((report) => report.driverId === row.driver.id),
    )
    .map((row) => ({
      tripId: row.trip.id,
      departureDate: toIsoDate(row.trip.departureDate),
      origin: row.trip.origin,
      destination: row.trip.destination,
      driver: row.driver,
    }));
};

/** Status of a report from the state of its expenses after the office handled some. */
export const reviewedReportStatus = (
  statuses: ReadonlyArray<DriverReportExpenseStatus>,
): DriverReportStatus => {
  if (statuses.includes('PENDING')) {
    return 'SUBMITTED';
  }

  return statuses.includes('REJECTED') ? 'PARTIALLY_ACCEPTED' : 'ACCEPTED';
};

type ReportExpense = ReportRecord['expenses'][number];
type AcceptDecision = AcceptDriverReportRequest['expenses'][number];

const CORRECTABLE_FIELDS = [
  'category',
  'amount',
  'paymentMethod',
  'paymentCardId',
  'note',
  'vehicleId',
  'fuelLiters',
  'fuelType',
  'fuelOdometerKm',
  'fuelStation',
] as const;

type ExpenseValues = Pick<ReportExpense, (typeof CORRECTABLE_FIELDS)[number]>;

const keep = <T>(next: T | undefined, current: T): T => (next === undefined ? current : next);

/**
 * The expense as it will be accepted: the driver's values with the office's corrections on top. A
 * card only stays with a card payment and fill-up details only with a fuel expense.
 */
export const correctedExpense = (
  expense: ReportExpense,
  decision: AcceptDecision,
): ExpenseValues => {
  const category = decision.category ?? expense.category;
  const paymentMethod = decision.paymentMethod ?? expense.paymentMethod;
  const isFuel = category === 'FUEL';

  return {
    category,
    amount: decision.amount ?? expense.amount,
    paymentMethod,
    paymentCardId:
      paymentMethod === 'COMPANY_CARD' ? keep(decision.paymentCardId, expense.paymentCardId) : null,
    note: keep(decision.note, expense.note) || null,
    vehicleId: isFuel ? keep(decision.vehicleId, expense.vehicleId) : null,
    fuelLiters: isFuel ? keep(decision.fuelLiters, expense.fuelLiters) : null,
    fuelType: isFuel ? keep(decision.fuelType, expense.fuelType) : null,
    fuelOdometerKm: isFuel ? keep(decision.fuelOdometerKm, expense.fuelOdometerKm) : null,
    fuelStation: isFuel ? keep(decision.fuelStation, expense.fuelStation) || null : null,
  };
};

/** Only what the office changed, so an untouched expense is written exactly as before. */
const expenseChanges = (expense: ReportExpense, next: ExpenseValues): Partial<ExpenseValues> =>
  Object.fromEntries(
    CORRECTABLE_FIELDS.filter((field) => expense[field] !== next[field]).map((field) => [
      field,
      next[field],
    ]),
  );

const originalExpense = (
  report: ReportRecord,
  expense: ReportExpense,
): DriverReportExpenseOriginalDto => ({
  category: expense.category,
  amount: expense.amount,
  payment:
    expense.paymentMethod === 'COMPANY_CARD'
      ? (expense.paymentCard?.name ?? TRIP_EXPENSE_PAYMENT_METHOD_LABELS.COMPANY_CARD)
      : TRIP_EXPENSE_PAYMENT_METHOD_LABELS[expense.paymentMethod],
  note: expense.note,
  licensePlate:
    report.trip.vehicles.find((row) => row.vehicleId === expense.vehicleId)?.vehicle.licensePlate ??
    null,
  fuelLiters: expense.fuelLiters,
  fuelType: expense.fuelType,
  fuelOdometerKm: expense.fuelOdometerKm,
  fuelStation: expense.fuelStation,
});

/**
 * Accepts or rejects the report's expenses one by one. Each accepted row becomes
 * a trip expense (and, through it, a finance row) with the driver's receipt.
 *
 * Already-handled rows that match the same decision are skipped so a retry after
 * a partial save (e.g. the first expense succeeded, the second failed) does not
 * block the remaining PENDING ones. Claim and create run per expense so a failure
 * only releases that claim — earlier successes stay accepted.
 */
export const acceptDriverReport = async (
  id: string,
  input: AcceptDriverReportRequest,
): Promise<DriverReportAdminDto> => {
  const report = await loadReport(id);
  const assignment = await prisma.tripDriver.findUnique({
    where: { tripId_driverId: { tripId: report.tripId, driverId: report.driverId } },
    select: { advanceAmount: true, advanceStatus: true },
  });
  const hasPaidAdvance =
    assignment?.advanceStatus !== 'DRAFT' && (assignment?.advanceAmount ?? 0) > 0;
  const byId = new Map(report.expenses.map((expense) => [expense.id, expense]));

  for (const decision of input.expenses) {
    const expense = byId.get(decision.id);

    if (!expense) {
      throw badRequest('Trošak ne pripada ovom unosu.');
    }

    const alreadyDone =
      (decision.accept && expense.status === 'ACCEPTED' && expense.tripExpenseId !== null) ||
      (!decision.accept && expense.status === 'REJECTED');

    if (expense.status !== 'PENDING' && !alreadyDone) {
      throw conflict('Trošak je već obrađen. Osvežite stranicu.');
    }

    if (!decision.accept || expense.status !== 'PENDING') {
      continue;
    }

    const next = correctedExpense(expense, decision);

    if (decision.addFuelLog && !canRecordFuelLog(next)) {
      throw badRequest('Za upis u evidenciju goriva nedostaju vozilo, litri ili kilometraža.');
    }

    if (next.vehicleId && next.vehicleId !== expense.vehicleId) {
      const vehicle = await prisma.vehicle.findUnique({
        where: { id: next.vehicleId },
        select: { id: true },
      });

      if (!vehicle) {
        throw badRequest('Vozilo nije pronađeno.');
      }
    }

    if (next.paymentCardId && next.paymentCardId !== expense.paymentCardId) {
      const card = await prisma.paymentCard.findUnique({
        where: { id: next.paymentCardId },
        select: { id: true },
      });

      if (!card) {
        throw badRequest('Izabrana kartica nije pronađena.');
      }
    }
  }

  let fuelLogs = 0;
  let acceptedLiters = 0;
  let accepted = 0;
  let rejected = 0;

  for (const decision of input.expenses) {
    const expense = byId.get(decision.id);

    if (!expense) {
      continue;
    }

    if (decision.accept && expense.status === 'ACCEPTED' && expense.tripExpenseId !== null) {
      accepted += 1;
      continue;
    }

    if (!decision.accept && expense.status === 'REJECTED') {
      rejected += 1;
      continue;
    }

    const next = correctedExpense(expense, decision);
    const changes = expenseChanges(expense, next);
    const corrected = Object.keys(changes).length > 0;

    const claimed = await prisma.driverTripReportExpense.updateMany({
      where: { id: decision.id, reportId: id, status: 'PENDING' },
      data: decision.accept
        ? {
            status: 'ACCEPTED',
            ...changes,
            // What the driver sent stays beside the corrected expense.
            ...(corrected && (expense.originalValues ?? null) === null
              ? { originalValues: { ...originalExpense(report, expense) } }
              : {}),
          }
        : { status: 'REJECTED', rejectionReason: decision.rejectionReason ?? null },
    });

    if (claimed.count === 0) {
      throw conflict('Trošak je već obrađen. Osvežite stranicu.');
    }

    if (!decision.accept) {
      rejected += 1;
      continue;
    }

    try {
      const created = await createTripExpense(report.tripId, {
        category: next.category,
        amount: next.amount,
        paymentMethod: next.paymentMethod,
        paymentCardId: next.paymentCardId ?? null,
        driverId: next.paymentMethod === 'CASH' && hasPaidAdvance ? report.driverId : null,
        note: next.note,
        fileId: expense.fileId,
      });

      await prisma.driverTripReportExpense.update({
        where: { id: expense.id },
        data: { tripExpenseId: created.id },
      });

      accepted += 1;

      if (next.category === 'FUEL' && next.fuelLiters !== null) {
        acceptedLiters += next.fuelLiters;
      }

      if (decision.addFuelLog) {
        fuelLogs += await recordFuelLog(report, { ...expense, ...next });
      }
    } catch (error) {
      await prisma.driverTripReportExpense
        .update({
          where: { id: expense.id },
          data: { status: 'PENDING', tripExpenseId: null },
        })
        .catch(() => undefined);
      throw error;
    }
  }

  // Liters from accepted fuel receipts add up in the trip's own fuel figure.
  if (acceptedLiters > 0) {
    const trip = await prisma.trip.findFirst({
      where: { id: report.tripId },
      select: { fuelLiters: true },
    });

    await prisma.trip.update({
      where: { id: report.tripId },
      data: {
        fuelLiters: Math.round(((trip?.fuelLiters ?? 0) + acceptedLiters) * 100) / 100,
      },
    });
  }

  const statuses = await prisma.driverTripReportExpense.findMany({
    where: { reportId: id },
    select: { status: true },
  });

  await prisma.driverTripReport.update({
    where: { id },
    data: {
      status: reviewedReportStatus(statuses.map((row) => row.status)),
      adminComment: input.comment,
      reviewedAt: new Date(),
      reviewedById: getTenantContext()?.userId ?? null,
    },
  });

  logger.info('Driver report reviewed', { reportId: id, accepted, rejected, fuelLogs });
  await recordAuditEvent({
    action: 'DRIVER_REPORT_ACCEPTED',
    entityType: 'Trip',
    entityId: report.tripId,
    metadata: { reportId: id, driverId: report.driverId, accepted, rejected, fuelLogs },
  });

  return getDriverReport(id);
};

/** Sends the report back to the driver with what to fix; pending expenses stay editable. */
export const returnDriverReport = async (
  id: string,
  input: ReturnDriverReportRequest,
): Promise<DriverReportAdminDto> => {
  const report = await loadReport(id);

  await prisma.driverTripReport.update({
    where: { id },
    data: {
      status: 'RETURNED',
      adminComment: input.comment,
      reviewedAt: new Date(),
      reviewedById: getTenantContext()?.userId ?? null,
    },
  });

  logger.info('Driver report returned', { reportId: id });
  await recordAuditEvent({
    action: 'DRIVER_REPORT_RETURNED',
    entityType: 'Trip',
    entityId: report.tripId,
    metadata: { reportId: id, driverId: report.driverId },
  });

  return getDriverReport(id);
};
