import type {
  ListPartnersQuery,
  PartnerFavoriteRequest,
  PartnerIdParams,
  PartnerLedgerQuery,
  PartnerWriteRequest,
} from '@rental-admin/shared';
import type { Request, Response } from 'express';

import { validated } from '../middleware/validate-request';
import * as ledgerExportService from '../services/ledger-export.service';
import * as partnerService from '../services/partner.service';
import { sendPaginated, sendSuccess } from '../utils/api-response';
import { sendFile } from '../utils/send-file';

export const listPartners = async (req: Request, res: Response): Promise<void> => {
  const query = validated<ListPartnersQuery>(req, 'query');
  const { partners, pagination } = await partnerService.listPartners(query);

  sendPaginated(res, partners, pagination);
};

export const listPartnerOptions = async (_req: Request, res: Response): Promise<void> => {
  sendSuccess(res, await partnerService.listPartnerOptions());
};

export const getPartner = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<PartnerIdParams>(req, 'params');
  const partner = await partnerService.getPartner(id);

  sendSuccess(res, partner);
};

export const getPartnerLedger = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<PartnerIdParams>(req, 'params');
  const query = validated<PartnerLedgerQuery>(req, 'query');
  const ledger = await partnerService.getPartnerLedger(id, query);

  sendSuccess(res, ledger);
};

export const createPartner = async (req: Request, res: Response): Promise<void> => {
  const body = validated<PartnerWriteRequest>(req, 'body');
  const partner = await partnerService.createPartner(body);

  sendSuccess(res, partner, 201);
};

export const updatePartner = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<PartnerIdParams>(req, 'params');
  const body = validated<PartnerWriteRequest>(req, 'body');
  const partner = await partnerService.updatePartner(id, body);

  sendSuccess(res, partner);
};

export const setPartnerFavorite = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<PartnerIdParams>(req, 'params');
  const { isFavorite } = validated<PartnerFavoriteRequest>(req, 'body');

  sendSuccess(res, await partnerService.setPartnerFavorite(id, isFavorite));
};

export const deletePartner = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<PartnerIdParams>(req, 'params');
  const result = await partnerService.deletePartner(id);

  sendSuccess(res, result);
};

export const exportPartnerLedger = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<PartnerIdParams>(req, 'params');
  const query = validated<PartnerLedgerQuery>(req, 'query');
  sendFile(res, await ledgerExportService.exportPartnerLedger(id, query));
};
