import { companyProfileWriteSchema } from '@rental-admin/shared';
import { Router } from 'express';

import * as companyProfileController from '../controllers/company-profile.controller';
import { validateRequest } from '../middleware/validate-request';
import { asyncHandler } from '../utils/async-handler';

export const companyProfileRouter = Router();

companyProfileRouter.get('/', asyncHandler(companyProfileController.getCompanyProfile));

companyProfileRouter.put(
  '/',
  validateRequest({ body: companyProfileWriteSchema }),
  asyncHandler(companyProfileController.updateCompanyProfile),
);
