import { issuedInvoiceListQuerySchema } from '@rental-admin/shared';
import { Router } from 'express';

import * as invoiceController from '../controllers/invoice.controller';
import { validateRequest } from '../middleware/validate-request';
import { asyncHandler } from '../utils/async-handler';

/** "Fakture": outgoing invoices as documents. Mounted behind `requireAuth`. */
export const invoiceRouter = Router();

invoiceRouter.get(
  '/issued',
  validateRequest({ query: issuedInvoiceListQuerySchema }),
  asyncHandler(invoiceController.listIssuedInvoices),
);
