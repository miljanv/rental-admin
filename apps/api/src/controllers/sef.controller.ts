import type {
  SefInvoiceCommentRequest,
  SefInvoiceIdParams,
  SefInvoiceSendRequest,
  SefSettingsWriteRequest,
  TripIdParams,
} from '@rental-admin/shared';
import type { Request, Response } from 'express';

import { validated } from '../middleware/validate-request';
import * as sefInvoiceService from '../services/sef-invoice.service';
import * as sefService from '../services/sef.service';
import { sendSuccess } from '../utils/api-response';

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
