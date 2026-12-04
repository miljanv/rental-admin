import {
  workOrderWriteSchema,
  workshopFaultDismissSchema,
  workshopFaultListQuerySchema,
  workshopFaultParamsSchema,
  workshopVehicleParamsSchema,
  workshopWorkOrderParamsSchema,
} from '@rental-admin/shared';
import { Router } from 'express';

import * as workshopController from '../controllers/workshop.controller';
import { validateRequest } from '../middleware/validate-request';
import { fileIdParamsSchema } from '../schemas/file.schema';
import { asyncHandler } from '../utils/async-handler';

/**
 * Mounted behind `requireDriverToken` and `requireMechanic`: the workshop portal of an employee
 * with the mechanic's job title.
 */
export const workshopRouter = Router();

workshopRouter.get('/summary', asyncHandler(workshopController.getSummary));

workshopRouter.get(
  '/faults',
  validateRequest({ query: workshopFaultListQuerySchema }),
  asyncHandler(workshopController.listFaults),
);

workshopRouter.get(
  '/faults/:id',
  validateRequest({ params: workshopFaultParamsSchema }),
  asyncHandler(workshopController.getFault),
);

workshopRouter.post(
  '/faults/:id/dismiss',
  validateRequest({ params: workshopFaultParamsSchema, body: workshopFaultDismissSchema }),
  asyncHandler(workshopController.dismissFault),
);

workshopRouter.get(
  '/files/:id/preview',
  validateRequest({ params: fileIdParamsSchema }),
  asyncHandler(workshopController.previewFile),
);

workshopRouter.get('/vehicles', asyncHandler(workshopController.listVehicles));

workshopRouter.get(
  '/vehicles/:id',
  validateRequest({ params: workshopVehicleParamsSchema }),
  asyncHandler(workshopController.getVehicle),
);

workshopRouter.post(
  '/work-orders',
  validateRequest({ body: workOrderWriteSchema }),
  asyncHandler(workshopController.createWorkOrder),
);

workshopRouter.get(
  '/work-orders/:id',
  validateRequest({ params: workshopWorkOrderParamsSchema }),
  asyncHandler(workshopController.getWorkOrder),
);

workshopRouter.put(
  '/work-orders/:id',
  validateRequest({ params: workshopWorkOrderParamsSchema, body: workOrderWriteSchema }),
  asyncHandler(workshopController.updateWorkOrder),
);
