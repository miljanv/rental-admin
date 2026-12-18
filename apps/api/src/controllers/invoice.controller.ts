import type { IssuedInvoiceListQuery } from '@rental-admin/shared';
import type { Request, Response } from 'express';

import { validated } from '../middleware/validate-request';
import * as issuedInvoiceService from '../services/issued-invoice.service';
import { sendSuccess } from '../utils/api-response';

export const listIssuedInvoices = async (req: Request, res: Response): Promise<void> => {
  const query = validated<IssuedInvoiceListQuery>(req, 'query');

  sendSuccess(res, await issuedInvoiceService.listIssuedInvoices(query));
};
