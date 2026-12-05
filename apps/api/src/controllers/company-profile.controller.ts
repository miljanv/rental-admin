import type { CompanyProfileWriteRequest } from '@rental-admin/shared';
import type { Request, Response } from 'express';

import { validated } from '../middleware/validate-request';
import * as companyProfileService from '../services/company-profile.service';
import { sendSuccess } from '../utils/api-response';

export const getCompanyProfile = async (_req: Request, res: Response): Promise<void> => {
  sendSuccess(res, await companyProfileService.getCompanyProfile());
};

export const updateCompanyProfile = async (req: Request, res: Response): Promise<void> => {
  const body = validated<CompanyProfileWriteRequest>(req, 'body');

  sendSuccess(res, await companyProfileService.updateCompanyProfile(body));
};
