import type {
  ApiPaginatedResponse,
  ApiResponse,
  AvailableTransportPermitsQuery,
  DeleteTransportPermitResult,
  PaginationMeta,
  TransportPermitDto,
  TransportPermitReturnRequest,
  TransportPermitWriteRequest,
} from '@rental-admin/shared';

import { apiClient, unwrap } from '@/lib/api-client';
import type { TransportPermitListQueryParams } from '@/lib/query-keys';

export const fetchTransportPermits = async (
  params: TransportPermitListQueryParams,
  signal?: AbortSignal,
): Promise<{ permits: TransportPermitDto[]; pagination: PaginationMeta }> => {
  const response = await apiClient.get<ApiPaginatedResponse<TransportPermitDto>>(
    '/transport-permits',
    { params, signal },
  );

  return { permits: response.data.data, pagination: response.data.pagination };
};

export const fetchAvailableTransportPermits = async (
  params: AvailableTransportPermitsQuery,
  signal?: AbortSignal,
): Promise<TransportPermitDto[]> => {
  const response = await apiClient.get<ApiResponse<TransportPermitDto[]>>(
    '/transport-permits/available',
    { params, signal },
  );

  return unwrap(response.data);
};

export const createTransportPermit = async (
  body: TransportPermitWriteRequest,
): Promise<TransportPermitDto> => {
  const response = await apiClient.post<ApiResponse<TransportPermitDto>>(
    '/transport-permits',
    body,
  );

  return unwrap(response.data);
};

export const updateTransportPermit = async ({
  id,
  body,
}: {
  id: string;
  body: TransportPermitWriteRequest;
}): Promise<TransportPermitDto> => {
  const response = await apiClient.patch<ApiResponse<TransportPermitDto>>(
    `/transport-permits/${id}`,
    body,
  );

  return unwrap(response.data);
};

export const returnTransportPermit = async ({
  id,
  body,
}: {
  id: string;
  body: TransportPermitReturnRequest;
}): Promise<TransportPermitDto> => {
  const response = await apiClient.post<ApiResponse<TransportPermitDto>>(
    `/transport-permits/${id}/return`,
    body,
  );

  return unwrap(response.data);
};

export const deleteTransportPermit = async (id: string): Promise<DeleteTransportPermitResult> => {
  const response = await apiClient.delete<ApiResponse<DeleteTransportPermitResult>>(
    `/transport-permits/${id}`,
  );

  return unwrap(response.data);
};
