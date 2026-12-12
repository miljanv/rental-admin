import { prismaUnscoped } from '../config/prisma';
import { logger } from '../utils/logger';
import { runWithTenant } from '../utils/tenant-context';
import { refreshOpenSefInvoices, syncSefInvoiceStatusChanges } from './sef-invoice.service';
import { refreshBookedSefPurchaseInvoices } from './sef-purchase-invoice.service';

/** How often SEF is asked what changed. Its own status jobs run about once an hour. */
export const SEF_STATUS_SYNC_INTERVAL_MS = 10 * 60 * 1000;
/** First run shortly after start, not during it. */
const FIRST_RUN_DELAY_MS = 60 * 1000;

let running = false;

/**
 * One pass over every active firm with SEF switched on and a saved key. A firm whose SEF call
 * fails is logged and skipped; the next pass tries again. Never two passes at once.
 */
export const syncAllSefInvoiceStatuses = async (): Promise<void> => {
  if (running) {
    return;
  }

  running = true;

  try {
    const organizations = await prismaUnscoped.organization.findMany({
      where: { isActive: true, sefEnabled: true, sefApiKeyEncrypted: { not: null } },
      select: { id: true },
    });

    for (const organization of organizations) {
      try {
        // Invoices still waiting are asked about one by one (SEF has no same-day change log);
        // the change log of the last days covers the rest. Incoming invoices already booked as
        // expenses are watched too, so a later storno by the supplier is flagged.
        const changed = await runWithTenant(
          { userId: null, organizationId: organization.id },
          async () =>
            (await refreshOpenSefInvoices()).changed +
            (await syncSefInvoiceStatusChanges()).changed +
            (await refreshBookedSefPurchaseInvoices()).changed,
        );

        if (changed > 0) {
          logger.info('SEF statuses synced', { organizationId: organization.id, changed });
        }
      } catch (error) {
        logger.warn('SEF status sync failed for a firm', {
          organizationId: organization.id,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  } finally {
    running = false;
  }
};

/** Starts the background sync; returns a function that stops it (graceful shutdown). */
export const startSefStatusSync = (): (() => void) => {
  const run = (): void => {
    void syncAllSefInvoiceStatuses().catch((error: unknown) => {
      logger.error('SEF status sync crashed', error);
    });
  };
  const first = setTimeout(run, FIRST_RUN_DELAY_MS);
  const every = setInterval(run, SEF_STATUS_SYNC_INTERVAL_MS);

  first.unref();
  every.unref();

  return () => {
    clearTimeout(first);
    clearInterval(every);
  };
};
