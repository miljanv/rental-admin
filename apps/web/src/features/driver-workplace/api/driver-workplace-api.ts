import type {
  ApiResponse,
  DriverFuelEntryDto,
  DriverFuelEntryOfficeEditRequest,
  DriverFuelEntryReviewRequest,
  DriverFuelEntryStatus,
  DriverToolAttentionDto,
  DriverToolDto,
  DriverToolOfficeActionRequest,
  DriverToolWriteRequest,
  DriverWorkplacePendingDto,
  VehicleFaultDto,
  VehicleFaultOfficeEditRequest,
  VehicleFaultStatus,
  VehicleFaultUpdateRequest,
  VehicleOffRoadWarningDto,
  VehicleWorkOrderDto,
} from '@rental-admin/shared';

import { apiClient, unwrap } from '@/lib/api-client';

export const fetchVehicleFaults = async (
  status: VehicleFaultStatus | undefined,
  signal?: AbortSignal,
): Promise<VehicleFaultDto[]> => {
  const response = await apiClient.get<ApiResponse<VehicleFaultDto[]>>('/driver-workplace/faults', {
    params: status ? { status } : {},
    signal,
  });

  return unwrap(response.data);
};

/** Reports on one vehicle that were checked and closed as "not a fault", without a work order. */
export const fetchVehicleFaultChecks = async (
  vehicleId: string,
  signal?: AbortSignal,
): Promise<VehicleFaultDto[]> => {
  const response = await apiClient.get<ApiResponse<VehicleFaultDto[]>>('/driver-workplace/faults', {
    params: { vehicleId, status: 'NOT_A_FAULT' },
    signal,
  });

  return unwrap(response.data);
};

export const updateVehicleFault = async (
  id: string,
  input: VehicleFaultUpdateRequest,
): Promise<VehicleFaultDto> => {
  const response = await apiClient.patch<ApiResponse<VehicleFaultDto>>(
    `/driver-workplace/faults/${encodeURIComponent(id)}`,
    input,
  );

  return unwrap(response.data);
};

/** Corrects what the driver reported (vehicle, km, date, text, photo). */
export const editVehicleFault = async (
  id: string,
  input: VehicleFaultOfficeEditRequest,
): Promise<VehicleFaultDto> => {
  const response = await apiClient.put<ApiResponse<VehicleFaultDto>>(
    `/driver-workplace/faults/${encodeURIComponent(id)}/report`,
    input,
  );

  return unwrap(response.data);
};

export const fetchDriverFuelEntries = async (
  status: DriverFuelEntryStatus | undefined,
  signal?: AbortSignal,
): Promise<DriverFuelEntryDto[]> => {
  const response = await apiClient.get<ApiResponse<DriverFuelEntryDto[]>>(
    '/driver-workplace/fuel-entries',
    { params: status ? { status } : {}, signal },
  );

  return unwrap(response.data);
};

/** Corrects a pending entry for the driver. */
export const editDriverFuelEntry = async (
  id: string,
  input: DriverFuelEntryOfficeEditRequest,
): Promise<DriverFuelEntryDto> => {
  const response = await apiClient.put<ApiResponse<DriverFuelEntryDto>>(
    `/driver-workplace/fuel-entries/${encodeURIComponent(id)}`,
    input,
  );

  return unwrap(response.data);
};

export const reviewDriverFuelEntry = async (
  id: string,
  input: DriverFuelEntryReviewRequest,
): Promise<DriverFuelEntryDto> => {
  const response = await apiClient.post<ApiResponse<DriverFuelEntryDto>>(
    `/driver-workplace/fuel-entries/${encodeURIComponent(id)}/review`,
    input,
  );

  return unwrap(response.data);
};

export const fetchWorkplacePending = async (
  signal?: AbortSignal,
): Promise<DriverWorkplacePendingDto> => {
  const response = await apiClient.get<ApiResponse<DriverWorkplacePendingDto>>(
    '/driver-workplace/pending-count',
    { signal },
  );

  return unwrap(response.data);
};

const toolsPath = (driverId: string, toolId?: string): string =>
  `/drivers/${encodeURIComponent(driverId)}/tools${toolId ? `/${encodeURIComponent(toolId)}` : ''}`;

export const fetchDriverTools = async (
  driverId: string,
  signal?: AbortSignal,
): Promise<DriverToolDto[]> => {
  const response = await apiClient.get<ApiResponse<DriverToolDto[]>>(toolsPath(driverId), {
    signal,
  });

  return unwrap(response.data);
};

export const createDriverTool = async (
  driverId: string,
  input: DriverToolWriteRequest,
): Promise<DriverToolDto> => {
  const response = await apiClient.post<ApiResponse<DriverToolDto>>(toolsPath(driverId), input);

  return unwrap(response.data);
};

export const updateDriverTool = async (
  driverId: string,
  toolId: string,
  input: DriverToolWriteRequest,
): Promise<DriverToolDto> => {
  const response = await apiClient.put<ApiResponse<DriverToolDto>>(
    toolsPath(driverId, toolId),
    input,
  );

  return unwrap(response.data);
};

export const applyDriverToolAction = async (
  driverId: string,
  toolId: string,
  input: DriverToolOfficeActionRequest,
): Promise<DriverToolDto> => {
  const response = await apiClient.post<ApiResponse<DriverToolDto>>(
    `${toolsPath(driverId, toolId)}/action`,
    input,
  );

  return unwrap(response.data);
};

export const deleteDriverTool = async (driverId: string, toolId: string): Promise<void> => {
  await apiClient.delete(toolsPath(driverId, toolId));
};

export const fetchToolsNeedingOffice = async (
  signal?: AbortSignal,
): Promise<DriverToolAttentionDto[]> => {
  const response = await apiClient.get<ApiResponse<DriverToolAttentionDto[]>>(
    '/driver-workplace/tools',
    { signal },
  );

  return unwrap(response.data);
};

export const fetchVehicleOffRoadWarnings = async (
  signal?: AbortSignal,
): Promise<VehicleOffRoadWarningDto[]> => {
  const response = await apiClient.get<ApiResponse<VehicleOffRoadWarningDto[]>>(
    '/driver-workplace/vehicle-warnings',
    { signal },
  );

  return unwrap(response.data);
};

/** The office opened the vehicle's maintenance tab; its workshop marker goes away. */
export const markVehicleWorkshopSeen = async (vehicleId: string): Promise<{ id: string }> => {
  const response = await apiClient.post<ApiResponse<{ id: string }>>(
    `/vehicles/${encodeURIComponent(vehicleId)}/workshop-seen`,
  );

  return unwrap(response.data);
};

export const fetchVehicleWorkOrders = async (
  vehicleId: string,
  signal?: AbortSignal,
): Promise<VehicleWorkOrderDto[]> => {
  const response = await apiClient.get<ApiResponse<VehicleWorkOrderDto[]>>(
    `/vehicles/${encodeURIComponent(vehicleId)}/work-orders`,
    { signal },
  );

  return unwrap(response.data);
};
