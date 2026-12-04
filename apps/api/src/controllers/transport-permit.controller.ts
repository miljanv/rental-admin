import type {
  AvailableTransportPermitsQuery,
  ListTransportPermitsQuery,
  TransportPermitIdParams,
  TransportPermitReturnRequest,
  TransportPermitWriteRequest,
} from '@rental-admin/shared';
import type { Request, Response } from 'express';

import { validated } from '../middleware/validate-request';
import * as transportPermitService from '../services/transport-permit.service';
import { sendPaginated, sendSuccess } from '../utils/api-response';

export const listTransportPermits = async (req: Request, res: Response): Promise<void> => {
  const query = validated<ListTransportPermitsQuery>(req, 'query');
  const { permits, pagination } = await transportPermitService.listTransportPermits(query);

  sendPaginated(res, permits, pagination);
};

export const listAvailableTransportPermits = async (req: Request, res: Response): Promise<void> => {
  const query = validated<AvailableTransportPermitsQuery>(req, 'query');
  const permits = await transportPermitService.listAvailableTransportPermits(query);

  sendSuccess(res, permits);
};

export const getTransportPermit = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<TransportPermitIdParams>(req, 'params');

  sendSuccess(res, await transportPermitService.getTransportPermit(id));
};

export const createTransportPermit = async (req: Request, res: Response): Promise<void> => {
  const body = validated<TransportPermitWriteRequest>(req, 'body');

  sendSuccess(res, await transportPermitService.createTransportPermit(body), 201);
};

export const updateTransportPermit = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<TransportPermitIdParams>(req, 'params');
  const body = validated<TransportPermitWriteRequest>(req, 'body');

  sendSuccess(res, await transportPermitService.updateTransportPermit(id, body));
};

export const returnTransportPermit = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<TransportPermitIdParams>(req, 'params');
  const body = validated<TransportPermitReturnRequest>(req, 'body');

  sendSuccess(res, await transportPermitService.returnTransportPermit(id, body));
};

export const deleteTransportPermit = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<TransportPermitIdParams>(req, 'params');

  sendSuccess(res, await transportPermitService.deleteTransportPermit(id));
};
