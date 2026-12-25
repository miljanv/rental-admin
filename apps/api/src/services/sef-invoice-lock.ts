import {
  SEF_INVOICE_ACTIVE_STATUSES,
  SEF_INVOICE_STATUS_LABELS,
  type SefInvoiceStatus,
} from '@rental-admin/shared';

import { prisma } from '../config/prisma';
import { conflict } from '../utils/app-error';

/**
 * A trip whose invoice stands on SEF must not change locally: SEF already holds the amounts,
 * the buyer and the dates. Called before anything that edits, re-invoices or deletes trips. One
 * indexed lookup; firms without SEF have no rows, so for them it never blocks.
 */
export const assertNoActiveSefInvoice = async (targets: {
  tripIds?: string[];
  groupIds?: (string | null | undefined)[];
}): Promise<void> => {
  const tripIds = [...new Set(targets.tripIds ?? [])];
  const groupIds = [...new Set((targets.groupIds ?? []).filter((id): id is string => !!id))];

  if (tripIds.length === 0 && groupIds.length === 0) {
    return;
  }

  const active = await prisma.sefInvoice.findFirst({
    where: {
      status: { in: [...SEF_INVOICE_ACTIVE_STATUSES] },
      OR: [
        ...(tripIds.length > 0 ? [{ targetType: 'TRIP' as const, targetId: { in: tripIds } }] : []),
        ...(groupIds.length > 0
          ? [{ targetType: 'TRIP_SERIES_MONTH' as const, targetId: { in: groupIds } }]
          : []),
      ],
    },
    select: { invoiceNumber: true, status: true },
  });

  if (active) {
    throw conflict(
      `Račun ${active.invoiceNumber} je poslat na SEF (status: ${SEF_INVOICE_STATUS_LABELS[active.status as SefInvoiceStatus].toLowerCase()}). Pre izmene ga otkažite ili stornirajte na SEF-u.`,
    );
  }
};

export const VOIDED_INVOICE_MESSAGE =
  'Faktura ove vožnje je odbijena ili stornirana na SEF-u. Storniranu fakturišite dugmetom „Fakturiši ponovo“, a za odbijenu napravite novu vožnju.';

/**
 * A trip whose invoice the buyer rejected or that was stornoed keeps that invoice for the record;
 * billing it again by accident would issue a second invoice for the same trip. A stornoed one is
 * replaced on purpose through `reissueStornoed`.
 */
export const assertTripInvoiceNotVoided = (trip: { invoiceVoidStatus: string | null }): void => {
  if (trip.invoiceVoidStatus) {
    throw conflict(VOIDED_INVOICE_MESSAGE);
  }
};
