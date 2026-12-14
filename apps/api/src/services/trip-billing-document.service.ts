import {
  formatSefSeriesNumber,
  parseSefSeriesNumber,
  partnerDisplayName,
  partnerFullAddress,
  type GeneratedTripBillingDocumentResult,
  type TripBillingDocumentDto,
  type TripBillingDocumentType,
} from '@rental-admin/shared';

import { prisma, prismaUnscoped, type TransactionClient } from '../config/prisma';
import { notFound } from '../utils/app-error';
import {
  toTripBillingDocumentDto,
  type TripBillingDocumentRecord,
} from '../utils/trip-billing-document-mapper';
import { logger } from '../utils/logger';
import { requireOrganizationId } from '../utils/tenant-context';
import { recordAuditEvent } from './audit.service';
import { loadCompanyIdentity } from './company-profile.service';
import { buildTripBillingDocumentPdf } from './pdf/trip-billing-document-pdf';
import * as fileService from './file.service';

const documentInclude = { file: true } as const;

const toIsoDate = (value: Date): string => value.toISOString().slice(0, 10);

const NUMBER_PREFIX: Record<TripBillingDocumentType, string> = {
  PREDRACUN: 'PR',
  RACUN: 'RC',
};

const loadTrip = async (tripId: string) => {
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    include: {
      partner: true,
      vehicles: { include: { vehicle: { select: { licensePlate: true } } } },
    },
  });

  if (!trip) {
    throw notFound('Vožnja nije pronađena.');
  }

  return trip;
};

/** Sequential per document type, reset every calendar year — e.g. PR-2026-0007. */
export const formatDocumentNumber = (
  type: TripBillingDocumentType,
  year: number,
  sequence: number,
): string => `${NUMBER_PREFIX[type]}-${year}-${String(sequence).padStart(4, '0')}`;

/**
 * Takes the next number from the firm's counter for this type and year, inside `tx` so the number
 * is only spent when the document row commits. The counter never goes back, so a deleted
 * document's number is never handed out again. A counter that does not exist yet starts after the
 * highest number already issued that year.
 */
const takeDocumentNumber = async (
  tx: TransactionClient,
  type: TripBillingDocumentType,
  issuedAt: Date,
): Promise<string> => {
  const organizationId = requireOrganizationId();
  const year = issuedAt.getUTCFullYear();
  const pattern = `${NUMBER_PREFIX[type]}-${year}-%`;
  const rows = await tx.$queryRaw<{ lastNumber: number }[]>`
    INSERT INTO "document_number_sequences" ("organizationId", "type", "year", "lastNumber", "updatedAt")
    VALUES (
      ${organizationId},
      ${type}::"TripBillingDocumentType",
      ${year},
      COALESCE((
        SELECT MAX(substring("documentNumber" from '-([0-9]+)$')::INTEGER)
        FROM "trip_billing_documents"
        WHERE "organizationId" = ${organizationId} AND "documentNumber" LIKE ${pattern}
      ), 0) + 1,
      NOW()
    )
    ON CONFLICT ("organizationId", "type", "year")
    DO UPDATE SET "lastNumber" = "document_number_sequences"."lastNumber" + 1, "updatedAt" = NOW()
    RETURNING "lastNumber"
  `;
  const sequence = rows[0]?.lastNumber;

  if (!sequence) {
    throw new Error('Document number counter returned no value.');
  }

  return formatDocumentNumber(type, year, sequence);
};

/** The firm's SEF invoice series ("RN002"), or null when it numbers invoices RC-GGGG-NNNN. */
export const loadInvoiceSeries = async (): Promise<string | null> =>
  (
    await prismaUnscoped.organization.findUnique({
      where: { id: requireOrganizationId() },
      select: { sefInvoiceSeries: true },
    })
  )?.sefInvoiceSeries ?? null;

/**
 * Highest number of the series in this year already in use anywhere: a trip's RN broj (also the
 * numbers issued before the app), a Račun document or a SEF invoice.
 */
const highestSeriesNumber = async (
  tx: TransactionClient,
  series: string,
  year: number,
): Promise<number> => {
  const organizationId = requireOrganizationId();
  const pattern = `^${formatSefSeriesNumber(series, year, 0).slice(0, -6)}([0-9]{6})$`;
  const rows = await tx.$queryRaw<{ highest: number | null }[]>`
    SELECT MAX(used.n)::INTEGER AS highest FROM (
      SELECT substring("referenceNumber" from ${pattern})::INTEGER AS n FROM "trips"
      WHERE "organizationId" = ${organizationId} AND "referenceNumber" ~ ${pattern}
      UNION ALL
      SELECT substring("documentNumber" from ${pattern})::INTEGER FROM "trip_billing_documents"
      WHERE "organizationId" = ${organizationId} AND "documentNumber" ~ ${pattern}
      UNION ALL
      SELECT substring("invoiceNumber" from ${pattern})::INTEGER FROM "sef_invoices"
      WHERE "organizationId" = ${organizationId} AND "invoiceNumber" ~ ${pattern}
    ) used
  `;

  return rows[0]?.highest ?? 0;
};

