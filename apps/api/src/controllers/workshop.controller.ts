import type {
  VehicleIdParams,
  WorkOrderWriteRequest,
  WorkshopFaultDismissRequest,
  WorkshopFaultListQuery,
  WorkshopFaultParams,
  WorkshopVehicleParams,
  WorkshopWorkOrderParams,
} from '@rental-admin/shared';
import type { Request, Response } from 'express';

import { currentDriverAccess } from '../middleware/require-driver-token';
import { validated } from '../middleware/validate-request';
import * as workshopService from '../services/workshop.service';
import { sendSuccess } from '../utils/api-response';

// --- Workshop portal (acts for the mechanic of the link) -------------------

export const getSummary = async (_req: Request, res: Response): Promise<void> => {
  sendSuccess(res, await workshopService.getWorkshopSummary());
};

export const listFaults = async (req: Request, res: Response): Promise<void> => {
  const query = validated<WorkshopFaultListQuery>(req, 'query');

  sendSuccess(res, await workshopService.listWorkshopFaults(query));
};

export const getFault = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<WorkshopFaultParams>(req, 'params');

  sendSuccess(res, await workshopService.getWorkshopFault(id));
};

export const dismissFault = async (req: Request, res: Response): Promise<void> => {
  const { driverId } = currentDriverAccess(req);
  const { id } = validated<WorkshopFaultParams>(req, 'params');
  const body = validated<WorkshopFaultDismissRequest>(req, 'body');

  sendSuccess(res, await workshopService.dismissFault(driverId, id, body));
};

export const previewFile = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<{ id: string }>(req, 'params');

  sendSuccess(res, await workshopService.createWorkshopFilePreview(id));
};

export const listVehicles = async (_req: Request, res: Response): Promise<void> => {
  sendSuccess(res, await workshopService.listWorkshopVehicles());
};

export const getVehicle = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<WorkshopVehicleParams>(req, 'params');

  sendSuccess(res, await workshopService.getWorkshopVehicleHistory(id));
};

export const getWorkOrder = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<WorkshopWorkOrderParams>(req, 'params');

  sendSuccess(res, await workshopService.getWorkOrder(id));
};

export const createWorkOrder = async (req: Request, res: Response): Promise<void> => {
  const { driverId } = currentDriverAccess(req);
  const body = validated<WorkOrderWriteRequest>(req, 'body');

  sendSuccess(res, await workshopService.createWorkOrder(driverId, body), 201);
};

export const updateWorkOrder = async (req: Request, res: Response): Promise<void> => {
  const { driverId } = currentDriverAccess(req);
  const { id } = validated<WorkshopWorkOrderParams>(req, 'params');
  const body = validated<WorkOrderWriteRequest>(req, 'body');

  sendSuccess(res, await workshopService.updateWorkOrder(driverId, id, body));
};

// --- Office ------------------------------------------------------------------

export const listVehicleWorkOrders = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<VehicleIdParams>(req, 'params');

  sendSuccess(res, await workshopService.listVehicleWorkOrders(id));
};

export const markVehicleWorkshopSeen = async (req: Request, res: Response): Promise<void> => {
  const { id } = validated<VehicleIdParams>(req, 'params');

  sendSuccess(res, await workshopService.markVehicleWorkshopSeen(id));
};

export const listVehicleOffRoadWarnings = async (_req: Request, res: Response): Promise<void> => {
  sendSuccess(res, await workshopService.listVehicleOffRoadWarnings());
};
