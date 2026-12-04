import {
  transportPermitDeadline,
  type AvailableTransportPermitsQuery,
  type DeleteTransportPermitResult,
  type ListTransportPermitsQuery,
  type PaginationMeta,
  type TransportPermitDto,
  type TransportPermitReturnRequest,
  type TransportPermitWriteRequest,
} from '@rental-admin/shared';

import { prisma } from '../config/prisma';
import type { Prisma } from '../generated/prisma/client';
import { buildPaginationMeta } from '../utils/api-response';
import { badRequest, notFound } from '../utils/app-error';
import { logger } from '../utils/logger';
import { requireOrganizationId } from '../utils/tenant-context';
import {
  permitToday,
  toTransportPermitDto,
  type TransportPermitRecord,
} from '../utils/transport-permit-mapper';

const permitInclude = {
  trip: {
    select: { id: true, departureDate: true, origin: true, destination: true, country: true },
  },
} as const;

const parseDate = (isoDate: string): Date => new Date(`${isoDate}T00:00:00.000Z`);

const listWhere = (query: ListTransportPermitsQuery): Prisma.TransportPermitWhereInput => ({
  ...(query.scope === 'active' ? { returnedAt: null } : {}),
  ...(query.scope === 'history' ? { returnedAt: { not: null } } : {}),
  ...(query.search
    ? {
        OR: [
          { number: { contains: query.search, mode: 'insensitive' as const } },
          { country: { contains: query.search, mode: 'insensitive' as const } },
        ],
      }
    : {}),
});

