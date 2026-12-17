import { Router } from 'express';

import * as partnerController from '../controllers/partner.controller';
import { validateRequest } from '../middleware/validate-request';
import {
  listPartnersQuerySchema,
  partnerFavoriteSchema,
  partnerLedgerQuerySchema,
  partnerIdParamsSchema,
  partnerWriteSchema,
} from '../schemas/partner.schema';
import { asyncHandler } from '../utils/async-handler';

export const partnerRouter = Router();

partnerRouter.get(
  '/',
  validateRequest({ query: listPartnersQuerySchema }),
  asyncHandler(partnerController.listPartners),
);

// Before '/:id', or "options" would be read as an id.
partnerRouter.get('/options', asyncHandler(partnerController.listPartnerOptions));

partnerRouter.post(
  '/',
  validateRequest({ body: partnerWriteSchema }),
  asyncHandler(partnerController.createPartner),
);

partnerRouter.get(
  '/:id',
  validateRequest({ params: partnerIdParamsSchema }),
  asyncHandler(partnerController.getPartner),
);

partnerRouter.get(
  '/:id/ledger/export',
  validateRequest({ params: partnerIdParamsSchema, query: partnerLedgerQuerySchema }),
  asyncHandler(partnerController.exportPartnerLedger),
);

partnerRouter.get(
  '/:id/ledger',
  validateRequest({ params: partnerIdParamsSchema, query: partnerLedgerQuerySchema }),
  asyncHandler(partnerController.getPartnerLedger),
);

partnerRouter.patch(
  '/:id',
  validateRequest({ params: partnerIdParamsSchema, body: partnerWriteSchema }),
  asyncHandler(partnerController.updatePartner),
);

partnerRouter.patch(
  '/:id/favorite',
  validateRequest({ params: partnerIdParamsSchema, body: partnerFavoriteSchema }),
  asyncHandler(partnerController.setPartnerFavorite),
);

partnerRouter.delete(
  '/:id',
  validateRequest({ params: partnerIdParamsSchema }),
  asyncHandler(partnerController.deletePartner),
);
