import type {
  ApiPaginatedResponse,
  ApiResponse,
  PaginationMeta,
  CompanyExpenseDto,
  SefConnectionTestDto,
  SefInvoiceCommentRequest,
  SefInvoiceDto,
  SefInvoicePreviewDto,
  SefInvoiceSendInput,
  SefPurchaseInvoiceAnswerInput,
  SefPurchaseInvoiceDto,
  SefPurchaseInvoiceExpenseDraftDto,
  SefPurchaseInvoiceExpenseInput,
  SefPurchaseInvoiceListQuery,
  SefPurchaseInvoiceStatus,
  SefSalesInvoiceListItemDto,
  SefSalesInvoiceListQueryInput,
  SefSettingsDto,
  SefSettingsWriteRequest,
  TripSefStateDto,
} from '@rental-admin/shared';

import { apiClient, unwrap } from '@/lib/api-client';
import { fileNameFromDisposition, readBlobError } from '@/lib/download';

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

export interface SefSalesInvoicePage {
  invoices: SefSalesInvoiceListItemDto[];
  pagination: PaginationMeta;
}

export const fetchSefSalesInvoices = async (
  params: SefSalesInvoiceListQueryInput,
  signal?: AbortSignal,
): Promise<SefSalesInvoicePage> => {
  const response = await apiClient.get<ApiPaginatedResponse<SefSalesInvoiceListItemDto>>(
    '/sef/invoices',
    { params, signal },
  );

  return { invoices: response.data.data, pagination: response.data.pagination };
};

/** Asks SEF about up to 50 waiting invoices, one by one, so it gets more time than usual. */
export const refreshOpenSefInvoices = async (): Promise<{ checked: number; changed: number }> => {
  const response = await apiClient.post<ApiResponse<{ checked: number; changed: number }>>(
    '/sef/invoices/refresh',
    undefined,
    { timeout: 60_000 },
  );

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

export const fetchSefPurchaseInvoices = async (
  params: SefPurchaseInvoiceListQuery,
  signal?: AbortSignal,
): Promise<SefPurchaseInvoiceDto[]> => {
  const response = await apiClient.get<ApiResponse<SefPurchaseInvoiceDto[]>>(
    '/sef/purchase-invoices',
    // SEF answers slowly for a long period; give it longer than the default.
    { params, signal, timeout: 60_000 },
  );

  return unwrap(response.data);
};

/** The PDF SEF made of a sent invoice, the same file its portal offers. */
export const downloadSefSalesInvoicePdf = async (
  invoiceId: string,
): Promise<{ blob: Blob; fileName: string }> => {
  try {
    const response = await apiClient.get<Blob>(`/sef/invoices/${invoiceId}/pdf`, {
      responseType: 'blob',
      timeout: 60_000,
    });

    return {
      blob: response.data,
      fileName: fileNameFromDisposition(
        response.headers['content-disposition'] as string | undefined,
        `SEF-${invoiceId}.pdf`,
      ),
    };
  } catch (error) {
    throw await readBlobError(error);
  }
};

/** "Izjava o nekorišćenju PDV-a" for a rejected or stornoed invoice, filled for its buyer. */
export const downloadSefVatNoticePdf = async (
  invoiceId: string,
): Promise<{ blob: Blob; fileName: string }> => {
  try {
    const response = await apiClient.get<Blob>(`/sef/invoices/${invoiceId}/vat-notice`, {
      responseType: 'blob',
    });

    return {
      blob: response.data,
      fileName: fileNameFromDisposition(
        response.headers['content-disposition'] as string | undefined,
        'Izjava-PDV.pdf',
      ),
    };
  } catch (error) {
    throw await readBlobError(error);
  }
};

/** The PDF SEF made of an incoming invoice. */
export const downloadSefPurchaseInvoicePdf = async (
  invoiceId: string,
): Promise<{ blob: Blob; fileName: string }> => {
  try {
    const response = await apiClient.get<Blob>(`/sef/purchase-invoices/${invoiceId}/pdf`, {
      responseType: 'blob',
      timeout: 60_000,
    });

    return {
      blob: response.data,
      fileName: fileNameFromDisposition(
        response.headers['content-disposition'] as string | undefined,
        `SEF-${invoiceId}.pdf`,
      ),
    };
  } catch (error) {
    throw await readBlobError(error);
  }
};

export const answerSefPurchaseInvoice = async (
  invoiceId: string,
  body: SefPurchaseInvoiceAnswerInput,
): Promise<{ status: SefPurchaseInvoiceStatus }> => {
  const response = await apiClient.post<ApiResponse<{ status: SefPurchaseInvoiceStatus }>>(
    `/sef/purchase-invoices/${invoiceId}/answer`,
    body,
  );

  return unwrap(response.data);
};

export const fetchSefPurchaseExpenseDraft = async (
  invoiceId: string,
  signal?: AbortSignal,
): Promise<SefPurchaseInvoiceExpenseDraftDto> => {
  const response = await apiClient.get<ApiResponse<SefPurchaseInvoiceExpenseDraftDto>>(
    `/sef/purchase-invoices/${invoiceId}/expense-draft`,
    { signal, timeout: 60_000 },
  );

  return unwrap(response.data);
};

export const createExpenseFromSefPurchaseInvoice = async (
  invoiceId: string,
  body: SefPurchaseInvoiceExpenseInput,
): Promise<CompanyExpenseDto> => {
  const response = await apiClient.post<ApiResponse<CompanyExpenseDto>>(
    `/sef/purchase-invoices/${invoiceId}/expense`,
    body,
    { timeout: 60_000 },
  );

  return unwrap(response.data);
};