export const listTransportPermits = async (
  query: ListTransportPermitsQuery,
): Promise<{ permits: TransportPermitDto[]; pagination: PaginationMeta }> => {
  const where = listWhere(query);
  // Active: oldest assignment first, since it runs out first. History: latest return first.
  const orderBy: Prisma.TransportPermitOrderByWithRelationInput[] =
    query.scope === 'active'
      ? [{ assignedAt: 'asc' }, { number: 'asc' }]
      : [{ returnedAt: { sort: 'desc', nulls: 'first' } }, { assignedAt: 'desc' }];

  const [total, records] = await Promise.all([
    prisma.transportPermit.count({ where }),
    prisma.transportPermit.findMany({
      where,
      include: permitInclude,
      orderBy,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
  ]);
  const today = permitToday();

  return {
    permits: records.map((record: TransportPermitRecord) => toTransportPermitDto(record, today)),
    pagination: buildPaginationMeta({ page: query.page, limit: query.limit, total }),
  };
};

/**
 * Permits the trip form may offer: still held and free with a deadline that reaches the departure
 * day (today when no date is chosen yet), plus whatever is already on the trip being edited.
 */
export const listAvailableTransportPermits = async (
  query: AvailableTransportPermitsQuery,
): Promise<TransportPermitDto[]> => {
  const today = permitToday();
  const mustCover = query.departureDate ?? today;

  // A company holds a handful of permits at a time, so the deadline is checked here rather than
  // translated into a date range for the query.
  const records = await prisma.transportPermit.findMany({
    where: {
      OR: [
        { returnedAt: null, tripId: null },
        // The trip's own permits stay listed even once returned, so saving keeps the link.
        ...(query.tripId ? [{ tripId: query.tripId }] : []),
      ],
    },
    include: permitInclude,
    orderBy: [{ assignedAt: 'asc' }, { number: 'asc' }],
  });

  return records
    .map((record: TransportPermitRecord) => toTransportPermitDto(record, today))
    .filter((permit) => permit.tripId === query.tripId || permit.deadline >= mustCover);
};

const findPermit = async (id: string) => {
  const record = await prisma.transportPermit.findUnique({ where: { id }, include: permitInclude });

  if (!record) {
    throw notFound('Dozvola nije pronađena.');
  }

  return record;
};

export const getTransportPermit = async (id: string): Promise<TransportPermitDto> =>
  toTransportPermitDto(await findPermit(id));

const toWriteData = (input: TransportPermitWriteRequest) => ({
  number: input.number,
  country: input.country,
  assignedAt: parseDate(input.assignedAt),
  returnedAt: input.returnedAt ? parseDate(input.returnedAt) : null,
  note: input.note,
});

export const createTransportPermit = async (
  input: TransportPermitWriteRequest,
): Promise<TransportPermitDto> => {
  const record = await prisma.transportPermit.create({
    data: { ...toWriteData(input), organizationId: requireOrganizationId() },
    include: permitInclude,
  });

  logger.info('Transport permit created', { permitId: record.id });

  return toTransportPermitDto(record);
};

export const updateTransportPermit = async (
  id: string,
  input: TransportPermitWriteRequest,
): Promise<TransportPermitDto> => {
  await findPermit(id);

  const record = await prisma.transportPermit.update({
    where: { id },
    data: toWriteData(input),
    include: permitInclude,
  });

  logger.info('Transport permit updated', { permitId: id });

  return toTransportPermitDto(record);
};

/** Razduženje: the permit went back to the ministry. It stays linked to its trip for history. */
export const returnTransportPermit = async (
  id: string,
  input: TransportPermitReturnRequest,
): Promise<TransportPermitDto> => {
  const existing = await findPermit(id);

  if (input.returnedAt < existing.assignedAt.toISOString().slice(0, 10)) {
    throw badRequest('Datum razduženja ne može biti pre datuma zaduženja.');
  }

  const record = await prisma.transportPermit.update({
    where: { id },
    data: { returnedAt: parseDate(input.returnedAt) },
    include: permitInclude,
  });

  logger.info('Transport permit returned', { permitId: id });

  return toTransportPermitDto(record);
};

export const deleteTransportPermit = async (id: string): Promise<DeleteTransportPermitResult> => {
  await findPermit(id);
  await prisma.transportPermit.delete({ where: { id } });
  logger.info('Transport permit deleted', { permitId: id });

  return { id, deleted: true };
};

/**
 * Checks the permits a trip wants: each must exist, still be held, be free or already on this
 * trip, and not run out before the departure.
 */
export const assertPermitsAvailable = async (
  permitIds: string[],
  departureDate: string,
  tripId: string | null,
): Promise<void> => {
  if (permitIds.length === 0) {
    return;
  }

  const unique = [...new Set(permitIds)];
  const records = await prisma.transportPermit.findMany({
    where: { id: { in: unique } },
    select: { id: true, number: true, assignedAt: true, returnedAt: true, tripId: true },
  });

  if (records.length !== unique.length) {
    throw badRequest('Izabrana dozvola ne postoji.');
  }

  for (const record of records) {
    const alreadyOnTrip = tripId !== null && record.tripId === tripId;

    if (alreadyOnTrip) {
      continue;
    }

    if (record.returnedAt) {
      throw badRequest(`Dozvola ${record.number} je već razdužena.`);
    }

    if (record.tripId) {
      throw badRequest(`Dozvola ${record.number} je već iskorišćena na drugoj vožnji.`);
    }

    if (transportPermitDeadline(record.assignedAt.toISOString().slice(0, 10)) < departureDate) {
      throw badRequest(`Dozvoli ${record.number} rok ističe pre polaska.`);
    }
  }
};

/** Puts exactly `permitIds` on the trip; permits taken off become free again. */
export const syncTripPermits = async (
  tx: Pick<typeof prisma, 'transportPermit'>,
  tripId: string,
  permitIds: string[],
): Promise<void> => {
  await tx.transportPermit.updateMany({
    where: { tripId, id: { notIn: permitIds } },
    data: { tripId: null },
  });

  if (permitIds.length > 0) {
    await tx.transportPermit.updateMany({
      where: { id: { in: permitIds } },
      data: { tripId },
    });
  }
};
