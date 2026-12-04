import type { RequestHandler } from 'express';

import { prismaUnscoped } from '../config/prisma';
import { forbidden } from '../utils/app-error';
import { getTenantContext } from '../utils/tenant-context';

const WORKSHOP_OFF_MESSAGE = 'Radionica nije uključena za ovu firmu.';

/** True when the organization has the paid workshop extra switched on. */
export const isWorkshopEnabled = async (organizationId: string): Promise<boolean> => {
  const organization = await prismaUnscoped.organization.findUnique({
    where: { id: organizationId },
    select: { workshopEnabled: true },
  });

  return organization?.workshopEnabled ?? false;
};

/**
 * Lets a request through only when the organization pays for the workshop. Works behind
 * `requireDriverToken` (a mechanic's link) and behind `requireAuth` (the office). Checked on
 * every request, so switching it off in the superadmin panel takes effect at once.
 */
export const requireWorkshopFeature: RequestHandler = (req, _res, next) => {
  const organizationId =
    req.driverAccess?.organizationId ?? getTenantContext()?.organizationId ?? null;

  if (!organizationId) {
    next(forbidden(WORKSHOP_OFF_MESSAGE));
    return;
  }

  isWorkshopEnabled(organizationId).then(
    (enabled) => next(enabled ? undefined : forbidden(WORKSHOP_OFF_MESSAGE)),
    (error: unknown) => next(error),
  );
};
