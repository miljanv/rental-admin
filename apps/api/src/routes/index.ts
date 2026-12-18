import { Router } from 'express';
import { openingBalanceRouter } from './opening-balance.routes';

import { driverPortalIpRateLimiter, driverPortalTokenRateLimiter } from '../middleware/rate-limit';
import { requireAuth, requireRole } from '../middleware/require-auth';
import { requireDriverToken } from '../middleware/require-driver-token';
import { requireMechanic } from '../middleware/require-mechanic';
import { requireSefFeature } from '../middleware/require-sef-feature';
import { requireWorkshopFeature } from '../middleware/require-workshop-feature';
import { adminRouter } from './admin.routes';
import { alarmRouter } from './alarm.routes';
import { announcementRouter } from './announcement.routes';
import { analyticsRouter } from './analytics.routes';
import { authRouter } from './auth.routes';
import { companyExpenseRouter } from './company-expense.routes';
import { contractRouter } from './contract.routes';
import { dashboardRouter } from './dashboard.routes';
import { driverPortalRouter } from './driver-portal.routes';
import { driverWorkplaceRouter } from './driver-workplace.routes';
import { driverReportRouter } from './driver-report.routes';
import { companyProfileRouter } from './company-profile.routes';
import { driverRouter } from './driver.routes';
import { fileRouter } from './file.routes';
import { fuelLogRouter } from './fuel-log.routes';
import { healthRouter } from './health.routes';
import { invoiceRouter } from './invoice.routes';
import { organizationRouter } from './organization.routes';
import { partnerRouter } from './partner.routes';
import { paymentCardRouter } from './payment-card.routes';
import { sefRouter } from './sef.routes';
import { supplierRouter } from './supplier.routes';
import { transactionRouter } from './transaction.routes';
import { transportPermitRouter } from './transport-permit.routes';
import { tripRouter } from './trip.routes';
import { userRouter } from './user.routes';
import { vatReturnRouter } from './vat-return.routes';
import { vehicleRouter } from './vehicle.routes';
import { workshopRouter } from './workshop.routes';

/** Everything below is mounted under `/api/v1`. */
export const apiRouter = Router();

apiRouter.use('/health', healthRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/admin', requireAuth, requireRole('SUPERADMIN'), adminRouter);
apiRouter.use('/alarms', requireAuth, alarmRouter);
apiRouter.use('/analytics', requireAuth, analyticsRouter);
apiRouter.use('/announcements', requireAuth, announcementRouter);
apiRouter.use('/company-profile', requireAuth, companyProfileRouter);
apiRouter.use('/expenses', requireAuth, companyExpenseRouter);
apiRouter.use('/contracts', requireAuth, contractRouter);
apiRouter.use('/dashboard', requireAuth, dashboardRouter);
apiRouter.use('/drivers', requireAuth, driverRouter);
apiRouter.use('/driver-reports', requireAuth, driverReportRouter);
apiRouter.use('/driver-workplace', requireAuth, driverWorkplaceRouter);
// Public: drivers open it from a personal link instead of signing in.
apiRouter.use(
  '/driver-portal',
  driverPortalIpRateLimiter,
  driverPortalTokenRateLimiter,
  requireDriverToken,
  driverPortalRouter,
);
// Public like the driver portal, for an employee with the mechanic's job title.
apiRouter.use(
  '/workshop',
  driverPortalIpRateLimiter,
  driverPortalTokenRateLimiter,
  requireDriverToken,
  requireWorkshopFeature,
  requireMechanic,
  workshopRouter,
);
apiRouter.use('/files', requireAuth, fileRouter);
apiRouter.use('/fuel-logs', requireAuth, fuelLogRouter);
apiRouter.use('/invoices', requireAuth, invoiceRouter);
apiRouter.use('/organizations', requireAuth, requireRole('SUPERADMIN'), organizationRouter);
apiRouter.use('/opening-balances', requireAuth, openingBalanceRouter);
apiRouter.use('/partners', requireAuth, partnerRouter);
apiRouter.use('/payment-cards', requireAuth, paymentCardRouter);
apiRouter.use('/sef', requireAuth, requireSefFeature, sefRouter);
apiRouter.use('/suppliers', requireAuth, supplierRouter);
apiRouter.use('/transactions', requireAuth, transactionRouter);
apiRouter.use('/transport-permits', requireAuth, transportPermitRouter);
apiRouter.use('/trips', requireAuth, tripRouter);
apiRouter.use('/users', requireAuth, requireRole('SUPERADMIN'), userRouter);
apiRouter.use('/vat-returns', requireAuth, vatReturnRouter);
apiRouter.use('/vehicles', requireAuth, vehicleRouter);
