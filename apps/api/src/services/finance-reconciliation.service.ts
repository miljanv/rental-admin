import type {
  FinanceDuplicateExpenseLinkRequest,
  FinanceReconciliationDto,
  FinanceReconciliationIssueDto,
  FinanceReconciliationRunRequest,
  FinanceReconciliationRunResult,
  TransactionCategory,
} from '@rental-admin/shared';

import { prisma } from '../config/prisma';
import { badRequest, notFound } from '../utils/app-error';
import type { OperationalPostingInput, OperationalSourceType } from './finance-posting.service';
import { postOperationalExpense } from './finance-posting.service';

const ISSUE_LIMIT = 1_000;
const MONEY_EPSILON = 0.005;
const RECONCILED_SOURCE_TYPES = [
  'FUEL_LOG',
  'MAINTENANCE',
  'INSPECTION',
  'CALIBRATION',
  'SAFETY_EQUIPMENT',
  'TRIP_EXPENSE',
  'TRIP_DRIVER_PER_DIEM',
  'TRIP_DRIVER_ADVANCE',
] as const satisfies readonly OperationalSourceType[];

interface ExpectedPosting {
  input: OperationalPostingInput;
  shouldPost: boolean;
}

const keyOf = (sourceType: string, sourceId: string): string => `${sourceType}:${sourceId}`;
const toIsoDate = (value: Date): string => value.toISOString().slice(0, 10);
const roundMoney = (value: number): number => Math.round(value * 100) / 100;
const sameMoney = (left: number, right: number): boolean =>
  Math.abs(roundMoney(left) - roundMoney(right)) < MONEY_EPSILON;
const normalized = (value: string | null): string =>
  (value ?? '').trim().toLocaleLowerCase('sr-Latn').replace(/\s+/g, ' ');
const sameSupplier = (
  left: { supplierId: string | null; supplier: string },
  right: { supplierId: string | null; supplier: string },
): boolean =>
  left.supplierId && right.supplierId
    ? left.supplierId === right.supplierId
    : normalized(left.supplier) === normalized(right.supplier);

const tripCategory = (category: string): TransactionCategory => {
  if (category === 'FUEL') return 'FUEL';
  if (category === 'ROADSIDE_REPAIR') return 'PARTS';
  if (category === 'PER_DIEM') return 'SALARY';
  return 'OTHER';
};

const makeExpected = (input: OperationalPostingInput): ExpectedPosting => ({
  input,
  shouldPost:
    input.amount !== null &&
    input.amount !== undefined &&
    input.amount > 0 &&
    input.paymentMethod !== null &&
    input.paymentMethod !== undefined,
});

