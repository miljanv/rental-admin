import { Router } from 'express';

import * as companyExpenseController from '../controllers/company-expense.controller';
import * as fuelLogController from '../controllers/fuel-log.controller';
import * as tachographCalibrationController from '../controllers/tachograph-calibration.controller';
import * as vehicleInspectionController from '../controllers/vehicle-inspection.controller';
import * as vehicleDocumentController from '../controllers/vehicle-document.controller';
import * as vehicleMaintenanceController from '../controllers/vehicle-maintenance.controller';
import * as vehicleSafetyEquipmentController from '../controllers/vehicle-safety-equipment.controller';
import * as vehicleTripsController from '../controllers/vehicle-trips.controller';
import * as vehicleController from '../controllers/vehicle.controller';
import * as workshopController from '../controllers/workshop.controller';
import { requireRole } from '../middleware/require-auth';
import { requireWorkshopFeature } from '../middleware/require-workshop-feature';
import { validateRequest } from '../middleware/validate-request';
import {
  companyExpenseParamsSchema,
  listCompanyExpensesQuerySchema,
} from '../schemas/company-expense.schema';
import {
  fuelLogParamsSchema,
  fuelLogWriteSchema,
  listFuelLogsQuerySchema,
} from '../schemas/fuel-log.schema';
import {
  expiringCalibrationsQuerySchema,
  tachographCalibrationParamsSchema,
  tachographCalibrationWriteSchema,
} from '../schemas/tachograph-calibration.schema';
import {
  vehicleDocumentParamsSchema,
  vehicleDocumentWriteSchema,
} from '../schemas/vehicle-document.schema';
import {
  listVehicleMaintenanceQuerySchema,
  maintenanceCostSummaryQuerySchema,
  vehicleMaintenanceParamsSchema,
  vehicleMaintenanceWriteSchema,
} from '../schemas/vehicle-maintenance.schema';
import {
  expiringInspectionsQuerySchema,
  vehicleInspectionParamsSchema,
  vehicleInspectionWriteSchema,
} from '../schemas/vehicle-inspection.schema';
import {
  expiringSafetyEquipmentQuerySchema,
  vehicleSafetyEquipmentParamsSchema,
  vehicleSafetyEquipmentWriteSchema,
} from '../schemas/vehicle-safety-equipment.schema';
import { vehicleTripsQuerySchema } from '../schemas/vehicle-trips.schema';
import {
  listVehiclesQuerySchema,
  vehicleEnabledWriteSchema,
  vehicleIdParamsSchema,
  vehicleOptionsQuerySchema,
  vehicleWriteSchema,
} from '../schemas/vehicle.schema';
import { asyncHandler } from '../utils/async-handler';

export const vehicleRouter = Router();

vehicleRouter.get(
  '/',
  validateRequest({ query: listVehiclesQuerySchema }),
  asyncHandler(vehicleController.listVehicles),
);

// Before '/:id', or "options" would be read as an id.
vehicleRouter.get(
  '/options',
  validateRequest({ query: vehicleOptionsQuerySchema }),
  asyncHandler(vehicleController.listVehicleOptions),
);

vehicleRouter.post(
  '/',
  validateRequest({ body: vehicleWriteSchema }),
  asyncHandler(vehicleController.createVehicle),
);

// Static/collection routes MUST be declared before the `/:id` routes to avoid
// "expiring-inspections" being captured as an :id param.
vehicleRouter.get(
  '/expiring-inspections',
  validateRequest({ query: expiringInspectionsQuerySchema }),
  asyncHandler(vehicleInspectionController.listExpiringInspections),
);

vehicleRouter.get(
  '/expiring-calibrations',
  validateRequest({ query: expiringCalibrationsQuerySchema }),
  asyncHandler(tachographCalibrationController.listExpiringCalibrations),
);

vehicleRouter.get(
  '/expiring-safety-equipment',
  validateRequest({ query: expiringSafetyEquipmentQuerySchema }),
  asyncHandler(vehicleSafetyEquipmentController.listExpiringSafetyEquipment),
);

vehicleRouter.get(
  '/maintenance-cost-summary',
  validateRequest({ query: maintenanceCostSummaryQuerySchema }),
  asyncHandler(vehicleMaintenanceController.getMaintenanceCostSummary),
);

vehicleRouter.get(
  '/:id/inspections',
  validateRequest({ params: vehicleIdParamsSchema }),
  asyncHandler(vehicleInspectionController.listVehicleInspections),
);

