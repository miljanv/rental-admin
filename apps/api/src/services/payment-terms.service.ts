import { prismaUnscoped } from '../config/prisma';
import { requireOrganizationId } from '../utils/tenant-context';

/**
 * Days from an outgoing invoice's date to its due date, set in Podešavanja → SEF. The same term
 * dates SEF invoices and the account invoices of trips in the app.
 */
export const getInvoicePaymentDays = async (): Promise<number> => {
  const organization = await prismaUnscoped.organization.findUniqueOrThrow({
    where: { id: requireOrganizationId() },
    select: { sefPaymentDays: true },
  });

  return organization.sefPaymentDays;
};