/**
 * Takes the next number of the firm's series for the year of `issuedAt`, inside `tx`: one past
 * both the counter and the highest number already in use, so it continues the numbers the firm
 * issued before the app and never repeats one.
 */
export const takeSeriesNumber = async (
  tx: TransactionClient,
  series: string,
  issuedAt: Date,
): Promise<string> => {
  const year = issuedAt.getUTCFullYear();
  const next = (await highestSeriesNumber(tx, series, year)) + 1;
  const rows = await tx.$queryRaw<{ lastNumber: number }[]>`
    INSERT INTO "document_number_sequences" ("organizationId", "type", "year", "lastNumber", "updatedAt")
    VALUES (${requireOrganizationId()}, 'RACUN'::"TripBillingDocumentType", ${year}, ${next}, NOW())
    ON CONFLICT ("organizationId", "type", "year")
    DO UPDATE SET
      "lastNumber" = GREATEST("document_number_sequences"."lastNumber" + 1, EXCLUDED."lastNumber"),
      "updatedAt" = NOW()
    RETURNING "lastNumber"
  `;
  const sequence = rows[0]?.lastNumber;

  if (!sequence) {
    throw new Error('Document number counter returned no value.');
  }

  return formatSefSeriesNumber(series, year, sequence);
};

/** The number `takeSeriesNumber` would hand out now, without taking it (SEF preview). */
export const peekSeriesNumber = async (series: string, issuedAt: Date): Promise<string> => {
  const year = issuedAt.getUTCFullYear();
  const counter = await prisma.documentNumberSequence.findUnique({
    where: {
      organizationId_type_year: { organizationId: requireOrganizationId(), type: 'RACUN', year },
    },
    select: { lastNumber: true },
  });
  const highest = await highestSeriesNumber(prisma, series, year);

  return formatSefSeriesNumber(series, year, Math.max(counter?.lastNumber ?? 0, highest) + 1);
};

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';

/**
 * A Račun number in the firm's series: the trip's RN broj when it already is an unused number of
 * the series (typed by the office, or issued before the app), else the next one, which then also
 * becomes the trip's RN broj when that is empty.
 */
const takeRacunSeriesNumber = async (
  tx: TransactionClient,
  series: string,
  tripId: string,
  issuedAt: Date,
): Promise<string> => {
  const trip = await tx.trip.findUnique({
    where: { id: tripId },
    select: { referenceNumber: true },
  });
  const own = trip?.referenceNumber?.trim() ?? '';

  if (
    parseSefSeriesNumber(series, own) &&
    !(await tx.tripBillingDocument.findFirst({
      where: { documentNumber: own },
      select: { id: true },
    }))
  ) {
    return own;
  }

  const documentNumber = await takeSeriesNumber(tx, series, issuedAt);

  if (!own) {
    await tx.trip.update({ where: { id: tripId }, data: { referenceNumber: documentNumber } });
  }

  return documentNumber;
};

/**
 * The trip's document of this type, numbered now when it has none. The number and the row commit
 * together, so a failure never burns a number. Two requests racing for the same trip both end up
 * with the one row that won.
 */
const ensureNumberedDocument = async (
  tripId: string,
  type: TripBillingDocumentType,
  issuedAt: Date,
): Promise<{ id: string; documentNumber: string; created: boolean }> => {
  const select = { id: true, documentNumber: true } as const;
  const existing = await prisma.tripBillingDocument.findFirst({ where: { tripId, type }, select });

  if (existing) {
    return { ...existing, created: false };
  }

  const series = type === 'RACUN' ? await loadInvoiceSeries() : null;

  try {
    const created = await prisma.$transaction(async (tx) => {
      const documentNumber = series
        ? await takeRacunSeriesNumber(tx, series, tripId, issuedAt)
        : await takeDocumentNumber(tx, type, issuedAt);

      return tx.tripBillingDocument.create({
        data: { organizationId: requireOrganizationId(), tripId, type, documentNumber, issuedAt },
        select,
      });
    });

    return { ...created, created: true };
  } catch (error) {
    if (!isUniqueViolation(error)) {
      throw error;
    }

    const winner = await prisma.tripBillingDocument.findFirst({ where: { tripId, type }, select });

    if (!winner) {
      throw error;
    }

    return { ...winner, created: false };
  }
};

/**
 * The trip's Račun number (RC-GGGG-NNNN), assigned now when the trip has none yet. Takes the same
 * counter as the Račun PDF, so a PDF generated later keeps this number. Used by SEF invoices.
 */
export const ensureRacunNumber = async (tripId: string, issuedAt: Date): Promise<string> =>
  (await ensureNumberedDocument(tripId, 'RACUN', issuedAt)).documentNumber;

/**
 * Keeps the documents of trips about to be deleted, marked void with the buyer's name. Their
 * numbers stay used; deleting the trip then only clears `tripId`. Run inside the delete's
 * transaction; returns the voided Račun numbers for the audit log.
 */