vehicleRouter.post(
  '/:id/inspections',
  validateRequest({ params: vehicleIdParamsSchema, body: vehicleInspectionWriteSchema }),
  asyncHandler(vehicleInspectionController.createVehicleInspection),
);

vehicleRouter.get(
  '/:id/inspections/:inspectionId',
  validateRequest({ params: vehicleInspectionParamsSchema }),
  asyncHandler(vehicleInspectionController.getVehicleInspection),
);

vehicleRouter.patch(
  '/:id/inspections/:inspectionId',
  validateRequest({ params: vehicleInspectionParamsSchema, body: vehicleInspectionWriteSchema }),
  asyncHandler(vehicleInspectionController.updateVehicleInspection),
);

vehicleRouter.delete(
  '/:id/inspections/:inspectionId',
  validateRequest({ params: vehicleInspectionParamsSchema }),
  asyncHandler(vehicleInspectionController.deleteVehicleInspection),
);

vehicleRouter.get(
  '/:id/calibrations',
  validateRequest({ params: vehicleIdParamsSchema }),
  asyncHandler(tachographCalibrationController.listTachographCalibrations),
);

vehicleRouter.post(
  '/:id/calibrations',
  validateRequest({ params: vehicleIdParamsSchema, body: tachographCalibrationWriteSchema }),
  asyncHandler(tachographCalibrationController.createTachographCalibration),
);

vehicleRouter.get(
  '/:id/calibrations/:calibrationId',
  validateRequest({ params: tachographCalibrationParamsSchema }),
  asyncHandler(tachographCalibrationController.getTachographCalibration),
);

vehicleRouter.patch(
  '/:id/calibrations/:calibrationId',
  validateRequest({
    params: tachographCalibrationParamsSchema,
    body: tachographCalibrationWriteSchema,
  }),
  asyncHandler(tachographCalibrationController.updateTachographCalibration),
);

vehicleRouter.delete(
  '/:id/calibrations/:calibrationId',
  validateRequest({ params: tachographCalibrationParamsSchema }),
  asyncHandler(tachographCalibrationController.deleteTachographCalibration),
);

vehicleRouter.get(
  '/:id/safety-equipment',
  validateRequest({ params: vehicleIdParamsSchema }),
  asyncHandler(vehicleSafetyEquipmentController.listVehicleSafetyEquipment),
);

vehicleRouter.post(
  '/:id/safety-equipment',
  validateRequest({ params: vehicleIdParamsSchema, body: vehicleSafetyEquipmentWriteSchema }),
  asyncHandler(vehicleSafetyEquipmentController.createVehicleSafetyEquipment),
);

vehicleRouter.get(
  '/:id/safety-equipment/:equipmentId',
  validateRequest({ params: vehicleSafetyEquipmentParamsSchema }),
  asyncHandler(vehicleSafetyEquipmentController.getVehicleSafetyEquipment),
);

vehicleRouter.patch(
  '/:id/safety-equipment/:equipmentId',
  validateRequest({
    params: vehicleSafetyEquipmentParamsSchema,
    body: vehicleSafetyEquipmentWriteSchema,
  }),
  asyncHandler(vehicleSafetyEquipmentController.updateVehicleSafetyEquipment),
);

vehicleRouter.delete(
  '/:id/safety-equipment/:equipmentId',
  validateRequest({ params: vehicleSafetyEquipmentParamsSchema }),
  asyncHandler(vehicleSafetyEquipmentController.deleteVehicleSafetyEquipment),
);

vehicleRouter.get(
  '/:id/fuel-logs',
  validateRequest({ params: vehicleIdParamsSchema, query: listFuelLogsQuerySchema }),
  asyncHandler(fuelLogController.listVehicleFuelLogs),
);

vehicleRouter.post(
  '/:id/fuel-logs',
  validateRequest({ params: vehicleIdParamsSchema, body: fuelLogWriteSchema }),
  asyncHandler(fuelLogController.createVehicleFuelLog),
);

vehicleRouter.get(
  '/:id/fuel-logs/:fuelLogId',
  validateRequest({ params: fuelLogParamsSchema }),
  asyncHandler(fuelLogController.getVehicleFuelLog),
);

vehicleRouter.patch(
  '/:id/fuel-logs/:fuelLogId',
  validateRequest({ params: fuelLogParamsSchema, body: fuelLogWriteSchema }),
  asyncHandler(fuelLogController.updateVehicleFuelLog),
);

