import type {
  ApiPaginatedResponse,
  ApiResponse,
  DeleteSupplierResult,
  PaginationMeta,
  SupplierDto,
  SupplierLedgerDto,
  SupplierLedgerQuery,
  SupplierWriteRequest,
} from '@rental-admin/shared';

import { apiClient, unwrap } from '@/lib/api-client';
import { fileNameFromDisposition, readBlobError } from '@/lib/download';
import type { SupplierListQueryParams } from '@/lib/query-keys';

export interface SupplierListPage {
  suppliers: SupplierDto[];
  pagination: PaginationMeta;
}

export const fetchSuppliers = async (
  params: SupplierListQueryParams,
  signal?: AbortSignal,
): Promise<SupplierListPage> => {
  const response = await apiClient.get<ApiPaginatedResponse<SupplierDto>>('/suppliers', {
    params,
    signal,
  });

  return { suppliers: response.data.data, pagination: response.data.pagination };
};

/** Every supplier, for pickers (the paged list stops at 100). */
export const fetchAllSuppliers = async (
  signal?: AbortSignal,
): Promise<{ suppliers: SupplierDto[] }> => {
  const response = await apiClient.get<ApiResponse<SupplierDto[]>>('/suppliers/options', {
    signal,
  });

  return { suppliers: unwrap(response.data) };
};

export const fetchSupplier = async (id: string, signal?: AbortSignal): Promise<SupplierDto> => {
  const response = await apiClient.get<ApiResponse<SupplierDto>>(`/suppliers/${id}`, { signal });

  return unwrap(response.data);
};

export const fetchSupplierLedger = async (
  id: string,
  params: SupplierLedgerQuery,
  signal?: AbortSignal,
): Promise<SupplierLedgerDto> => {
  const response = await apiClient.get<ApiResponse<SupplierLedgerDto>>(`/suppliers/${id}/ledger`, {
    params,
    signal,
  });

  return unwrap(response.data);
};

export const createSupplier = async (body: SupplierWriteRequest): Promise<SupplierDto> => {
  const response = await apiClient.post<ApiResponse<SupplierDto>>('/suppliers', body);

  return unwrap(response.data);
};

export const updateSupplier = async (
  id: string,
  body: SupplierWriteRequest,
): Promise<SupplierDto> => {
  const response = await apiClient.patch<ApiResponse<SupplierDto>>(`/suppliers/${id}`, body);

  return unwrap(response.data);
};

export const deleteSupplier = async (id: string): Promise<DeleteSupplierResult> => {
  const response = await apiClient.delete<ApiResponse<DeleteSupplierResult>>(`/suppliers/${id}`);

  return unwrap(response.data);
};

/** The supplier card as a PDF file. */
export const downloadSupplierLedgerExport = async (
  id: string,
  params: SupplierLedgerQuery,
): Promise<{ blob: Blob; fileName: string }> => {
  try {
    const response = await apiClient.get<Blob>(`/suppliers/${id}/ledger/export`, {
      params,
      responseType: 'blob',
      timeout: 60_000,
    });

    return {
      blob: response.data,
      fileName: fileNameFromDisposition(
        response.headers['content-disposition'] as string | undefined,
        'kartica-dobavljaca.pdf',
      ),
    };
  } catch (error) {
    throw await readBlobError(error);
  }
};
