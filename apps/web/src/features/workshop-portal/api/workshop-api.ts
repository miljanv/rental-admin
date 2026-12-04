import {
  DRIVER_ACCESS_HEADER,
  type ApiResponse,
  type PreviewUrlResult,
  type VehicleFaultDto,
  type WorkOrderWriteRequest,
  type WorkshopFaultDetailDto,
  type WorkshopFaultDismissRequest,
  type WorkshopFaultFilter,
  type WorkshopSummaryDto,
  type WorkshopVehicleDto,
  type WorkshopVehicleHistoryDto,
  type WorkshopWorkOrderDetailDto,
} from '@rental-admin/shared';

import { apiClient, unwrap } from '@/lib/api-client';

const withToken = (token: string, signal?: AbortSignal) => ({
  headers: { [DRIVER_ACCESS_HEADER]: token },
  signal,
});

const get = async <T>(token: string, path: string, signal?: AbortSignal): Promise<T> => {
  const response = await apiClient.get<ApiResponse<T>>(path, withToken(token, signal));

  return unwrap(response.data);
};

const send = async <T>(
  token: string,
  method: 'post' | 'put',
  path: string,
  body: unknown,
): Promise<T> => {
  const response = await apiClient[method]<ApiResponse<T>>(path, body, withToken(token));

  return unwrap(response.data);
};

const id = (value: string): string => encodeURIComponent(value);

export const fetchWorkshopSummary = (token: string, signal?: AbortSignal) =>
  get<WorkshopSummaryDto>(token, '/workshop/summary', signal);

export const fetchWorkshopFaults = (
  token: string,
  filter: WorkshopFaultFilter,
  signal?: AbortSignal,
) => get<VehicleFaultDto[]>(token, `/workshop/faults?filter=${filter}`, signal);

export const fetchWorkshopFault = (token: string, faultId: string, signal?: AbortSignal) =>
  get<WorkshopFaultDetailDto>(token, `/workshop/faults/${id(faultId)}`, signal);

export const dismissWorkshopFault = (
  token: string,
  faultId: string,
  input: WorkshopFaultDismissRequest,
) => send<WorkshopFaultDetailDto>(token, 'post', `/workshop/faults/${id(faultId)}/dismiss`, input);

export const fetchWorkshopVehicles = (token: string, signal?: AbortSignal) =>
  get<WorkshopVehicleDto[]>(token, '/workshop/vehicles', signal);

export const fetchWorkshopVehicle = (token: string, vehicleId: string, signal?: AbortSignal) =>
  get<WorkshopVehicleHistoryDto>(token, `/workshop/vehicles/${id(vehicleId)}`, signal);

export const fetchWorkOrder = (token: string, workOrderId: string, signal?: AbortSignal) =>
  get<WorkshopWorkOrderDetailDto>(token, `/workshop/work-orders/${id(workOrderId)}`, signal);

export const createWorkOrder = (token: string, input: WorkOrderWriteRequest) =>
  send<WorkshopWorkOrderDetailDto>(token, 'post', '/workshop/work-orders', input);

export const updateWorkOrder = (token: string, workOrderId: string, input: WorkOrderWriteRequest) =>
  send<WorkshopWorkOrderDetailDto>(token, 'put', `/workshop/work-orders/${id(workOrderId)}`, input);

export const fetchWorkshopFilePreview = (token: string, fileId: string) =>
  get<PreviewUrlResult>(token, `/workshop/files/${id(fileId)}/preview`);