const loadExpectedPostings = async (): Promise<Map<string, ExpectedPosting>> => {
  const [
    fuelLogs,
    maintenance,
    inspections,
    calibrations,
    safetyEquipment,
    tripExpenses,
    tripDrivers,
  ] = await Promise.all([
    prisma.fuelLog.findMany({
      select: {
        id: true,
        cost: true,
        paymentMethod: true,
        fueledAt: true,
        vehicleId: true,
        driverId: true,
        supplier: true,
        note: true,
      },
    }),
    prisma.vehicleMaintenance.findMany({
      select: {
        id: true,
        cost: true,
        paymentMethod: true,
        date: true,
        vehicleId: true,
        supplier: true,
        partName: true,
      },
    }),
    prisma.vehicleInspection.findMany({
      select: { id: true, cost: true, paymentMethod: true, inspectedAt: true, vehicleId: true },
    }),
    prisma.tachographCalibration.findMany({
      select: { id: true, cost: true, paymentMethod: true, calibratedAt: true, vehicleId: true },
    }),
    prisma.vehicleSafetyEquipment.findMany({
      select: {
        id: true,
        type: true,
        cost: true,
        paymentMethod: true,
        checkedAt: true,
        vehicleId: true,
      },
    }),
    prisma.tripExpense.findMany({
      select: {
        id: true,
        category: true,
        amount: true,
        paymentMethod: true,
        note: true,
        tripDriver: { select: { driverId: true } },
        trip: {
          select: {
            departureDate: true,
            origin: true,
            destination: true,
            clientName: true,
            vehicles: { take: 1, orderBy: { createdAt: 'asc' }, select: { vehicleId: true } },
          },
        },
      },
    }),
    prisma.tripDriver.findMany({
      select: {
        id: true,
        driverId: true,
        perDiemPaidAmount: true,
        perDiemPaidAt: true,
        perDiemStatus: true,
        advanceAmount: true,
        advancePaidAt: true,
        advanceStatus: true,
        driver: { select: { firstName: true, lastName: true } },
        trip: {
          select: {
            departureDate: true,
            origin: true,
            destination: true,
            clientName: true,
            referenceNumber: true,
            vehicles: { take: 1, orderBy: { createdAt: 'asc' }, select: { vehicleId: true } },
          },
        },
      },
    }),
  ]);

  const expected = new Map<string, ExpectedPosting>();
  const add = (posting: ExpectedPosting): void => {
    expected.set(keyOf(posting.input.sourceType, posting.input.sourceId), posting);
  };

  for (const row of fuelLogs) {
    add(
      makeExpected({
        sourceType: 'FUEL_LOG',
        sourceId: row.id,
        category: 'FUEL',
        amount: row.cost,
        paymentMethod: row.paymentMethod,
        occurredAt: toIsoDate(row.fueledAt),
        vehicleId: row.vehicleId,
        driverId: row.driverId,
        supplier: row.supplier,
        note: row.note,
      }),
    );
  }

  for (const row of maintenance) {
    add(
      makeExpected({
        sourceType: 'MAINTENANCE',
        sourceId: row.id,
        category: 'PARTS',
        amount: row.cost,
        paymentMethod: row.paymentMethod,
        occurredAt: toIsoDate(row.date),
        vehicleId: row.vehicleId,
        supplier: row.supplier,
        note: `Zamena: ${row.partName}`,
      }),
    );
  }

  for (const row of inspections) {
    add(
      makeExpected({
        sourceType: 'INSPECTION',
        sourceId: row.id,
        category: 'TECHNICAL_INSPECTION',
        amount: row.cost,
        paymentMethod: row.paymentMethod,
        occurredAt: toIsoDate(row.inspectedAt),
        vehicleId: row.vehicleId,
        note: 'Tehnički pregled',
      }),
    );
  }

  for (const row of calibrations) {
    add(
      makeExpected({
        sourceType: 'CALIBRATION',
        sourceId: row.id,
        category: 'TACHOGRAPH',
        amount: row.cost,
        paymentMethod: row.paymentMethod,
        occurredAt: toIsoDate(row.calibratedAt),
        vehicleId: row.vehicleId,
        note: 'Kalibracija tahografa',
      }),
    );
  }

  for (const row of safetyEquipment) {
    add(
      makeExpected({
        sourceType: 'SAFETY_EQUIPMENT',
        sourceId: row.id,
        category: 'FIRE_EXTINGUISHER',
        amount: row.type === 'FIRE_EXTINGUISHER' ? row.cost : null,
        paymentMethod: row.type === 'FIRE_EXTINGUISHER' ? row.paymentMethod : null,
        occurredAt: toIsoDate(row.checkedAt),
        vehicleId: row.vehicleId,
        note: 'PP aparat',
      }),
    );
  }

  for (const row of tripExpenses) {
    const route = `${row.trip.origin} - ${row.trip.destination}`;
    add(
      makeExpected({
        sourceType: 'TRIP_EXPENSE',
        sourceId: row.id,
        category: tripCategory(row.category),
        amount: row.amount,
        paymentMethod: row.paymentMethod === 'CASH' ? 'CASH' : 'ACCOUNT',
        occurredAt: toIsoDate(row.trip.departureDate),
        vehicleId: row.trip.vehicles[0]?.vehicleId ?? null,
        driverId: row.tripDriver?.driverId ?? null,
        partner: row.trip.clientName,
        route,
        note: row.note ?? `Trošak vožnje — ${route}`,
      }),
    );
  }

  for (const row of tripDrivers) {
    const route = `${row.trip.origin} - ${row.trip.destination}`;
    const driver = `${row.driver.firstName} ${row.driver.lastName}`;
    const label = row.trip.referenceNumber ?? route;
    const shared = {
      vehicleId: row.trip.vehicles[0]?.vehicleId ?? null,
      driverId: row.driverId,
      partner: row.trip.clientName,
      route,
    };

    add(
      makeExpected({
        ...shared,
        sourceType: 'TRIP_DRIVER_PER_DIEM',
        sourceId: row.id,
        category: 'SALARY',
        amount: row.perDiemStatus === 'PAID' ? row.perDiemPaidAmount : null,
        paymentMethod: row.perDiemStatus === 'PAID' ? 'CASH' : null,
        occurredAt: toIsoDate(row.perDiemPaidAt ?? row.trip.departureDate),
        note: `Dnevnica — ${driver} (${label})`,
      }),
    );
    add(
      makeExpected({
        ...shared,
        sourceType: 'TRIP_DRIVER_ADVANCE',
        sourceId: row.id,
        category: 'OTHER',
        amount: row.advanceStatus === 'DRAFT' ? null : row.advanceAmount,
        paymentMethod: row.advanceStatus === 'DRAFT' ? null : 'CASH',
        occurredAt: toIsoDate(row.advancePaidAt ?? row.trip.departureDate),
        advanceType: 'DRIVER_ADVANCE',
        status: row.advanceStatus === 'SETTLED' ? 'SETTLED' : 'OPEN',
        note: `Akontacija za putne troškove — ${driver} (${label})`,
      }),
    );
  }

  return expected;
};

