import type {
  ApiResponse,
  SefConnectionTestDto,
  SefInvoiceCommentRequest,
  SefInvoiceDto,
  SefInvoicePreviewDto,
  SefInvoiceSendInput,
  SefSettingsDto,
  SefSettingsWriteRequest,
  TripSefStateDto,
} from '@rental-admin/shared';

import { apiClient, unwrap } from '@/lib/api-client';

export const fetchSefSettings = async (signal?: AbortSignal): Promise<SefSettingsDto> => {
  const response = await apiClient.get<ApiResponse<SefSettingsDto>>('/sef/settings', { signal });

  return unwrap(response.data);
};

export const updateSefSettings = async (body: SefSettingsWriteRequest): Promise<SefSettingsDto> => {
  const response = await apiClient.put<ApiResponse<SefSettingsDto>>('/sef/settings', body);

  return unwrap(response.data);
};

export const deleteSefApiKey = async (): Promise<SefSettingsDto> => {
  const response = await apiClient.delete<ApiResponse<SefSettingsDto>>('/sef/settings/api-key');

  return unwrap(response.data);
};

export const testSefConnection = async (): Promise<SefConnectionTestDto> => {
  const response = await apiClient.post<ApiResponse<SefConnectionTestDto>>('/sef/settings/test');

  return unwrap(response.data);
};

export const fetchTripSefState = async (
  tripId: string,
  signal?: AbortSignal,
): Promise<TripSefStateDto> => {
  const response = await apiClient.get<ApiResponse<TripSefStateDto>>(`/sef/trips/${tripId}`, {
    signal,
  });

  return unwrap(response.data);
};

export const fetchSefInvoicePreview = async (
  tripId: string,
  signal?: AbortSignal,
): Promise<SefInvoicePreviewDto> => {
  const response = await apiClient.get<ApiResponse<SefInvoicePreviewDto>>(
    `/sef/trips/${tripId}/preview`,
    { signal },
  );

  return unwrap(response.data);
};

export const sendTripSefInvoice = async (
  tripId: string,
  references: SefInvoiceSendInput,
): Promise<SefInvoiceDto> => {
  const response = await apiClient.post<ApiResponse<SefInvoiceDto>>(
    `/sef/trips/${tripId}/send`,
    references,
  );

  return unwrap(response.data);
};

export const refreshSefInvoiceStatus = async (id: string): Promise<SefInvoiceDto> => {
  const response = await apiClient.post<ApiResponse<SefInvoiceDto>>(`/sef/invoices/${id}/refresh`);

  return unwrap(response.data);
};

export const cancelSefInvoice = async (
  id: string,
  body: SefInvoiceCommentRequest,
): Promise<SefInvoiceDto> => {
  const response = await apiClient.post<ApiResponse<SefInvoiceDto>>(
    `/sef/invoices/${id}/cancel`,
    body,
  );

  return unwrap(response.data);
};

export const stornoSefInvoice = async (
  id: string,
  body: SefInvoiceCommentRequest,
): Promise<SefInvoiceDto> => {
  const response = await apiClient.post<ApiResponse<SefInvoiceDto>>(
    `/sef/invoices/${id}/storno`,
    body,
  );

  return unwrap(response.data);
};
