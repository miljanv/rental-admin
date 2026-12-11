import {
  sefInvoiceCommentSchema,
  sefInvoiceIdParamsSchema,
  sefInvoiceSendSchema,
  sefSettingsWriteSchema,
  tripIdParamsSchema,
} from '@rental-admin/shared';
import { Router } from 'express';

import * as sefController from '../controllers/sef.controller';
import { validateRequest } from '../middleware/validate-request';
import { asyncHandler } from '../utils/async-handler';

/** Mounted behind `requireAuth` and `requireSefFeature`. */
export const sefRouter = Router();

sefRouter.get('/settings', asyncHandler(sefController.getSefSettings));

sefRouter.put(
  '/settings',
  validateRequest({ body: sefSettingsWriteSchema }),
  asyncHandler(sefController.updateSefSettings),
);

sefRouter.delete('/settings/api-key', asyncHandler(sefController.deleteSefApiKey));

sefRouter.post('/settings/test', asyncHandler(sefController.testSefConnection));

sefRouter.get(
  '/trips/:id',
  validateRequest({ params: tripIdParamsSchema }),
  asyncHandler(sefController.getTripSefState),
);

sefRouter.get(
  '/trips/:id/preview',
  validateRequest({ params: tripIdParamsSchema }),
  asyncHandler(sefController.previewTripSefInvoice),
);

sefRouter.post(
  '/trips/:id/send',
  validateRequest({ params: tripIdParamsSchema, body: sefInvoiceSendSchema }),
  asyncHandler(sefController.sendTripSefInvoice),
);

sefRouter.post(
  '/invoices/:id/refresh',
  validateRequest({ params: sefInvoiceIdParamsSchema }),
  asyncHandler(sefController.refreshSefInvoiceStatus),
);

sefRouter.post(
  '/invoices/:id/cancel',
  validateRequest({ params: sefInvoiceIdParamsSchema, body: sefInvoiceCommentSchema }),
  asyncHandler(sefController.cancelSefInvoice),
);

sefRouter.post(
  '/invoices/:id/storno',
  validateRequest({ params: sefInvoiceIdParamsSchema, body: sefInvoiceCommentSchema }),
  asyncHandler(sefController.stornoSefInvoice),
);