const possibleDuplicateExpenseIssues = async (): Promise<FinanceReconciliationIssueDto[]> => {
  const [companyExpenses, fuelLogs, maintenance] = await Promise.all([
    prisma.companyExpense.findMany({
      select: {
        id: true,
        supplyDate: true,
        issuedAt: true,
        amountWithVat: true,
        supplier: true,
        supplierId: true,
        vehicleId: true,
        operationalSourceType: true,
        operationalSourceId: true,
      },
    }),
    prisma.fuelLog.findMany({
      where: { cost: { not: null } },
      select: {
        id: true,
        fueledAt: true,
        cost: true,
        supplier: true,
        supplierId: true,
        vehicleId: true,
      },
    }),
    prisma.vehicleMaintenance.findMany({
      select: {
        id: true,
        date: true,
        cost: true,
        supplier: true,
        supplierId: true,
        vehicleId: true,
      },
    }),
  ]);

  const issues: FinanceReconciliationIssueDto[] = [];
  for (const expense of companyExpenses) {
    if (expense.operationalSourceType && expense.operationalSourceId) continue;
    const date = toIsoDate(expense.supplyDate ?? expense.issuedAt);
    const matches = [
      ...fuelLogs
        .filter(
          (row) =>
            row.cost !== null &&
            sameMoney(expense.amountWithVat, row.cost) &&
            toIsoDate(row.fueledAt) === date &&
            expense.vehicleId === row.vehicleId &&
            sameSupplier(expense, row),
        )
        .map((row) => ({ sourceType: 'FUEL_LOG' as const, sourceId: row.id, label: 'gorivo' })),
      ...maintenance
        .filter(
          (row) =>
            sameMoney(expense.amountWithVat, row.cost) &&
            toIsoDate(row.date) === date &&
            expense.vehicleId === row.vehicleId &&
            sameSupplier(expense, row),
        )
        .map((row) => ({
          sourceType: 'MAINTENANCE' as const,
          sourceId: row.id,
          label: 'održavanje',
        })),
    ];

    for (const match of matches) {
      issues.push({
        code: 'POSSIBLE_DUPLICATE_EXPENSE',
        severity: 'WARNING',
        sourceType: 'COMPANY_EXPENSE',
        sourceId: expense.id,
        transactionId: null,
        message: `Račun možda duplira ${match.label} (${match.sourceId}).`,
        expectedAmount: expense.amountWithVat,
        actualAmount: expense.amountWithVat,
        relatedSourceType: match.sourceType,
        relatedSourceId: match.sourceId,
      });
    }
  }

  return issues;
};