export const voidTripDocuments = async (
  tx: TransactionClient,
  tripIds: string[],
): Promise<{ id: string; tripId: string; documentNumber: string }[]> => {
  if (tripIds.length === 0) {
    return [];
  }

  const documents = await tx.tripBillingDocument.findMany({
    where: { tripId: { in: tripIds }, voidedAt: null },
    select: {
      id: true,
      tripId: true,
      type: true,
      documentNumber: true,
      trip: { select: { clientName: true, partner: true } },
    },
  });
  const voidedAt = new Date();

  for (const document of documents) {
    const trip = document.trip;
    const customerName = trip?.partner
      ? partnerDisplayName(trip.partner)
      : trip?.clientName?.trim() || null;

    await tx.tripBillingDocument.update({
      where: { id: document.id },
      data: { voidedAt, customerName },
    });
  }

  return documents
    .filter((document) => document.type === 'RACUN' && document.tripId)
    .map((document) => ({
      id: document.id,
      tripId: document.tripId!,
      documentNumber: document.documentNumber,
    }));
};

/** Audit trail for Račun documents whose trip was deleted. */
export const auditVoidedDocuments = async (
  voided: { id: string; tripId: string; documentNumber: string }[],
): Promise<void> => {
  for (const document of voided) {
    await recordAuditEvent({
      action: 'INVOICE_VOIDED',
      entityType: 'TripBillingDocument',
      entityId: document.id,
      metadata: { documentNumber: document.documentNumber, tripId: document.tripId },
    });
  }
};

export const listTripBillingDocuments = async (
  tripId: string,
): Promise<TripBillingDocumentDto[]> => {
  await loadTrip(tripId);

  const records = await prisma.tripBillingDocument.findMany({
    where: { tripId },
    include: documentInclude,
    orderBy: { type: 'asc' },
  });

  return records.map((record: TripBillingDocumentRecord) => toTripBillingDocumentDto(record));
};

/**
 * Regenerating replaces the file in place and keeps the same document
 * number — the point is letting a mistake (wrong price, missing note) be
 * fixed by re-generating, not piling up duplicate Predračun/Račun numbers.
 */
export const generateTripBillingDocument = async (
  tripId: string,
  type: TripBillingDocumentType,
): Promise<GeneratedTripBillingDocumentResult> => {
  const trip = await loadTrip(tripId);
  const company = await loadCompanyIdentity();
  const existing = await prisma.tripBillingDocument.findFirst({ where: { tripId, type } });

  const issuedAt = new Date();
  // The number is reserved with its row before the PDF is built; a failed PDF keeps the number
  // for the next attempt instead of leaving a gap.
  const numbered = await ensureNumberedDocument(tripId, type, issuedAt);
  const documentNumber = numbered.documentNumber;

  const clientName = trip.partner ? partnerDisplayName(trip.partner) : (trip.clientName ?? '');
  const clientAddress = trip.partner ? partnerFullAddress(trip.partner) : null;
  const clientTaxId = trip.partner ? (trip.partner.pib ?? trip.partner.personalId) : null;

  const body = await buildTripBillingDocumentPdf({
    company,
    type,
    documentNumber,
    issuedAt: toIsoDate(issuedAt),
    clientName,
    clientAddress,
    clientTaxId,
    origin: trip.origin,
    destination: trip.destination,
    departureDate: toIsoDate(trip.departureDate),
    returnDate: trip.returnDate ? toIsoDate(trip.returnDate) : null,
    passengerCount: trip.passengerCount,
    notes: trip.notes,
    vehiclePlates: trip.vehicles.map((assignment) => assignment.vehicle.licensePlate),
    price: trip.price,
    paymentMethod: trip.paymentMethod,
    paidAt: trip.paidAt ? toIsoDate(trip.paidAt) : null,
  });

  const originalName = `${documentNumber} ${clientName || 'bez naručioca'}.pdf`;
  const file = await fileService.storeGeneratedPdf({ originalName, body });

  try {
    const record: TripBillingDocumentRecord = await prisma.tripBillingDocument.update({
      where: { id: numbered.id },
      data: { issuedAt, fileId: file.id },
      include: documentInclude,
    });

    if (existing?.fileId && existing.fileId !== file.id) {
      await fileService.deleteFile(existing.fileId).catch(() => undefined);
    }

    const download = await fileService.createDownloadUrl(file.id);
    logger.info('Trip billing document generated', {
      tripId,
      documentId: record.id,
      type,
      replaced: Boolean(existing),
    });

    if (type === 'RACUN' && numbered.created) {
      await recordAuditEvent({
        action: 'INVOICE_CREATED',
        entityType: 'TripBillingDocument',
        entityId: record.id,
        metadata: { documentNumber, tripId },
      });
    }

    return {
      document: toTripBillingDocumentDto(record),
      downloadUrl: download.downloadUrl,
      fileName: download.fileName,
      expiresIn: download.expiresIn,
    };
  } catch (error) {
    await fileService.deleteFile(file.id).catch(() => undefined);
    throw error;
  }
};
