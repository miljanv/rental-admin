import type { RequestHandler } from 'express';

import { prismaUnscoped } from '../config/prisma';
import { forbidden } from '../utils/app-error';
import { getTenantContext } from '../utils/tenant-context';

const SEF_OFF_MESSAGE = 'SEF nije uključen za ovu firmu.';

/** True when the organization has the paid SEF extra switched on. */
export const isSefEnabled = async (organizationId: string): Promise<boolean> => {
  const organization = await prismaUnscoped.organization.findUnique({
    where: { id: organizationId },
    select: { sefEnabled: true },
  });

  return organization?.sefEnabled ?? false;
};

/**
 * Lets a request through only when the organization pays for SEF. Checked on every request, so
 * switching it off in the superadmin panel takes effect at once; the saved key stays.
 */
export const requireSefFeature: RequestHandler = (_req, _res, next) => {
  const organizationId = getTenantContext()?.organizationId ?? null;

  if (!organizationId) {
    next(forbidden(SEF_OFF_MESSAGE));
    return;
  }

  isSefEnabled(organizationId).then(
    (enabled) => next(enabled ? undefined : forbidden(SEF_OFF_MESSAGE)),
    (error: unknown) => next(error),
  );
};