const buildReport = async (): Promise<{
  report: FinanceReconciliationDto;
  expected: Map<string, ExpectedPosting>;
}> => {
  const expected = await loadExpectedPostings();
  const [postings, advanceRows, duplicateCandidates] = await Promise.all([
    prisma.financeTransaction.findMany({
      where: { sourceType: { in: [...RECONCILED_SOURCE_TYPES] }, sourceId: { not: null } },
      select: {
        id: true,
        type: true,
        category: true,
        amount: true,
        occurredAt: true,
        paymentMethod: true,
        vehicleId: true,
        driverId: true,
        isAdvance: true,
        advanceType: true,
        status: true,
        sourceType: true,
        sourceId: true,
      },
    }),
    prisma.financeTransaction.findMany({
      where: { OR: [{ isAdvance: true }, { advanceType: { not: null } }] },
      select: { id: true, sourceType: true, sourceId: true, isAdvance: true, advanceType: true },
    }),
    possibleDuplicateExpenseIssues(),
  ]);

  const issues: FinanceReconciliationIssueDto[] = [];
  const bySource = new Map<string, typeof postings>();
  for (const posting of postings) {
    if (!posting.sourceId) continue;
    const key = keyOf(posting.sourceType, posting.sourceId);
    bySource.set(key, [...(bySource.get(key) ?? []), posting]);
  }

  for (const [key, source] of expected) {
    const rows = bySource.get(key) ?? [];
    const first = rows[0];
    const input = source.input;

    if (rows.length > 1) {
      issues.push({
        code: 'DUPLICATE_POSTING',
        severity: 'ERROR',
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        transactionId: first?.id ?? null,
        message: `Izvor ima ${rows.length} finansijska knjiženja.`,
        expectedAmount: input.amount ?? null,
        actualAmount: first?.amount ?? null,
        relatedSourceType: null,
        relatedSourceId: null,
      });
    }

    if (source.shouldPost && !first) {
      issues.push({
        code: 'MISSING_POSTING',
        severity: 'ERROR',
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        transactionId: null,
        message: 'Operativna stavka nema finansijsko knjiženje.',
        expectedAmount: input.amount ?? null,
        actualAmount: null,
        relatedSourceType: null,
        relatedSourceId: null,
      });
      continue;
    }

    if (!source.shouldPost && first) {
      issues.push({
        code: 'POSTING_MISMATCH',
        severity: 'ERROR',
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        transactionId: first.id,
        message: 'Izvor više nema iznos ili način plaćanja, ali knjiženje i dalje postoji.',
        expectedAmount: null,
        actualAmount: first.amount,
        relatedSourceType: null,
        relatedSourceId: null,
      });
      continue;
    }

    if (
      !first ||
      !source.shouldPost ||
      input.amount === null ||
      input.amount === undefined ||
      !input.paymentMethod
    )
      continue;

    const mismatch =
      first.type !== 'EXPENSE' ||
      first.category !== input.category ||
      !sameMoney(first.amount, input.amount) ||
      first.paymentMethod !== input.paymentMethod ||
      toIsoDate(first.occurredAt) !== input.occurredAt ||
      first.vehicleId !== (input.vehicleId ?? null) ||
      first.driverId !== (input.driverId ?? null) ||
      first.isAdvance !== Boolean(input.advanceType) ||
      first.advanceType !== (input.advanceType ?? null) ||
      (input.status !== undefined && first.status !== input.status);

    if (mismatch) {
      issues.push({
        code: 'POSTING_MISMATCH',
        severity: 'ERROR',
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        transactionId: first.id,
        message: 'Finansijsko knjiženje se ne poklapa sa operativnim izvorom.',
        expectedAmount: input.amount,
        actualAmount: first.amount,
        relatedSourceType: null,
        relatedSourceId: null,
      });
    }
  }

  for (const posting of postings) {
    if (!posting.sourceId) continue;
    if (!expected.has(keyOf(posting.sourceType, posting.sourceId))) {
      issues.push({
        code: 'ORPHAN_POSTING',
        severity: 'ERROR',
        sourceType: posting.sourceType,
        sourceId: posting.sourceId,
        transactionId: posting.id,
        message: 'Finansijsko knjiženje pokazuje na izvor koji više ne postoji.',
        expectedAmount: null,
        actualAmount: posting.amount,
        relatedSourceType: null,
        relatedSourceId: null,
      });
    }
  }

  for (const advance of advanceRows) {
    const valid =
      advance.isAdvance &&
      advance.advanceType !== null &&
      (advance.sourceType !== 'TRIP_DRIVER_ADVANCE' || advance.advanceType === 'DRIVER_ADVANCE');
    if (valid) continue;

    issues.push({
      code: 'INVALID_ADVANCE_TYPE',
      severity: 'ERROR',
      sourceType: advance.sourceType,
      sourceId: advance.sourceId ?? advance.id,
      transactionId: advance.id,
      message: 'Avans nema dosledan tip ili je akontacija vozača označena kao avans dobavljaču.',
      expectedAmount: null,
      actualAmount: null,
      relatedSourceType: null,
      relatedSourceId: null,
    });
  }

  issues.push(...duplicateCandidates);
  const totalIssues = issues.length;
  const visibleIssues = issues.slice(0, ISSUE_LIMIT);
  const count = (code: FinanceReconciliationIssueDto['code']) =>
    issues.filter((issue) => issue.code === code).length;

  return {
    expected,
    report: {
      generatedAt: new Date().toISOString(),
      truncated: totalIssues > ISSUE_LIMIT,
      summary: {
        checkedSources: expected.size,
        totalIssues,
        errors: issues.filter((issue) => issue.severity === 'ERROR').length,
        warnings: issues.filter((issue) => issue.severity === 'WARNING').length,
        missingPostings: count('MISSING_POSTING'),
        mismatchedPostings: count('POSTING_MISMATCH'),
        orphanPostings: count('ORPHAN_POSTING'),
        duplicatePostings: count('DUPLICATE_POSTING'),
        possibleDuplicateExpenses: count('POSSIBLE_DUPLICATE_EXPENSE'),
      },
      issues: visibleIssues,
    },
  };
};

