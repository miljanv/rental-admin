import { hasMechanicJobTitle } from '@rental-admin/shared';
import type { RequestHandler } from 'express';

import { prisma } from '../config/prisma';
import { forbidden } from '../utils/app-error';
import { currentDriverAccess } from './require-driver-token';

/**
 * After `requireDriverToken`: lets through only a link whose employee holds the mechanic's job
 * title. Checked on every request, so taking the title away closes the workshop at once.
 */
export const requireMechanic: RequestHandler = (req, _res, next) => {
  const { driverId } = currentDriverAccess(req);

  prisma.driver.findUnique({ where: { id: driverId }, select: { jobTitle: true } }).then(
    (driver) => {
      if (!driver || !hasMechanicJobTitle(driver.jobTitle)) {
        next(forbidden('Ovaj link nema pristup radionici.'));
        return;
      }

      next();
    },
    (error: unknown) => next(error),
  );
};
