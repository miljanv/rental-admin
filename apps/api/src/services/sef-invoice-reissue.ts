import {
  partnerDisplayName,
  type TripDto,
  type TripInvoiceWriteRequest,
} from '@rental-admin/shared';

import { prisma, type TransactionClient } from '../config/prisma';
import { badRequest, conflict } from '../utils/app-error';

/** The stornoed invoice being replaced, as it stood before its trips are billed again. */
export interface StornoedInvoice {
  sefInvoiceId: string;
  invoiceNumber: string;
  tripIds: string[];
  voidedAt: Date;
  supplyDate: Date | null;
  customerName: string | null;
}

const NOT_STORNOED =
  'Ponovo se fakturiše samo vožnja čija je faktura stornirana na SEF-u. Osvežite stranicu i proverite status fakture.';

/**
 * Everything that must hold before the trips of a stornoed invoice are billed again: the latest
 * invoice really is stornoed, the new one covers the same trips, and it gets a number of its own.
 */
export const loadStornoedInvoice = async (
  trip: Pick<TripDto, 'id' | 'invoiceGroupId' | 'invoiceVoidStatus'>,
  input: Pick<TripInvoiceWriteRequest, 'paymentMethod' | 'billSeriesMonth' | 'referenceNumber'>,
): Promise<StornoedInvoice> => {
  if (trip.invoiceVoidStatus !== 'STORNO') {
    throw conflict(NOT_STORNOED);
  }

  if (input.paymentMethod !== 'ACCOUNT') {
    throw badRequest('Stornirana faktura se zamenjuje samo novom fakturom preko računa.');
  }

  if (input.billSeriesMonth !== Boolean(trip.invoiceGroupId)) {
    throw badRequest(
      trip.invoiceGroupId
        ? 'Stornirana je mesečna faktura serije, pa se ponovo fakturiše ceo mesec.'
        : 'Stornirana je faktura samo ove vožnje, pa se ponovo fakturiše samo ona.',
    );
  }

  const [invoices, trips] = await Promise.all([
    prisma.sefInvoice.findMany({
      where: trip.invoiceGroupId
        ? { targetType: 'TRIP_SERIES_MONTH', targetId: trip.invoiceGroupId }
        : { targetType: 'TRIP', targetId: trip.id },
      select: { id: true, status: true, invoiceNumber: true, voidedAt: true },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.trip.findMany({
      where: trip.invoiceGroupId ? { invoiceGroupId: trip.invoiceGroupId } : { id: trip.id },
      select: {
        id: true,
        paidAt: true,
        invoicedAt: true,
        invoiceSupplyDate: true,
        invoiceVoidedAt: true,
        clientName: true,
        partner: { select: { type: true, companyName: true, firstName: true, lastName: true } },
      },
      orderBy: { departureDate: 'asc' },
    }),
  ]);
  const latest = invoices[0];
  const first = trips[0];

  if (!latest || latest.status !== 'STORNO' || latest.voidedAt || !first) {
    throw conflict(NOT_STORNOED);
  }

  if (trips.some((row) => row.paidAt)) {
    throw badRequest(
      'Vožnja sa stornirane fakture je označena kao plaćena. Prvo poništite plaćanje, pa je ponovo fakturišite.',
    );
  }

  const number = input.referenceNumber?.trim().toLowerCase();

  if (number && invoices.some((invoice) => invoice.invoiceNumber.toLowerCase() === number)) {
    throw badRequest(
      `Broj ${input.referenceNumber} je već iskorišćen na SEF-u. Upišite nov broj ili ostavite prazno.`,
    );
  }

  return {
    sefInvoiceId: latest.id,
    invoiceNumber: latest.invoiceNumber,
    tripIds: trips.map((row) => row.id),
    voidedAt: first.invoiceVoidedAt ?? new Date(),
    supplyDate: first.invoiceSupplyDate ?? first.invoicedAt,
    customerName:
      (first.partner ? partnerDisplayName(first.partner) : '') || first.clientName?.trim() || null,
  };
};

/**
 * Frees the trips for a new invoice. The stornoed one keeps what its VAT notice needs, its Račun
 * number stays used, and a day no longer billed (cancelled since) is left without an invoice. Run
 * in the transaction that writes the new invoice, so the trips never stay in between.
 */
export const releaseStornoedInvoice = async (
  tx: TransactionClient,
  stornoed: StornoedInvoice,
): Promise<void> => {
  // Two users at once: only the first one finds the invoice not replaced yet.
  const claimed = await tx.sefInvoice.updateMany({
    where: { id: stornoed.sefInvoiceId, status: 'STORNO', voidedAt: null },
    data: { voidedAt: stornoed.voidedAt, voidedSupplyDate: stornoed.supplyDate },
  });

  if (claimed.count !== 1) {
    throw conflict(NOT_STORNOED);
  }

  await tx.tripBillingDocument.updateMany({
    where: { tripId: { in: stornoed.tripIds }, type: 'RACUN' },
    data: { tripId: null, voidedAt: stornoed.voidedAt, customerName: stornoed.customerName },
  });
  await tx.trip.updateMany({
    where: { id: { in: stornoed.tripIds } },
    data: {
      referenceNumber: null,
      invoicedAt: null,
      invoiceSupplyDate: null,
      invoiceDueDate: null,
      invoiceNetAmount: null,
      invoiceVatAmount: null,
      invoiceGrossAmount: null,
      invoiceGroupId: null,
      invoiceVoidedAt: null,
      invoiceVoidStatus: null,
    },
  });
};
