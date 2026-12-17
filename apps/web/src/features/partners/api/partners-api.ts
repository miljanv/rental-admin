import type {
  ApiPaginatedResponse,
  ApiResponse,
  DeletePartnerResult,
  PaginationMeta,
  PartnerDto,
  PartnerLedgerDto,
  PartnerLedgerQuery,
  PartnerWriteRequest,
} from '@rental-admin/shared';

import { apiClient, unwrap } from '@/lib/api-client';
import { fileNameFromDisposition, readBlobError } from '@/lib/download';
import type { PartnerListQueryParams } from '@/lib/query-keys';

export interface PartnerListPage {
  partners: PartnerDto[];
  pagination: PaginationMeta;
}

export const fetchPartners = async (
  params: PartnerListQueryParams,
  signal?: AbortSignal,
): Promise<PartnerListPage> => {
  const response = await apiClient.get<ApiPaginatedResponse<PartnerDto>>('/partners', {
    params,
    signal,
  });

  return { partners: response.data.data, pagination: response.data.pagination };
};

/** Every partner, for pickers (the paged list stops at 100). */
export const fetchAllPartners = async (
  signal?: AbortSignal,
): Promise<{ partners: PartnerDto[] }> => {
  const response = await apiClient.get<ApiResponse<PartnerDto[]>>('/partners/options', { signal });

  return { partners: unwrap(response.data) };
};

export const fetchPartner = async (id: string, signal?: AbortSignal): Promise<PartnerDto> => {
  const response = await apiClient.get<ApiResponse<PartnerDto>>(`/partners/${id}`, { signal });

  return unwrap(response.data);
};

export const fetchPartnerLedger = async (
  id: string,
  params: PartnerLedgerQuery,
  signal?: AbortSignal,
): Promise<PartnerLedgerDto> => {
  const response = await apiClient.get<ApiResponse<PartnerLedgerDto>>(`/partners/${id}/ledger`, {
    params,
    signal,
  });

  return unwrap(response.data);
};

export const createPartner = async (body: PartnerWriteRequest): Promise<PartnerDto> => {
  const response = await apiClient.post<ApiResponse<PartnerDto>>('/partners', body);

  return unwrap(response.data);
};

export const updatePartner = async (id: string, body: PartnerWriteRequest): Promise<PartnerDto> => {
  const response = await apiClient.patch<ApiResponse<PartnerDto>>(`/partners/${id}`, body);

  return unwrap(response.data);
};

export const setPartnerFavorite = async (id: string, isFavorite: boolean): Promise<PartnerDto> => {
  const response = await apiClient.patch<ApiResponse<PartnerDto>>(`/partners/${id}/favorite`, {
    isFavorite,
  });

  return unwrap(response.data);
};

export const deletePartner = async (id: string): Promise<DeletePartnerResult> => {
  const response = await apiClient.delete<ApiResponse<DeletePartnerResult>>(`/partners/${id}`);

  return unwrap(response.data);
};

/** The customer card as a PDF file. */
export const downloadPartnerLedgerExport = async (
  id: string,
  params: PartnerLedgerQuery,
): Promise<{ blob: Blob; fileName: string }> => {
  try {
    const response = await apiClient.get<Blob>(`/partners/${id}/ledger/export`, {
      params,
      responseType: 'blob',
      timeout: 60_000,
    });

    return {
      blob: response.data,
      fileName: fileNameFromDisposition(
        response.headers['content-disposition'] as string | undefined,
        'kartica-kupca.pdf',
      ),
    };
  } catch (error) {
    throw await readBlobError(error);
  }
};