vehicleRouter.delete(
  '/:id/fuel-logs/:fuelLogId',
  validateRequest({ params: fuelLogParamsSchema }),
  asyncHandler(fuelLogController.deleteVehicleFuelLog),
);

vehicleRouter.post(
  '/:id/workshop-seen',
  validateRequest({ params: vehicleIdParamsSchema }),
  asyncHandler(workshopController.markVehicleWorkshopSeen),
);

vehicleRouter.get(
  '/:id/work-orders',
  requireWorkshopFeature,
  validateRequest({ params: vehicleIdParamsSchema }),
  asyncHandler(workshopController.listVehicleWorkOrders),
);

vehicleRouter.get(
  '/:id/maintenance',
  validateRequest({ params: vehicleIdParamsSchema, query: listVehicleMaintenanceQuerySchema }),
  asyncHandler(vehicleMaintenanceController.listVehicleMaintenance),
);

vehicleRouter.post(
  '/:id/maintenance',
  validateRequest({ params: vehicleIdParamsSchema, body: vehicleMaintenanceWriteSchema }),
  asyncHandler(vehicleMaintenanceController.createVehicleMaintenance),
);

vehicleRouter.get(
  '/:id/maintenance/:maintenanceId',
  validateRequest({ params: vehicleMaintenanceParamsSchema }),
  asyncHandler(vehicleMaintenanceController.getVehicleMaintenance),
);

vehicleRouter.patch(
  '/:id/maintenance/:maintenanceId',
  validateRequest({ params: vehicleMaintenanceParamsSchema, body: vehicleMaintenanceWriteSchema }),
  asyncHandler(vehicleMaintenanceController.updateVehicleMaintenance),
);

vehicleRouter.delete(
  '/:id/maintenance/:maintenanceId',
  validateRequest({ params: vehicleMaintenanceParamsSchema }),
  asyncHandler(vehicleMaintenanceController.deleteVehicleMaintenance),
);

vehicleRouter.get(
  '/:id/expenses',
  validateRequest({ params: vehicleIdParamsSchema, query: listCompanyExpensesQuerySchema }),
  asyncHandler(companyExpenseController.listVehicleCompanyExpenses),
);

vehicleRouter.get(
  '/:id/expenses/:expenseId',
  validateRequest({ params: companyExpenseParamsSchema }),
  asyncHandler(companyExpenseController.getVehicleCompanyExpense),
);

vehicleRouter.get(
  '/:id/trips-summary',
  validateRequest({ params: vehicleIdParamsSchema, query: vehicleTripsQuerySchema }),
  asyncHandler(vehicleTripsController.getVehicleTripsSummary),
);

vehicleRouter.get(
  '/:id/documents',
  validateRequest({ params: vehicleIdParamsSchema }),
  asyncHandler(vehicleDocumentController.listVehicleDocuments),
);

vehicleRouter.post(
  '/:id/documents',
  validateRequest({ params: vehicleIdParamsSchema, body: vehicleDocumentWriteSchema }),
  asyncHandler(vehicleDocumentController.createVehicleDocument),
);

vehicleRouter.get(
  '/:id/documents/:documentId',
  validateRequest({ params: vehicleDocumentParamsSchema }),
  asyncHandler(vehicleDocumentController.getVehicleDocument),
);

vehicleRouter.patch(
  '/:id/documents/:documentId',
  validateRequest({ params: vehicleDocumentParamsSchema, body: vehicleDocumentWriteSchema }),
  asyncHandler(vehicleDocumentController.updateVehicleDocument),
);

vehicleRouter.delete(
  '/:id/documents/:documentId',
  validateRequest({ params: vehicleDocumentParamsSchema }),
  asyncHandler(vehicleDocumentController.deleteVehicleDocument),
);

vehicleRouter.get(
  '/:id',
  validateRequest({ params: vehicleIdParamsSchema }),
  asyncHandler(vehicleController.getVehicle),
);

vehicleRouter.patch(
  '/:id',
  validateRequest({ params: vehicleIdParamsSchema, body: vehicleWriteSchema }),
  asyncHandler(vehicleController.updateVehicle),
);

vehicleRouter.patch(
  '/:id/enabled',
  requireRole('SUPERADMIN'),
  validateRequest({ params: vehicleIdParamsSchema, body: vehicleEnabledWriteSchema }),
  asyncHandler(vehicleController.setVehicleEnabled),
);

vehicleRouter.delete(
  '/:id',
  validateRequest({ params: vehicleIdParamsSchema }),
  asyncHandler(vehicleController.deleteVehicle),
);