export const getFinanceReconciliation = async (): Promise<FinanceReconciliationDto> =>
  (await buildReport()).report;

export const linkDuplicateCompanyExpense = async (
  input: FinanceDuplicateExpenseLinkRequest,
): Promise<FinanceReconciliationDto> => {
  const expense = await prisma.companyExpense.findUnique({
    where: { id: input.companyExpenseId },
    select: {
      id: true,
      supplyDate: true,
      issuedAt: true,
      amountWithVat: true,
      supplier: true,
      supplierId: true,
      vehicleId: true,
      operationalSourceType: true,
      operationalSourceId: true,
    },
  });

  if (!expense) throw notFound('Račun dobavljača nije pronađen.');
  if (
    expense.operationalSourceType === input.sourceType &&
    expense.operationalSourceId === input.sourceId
  ) {
    return getFinanceReconciliation();
  }
  if (expense.operationalSourceType || expense.operationalSourceId) {
    throw badRequest('Račun je već povezan sa drugim operativnim troškom.');
  }

  const source =
    input.sourceType === 'FUEL_LOG'
      ? await prisma.fuelLog.findUnique({
          where: { id: input.sourceId },
          select: {
            id: true,
            fueledAt: true,
            cost: true,
            supplier: true,
            supplierId: true,
            vehicleId: true,
          },
        })
      : await prisma.vehicleMaintenance.findUnique({
          where: { id: input.sourceId },
          select: {
            id: true,
            date: true,
            cost: true,
            supplier: true,
            supplierId: true,
            vehicleId: true,
          },
        });

  if (!source) throw notFound('Operativni trošak nije pronađen.');

  const sourceDate = 'fueledAt' in source ? source.fueledAt : source.date;
  const exactMatch =
    source.cost !== null &&
    sameMoney(expense.amountWithVat, source.cost) &&
    toIsoDate(expense.supplyDate ?? expense.issuedAt) === toIsoDate(sourceDate) &&
    expense.vehicleId === source.vehicleId &&
    sameSupplier(expense, source);

  if (!exactMatch) {
    throw badRequest('Račun i operativni trošak se više ne poklapaju. Osvežite kontrolu.');
  }

  const alreadyLinked = await prisma.companyExpense.findFirst({
    where: {
      id: { not: expense.id },
      operationalSourceType: input.sourceType,
      operationalSourceId: input.sourceId,
    },
    select: { id: true },
  });
  if (alreadyLinked) {
    throw badRequest('Operativni trošak je već povezan sa drugim računom.');
  }

  await prisma.companyExpense.update({
    where: { id: expense.id },
    data: {
      operationalSourceType: input.sourceType,
      operationalSourceId: input.sourceId,
    },
  });

  return getFinanceReconciliation();
};

export const runFinanceReconciliation = async (
  input: FinanceReconciliationRunRequest,
): Promise<FinanceReconciliationRunResult> => {
  const before = await buildReport();
  const repairableKeys = new Set(
    before.report.issues
      .filter((issue) => issue.code === 'MISSING_POSTING' || issue.code === 'POSTING_MISMATCH')
      .map((issue) => keyOf(issue.sourceType, issue.sourceId)),
  );

  if (input.mode === 'DRY_RUN') {
    return {
      ...before.report,
      mode: input.mode,
      repaired: 0,
      skipped: before.report.summary.totalIssues - repairableKeys.size,
    };
  }

  for (const key of repairableKeys) {
    const source = before.expected.get(key);
    if (!source) continue;
    await postOperationalExpense(source.input);
  }

  const after = await getFinanceReconciliation();
  const remainingRepairable = new Set(
    after.issues
      .filter((issue) => issue.code === 'MISSING_POSTING' || issue.code === 'POSTING_MISMATCH')
      .map((issue) => keyOf(issue.sourceType, issue.sourceId)),
  );
  const repaired = [...repairableKeys].filter((key) => !remainingRepairable.has(key)).length;
  return {
    ...after,
    mode: input.mode,
    repaired,
    skipped: before.report.summary.totalIssues - repaired,
  };
};
