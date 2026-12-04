import { Router } from 'express';

import * as transportPermitController from '../controllers/transport-permit.controller';
import { validateRequest } from '../middleware/validate-request';
import {
  availableTransportPermitsQuerySchema,
  listTransportPermitsQuerySchema,
  transportPermitIdParamsSchema,
  transportPermitReturnSchema,
  transportPermitWriteSchema,
} from '../schemas/transport-permit.schema';
import { asyncHandler } from '../utils/async-handler';

export const transportPermitRouter = Router();

transportPermitRouter.get(
  '/',
  validateRequest({ query: listTransportPermitsQuerySchema }),
  asyncHandler(transportPermitController.listTransportPermits),
);

transportPermitRouter.get(
  '/available',
  validateRequest({ query: availableTransportPermitsQuerySchema }),
  asyncHandler(transportPermitController.listAvailableTransportPermits),
);

transportPermitRouter.post(
  '/',
  validateRequest({ body: transportPermitWriteSchema }),
  asyncHandler(transportPermitController.createTransportPermit),
);

transportPermitRouter.get(
  '/:id',
  validateRequest({ params: transportPermitIdParamsSchema }),
  asyncHandler(transportPermitController.getTransportPermit),
);

transportPermitRouter.patch(
  '/:id',
  validateRequest({ params: transportPermitIdParamsSchema, body: transportPermitWriteSchema }),
  asyncHandler(transportPermitController.updateTransportPermit),
);

transportPermitRouter.post(
  '/:id/return',
  validateRequest({ params: transportPermitIdParamsSchema, body: transportPermitReturnSchema }),
  asyncHandler(transportPermitController.returnTransportPermit),
);

transportPermitRouter.delete(
  '/:id',
  validateRequest({ params: transportPermitIdParamsSchema }),
  asyncHandler(transportPermitController.deleteTransportPermit),
);
