import {
  sefInvoiceCommentSchema,
  sefInvoiceIdParamsSchema,
  sefInvoiceSendSchema,
  sefPurchaseInvoiceAnswerSchema,
  sefPurchaseInvoiceExpenseSchema,
  sefPurchaseInvoiceIdParamsSchema,
  sefPurchaseInvoiceListQuerySchema,
  sefSalesInvoiceListQuerySchema,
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

sefRouter.get(
  '/invoices',
  validateRequest({ query: sefSalesInvoiceListQuerySchema }),
  asyncHandler(sefController.listSefSalesInvoices),
);

sefRouter.post('/invoices/refresh', asyncHandler(sefController.refreshOpenSefInvoices));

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

sefRouter.get(
  '/invoices/:id/pdf',
  validateRequest({ params: sefInvoiceIdParamsSchema }),
  asyncHandler(sefController.getSefSalesInvoicePdf),
);

sefRouter.get(
  '/invoices/:id/vat-notice',
  validateRequest({ params: sefInvoiceIdParamsSchema }),
  asyncHandler(sefController.getSefVatDeductionNoticePdf),
);

sefRouter.get(
  '/purchase-invoices',
  validateRequest({ query: sefPurchaseInvoiceListQuerySchema }),
  asyncHandler(sefController.listSefPurchaseInvoices),
);

sefRouter.get(
  '/purchase-invoices/:id/pdf',
  validateRequest({ params: sefPurchaseInvoiceIdParamsSchema }),
  asyncHandler(sefController.getSefPurchaseInvoicePdf),
);

sefRouter.post(
  '/purchase-invoices/:id/answer',
  validateRequest({
    params: sefPurchaseInvoiceIdParamsSchema,
    body: sefPurchaseInvoiceAnswerSchema,
  }),
  asyncHandler(sefController.answerSefPurchaseInvoice),
);

sefRouter.get(
  '/purchase-invoices/:id/expense-draft',
  validateRequest({ params: sefPurchaseInvoiceIdParamsSchema }),
  asyncHandler(sefController.getSefPurchaseInvoiceExpenseDraft),
);

sefRouter.post(
  '/purchase-invoices/:id/expense',
  validateRequest({
    params: sefPurchaseInvoiceIdParamsSchema,
    body: sefPurchaseInvoiceExpenseSchema,
  }),
  asyncHandler(sefController.createExpenseFromSefPurchaseInvoice),
);
