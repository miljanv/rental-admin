import type {
  SefInvoiceCommentRequest,
  SefInvoiceIdParams,
  SefInvoiceSendRequest,
  SefPurchaseInvoiceAnswerRequest,
  SefPurchaseInvoiceExpenseRequest,
  SefPurchaseInvoiceIdParams,
  SefPurchaseInvoiceListQuery,
  SefSalesInvoiceListQuery,
  SefSettingsWriteRequest,
  TripIdParams,
} from '@rental-admin/shared';
import type { Request, Response } from 'express';

import { validated } from '../middleware/validate-request';
import * as sefInvoiceService from '../services/sef-invoice.service';
import * as sefPurchaseInvoiceService from '../services/sef-purchase-invoice.service';
import * as sefService from '../services/sef.service';
import { sendPaginated, sendSuccess } from '../utils/api-response';
import { buildContentDisposition } from '../utils/storage-key';

export const getSefSettings = async (_req: Request, res: Response): Promise<void> => {
  sendSuccess(res, await sefService.getSefSettings());
};

export const updateSefSettings = async (req: Request, res: Response): Promise<void> => {
  const body = validated<SefSettingsWriteRequest>(req, 'body');

  sendSuccess(res, await sefService.updateSefSettings(body));
};

export const deleteSefApiKey = async (_req: Request, res: Response): Promise<void> => {
  sendSuccess(res, await sefService.deleteSefApiKey());
};

export const testSefConnection = async (_req: Request, res: Response): Promise<void> => {
  sendSuccess(res, await sefService.testSefConnection());
};

export const listSefSalesInvoices = async (req: Request, res: Response): Promise<void> => {
  const query = validated<SefSalesInvoiceListQuery>(req, 'query');
  const { invoices, pagination } = await sefInvoiceService.listSefSalesInvoices(query);

  sendPaginated(res, invoices, pagination);
};

export const refreshOpenSefInvoices = async (_req: Request, res: Response): Promise<void> => {
  sendSuccess(res, await sefInvoiceService.refreshOpenSefInvoices());
};

export const getTripSefState = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<TripIdParams>(req, 'params');

  sendSuccess(res, await sefInvoiceService.getTripSefState(id));
};

export const previewTripSefInvoice = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<TripIdParams>(req, 'params');

  sendSuccess(res, await sefInvoiceService.previewTripSefInvoice(id));
};

export const sendTripSefInvoice = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<TripIdParams>(req, 'params');
  const references = validated<SefInvoiceSendRequest>(req, 'body');

  sendSuccess(res, await sefInvoiceService.sendTripSefInvoice(id, references));
};

export const refreshSefInvoiceStatus = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<SefInvoiceIdParams>(req, 'params');

  sendSuccess(res, await sefInvoiceService.refreshSefInvoiceStatus(id));
};

export const cancelSefInvoice = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<SefInvoiceIdParams>(req, 'params');
  const { comment } = validated<SefInvoiceCommentRequest>(req, 'body');

  sendSuccess(res, await sefInvoiceService.cancelSefInvoice(id, comment));
};

export const stornoSefInvoice = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<SefInvoiceIdParams>(req, 'params');
  const { comment } = validated<SefInvoiceCommentRequest>(req, 'body');

  sendSuccess(res, await sefInvoiceService.stornoSefInvoice(id, comment));
};

export const getSefSalesInvoicePdf = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<SefInvoiceIdParams>(req, 'params');
  const file = await sefInvoiceService.getSefSalesInvoicePdf(id);

  res.status(200);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', buildContentDisposition(file.fileName));
  res.setHeader('Content-Length', String(file.content.length));
  res.end(file.content);
};

export const getSefVatDeductionNoticePdf = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<SefInvoiceIdParams>(req, 'params');
  const file = await sefInvoiceService.getSefVatDeductionNoticePdf(id);

  res.status(200);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', buildContentDisposition(file.fileName));
  res.setHeader('Content-Length', String(file.content.length));
  res.end(file.content);
};

export const listSefPurchaseInvoices = async (req: Request, res: Response): Promise<void> => {
  const query = validated<SefPurchaseInvoiceListQuery>(req, 'query');

  sendSuccess(res, await sefPurchaseInvoiceService.listSefPurchaseInvoices(query));
};

export const getSefPurchaseInvoicePdf = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<SefPurchaseInvoiceIdParams>(req, 'params');
  const file = await sefPurchaseInvoiceService.getSefPurchaseInvoicePdf(id);

  res.status(200);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', buildContentDisposition(file.fileName));
  res.setHeader('Content-Length', String(file.content.length));
  res.end(file.content);
};

export const answerSefPurchaseInvoice = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<SefPurchaseInvoiceIdParams>(req, 'params');
  const answer = validated<SefPurchaseInvoiceAnswerRequest>(req, 'body');

  sendSuccess(res, await sefPurchaseInvoiceService.answerSefPurchaseInvoice(id, answer));
};

export const getSefPurchaseInvoiceExpenseDraft = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { id } = validated<SefPurchaseInvoiceIdParams>(req, 'params');

  sendSuccess(res, await sefPurchaseInvoiceService.getSefPurchaseInvoiceExpenseDraft(id));
};

export const createExpenseFromSefPurchaseInvoice = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { id } = validated<SefPurchaseInvoiceIdParams>(req, 'params');
  const body = validated<SefPurchaseInvoiceExpenseRequest>(req, 'body');

  sendSuccess(
    res,
    await sefPurchaseInvoiceService.createExpenseFromSefPurchaseInvoice(id, body),
    201,
  );
};
