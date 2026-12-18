import type {
  ApiResponse,
  IssuedInvoiceListDto,
  IssuedInvoiceListQueryInput,
} from '@rental-admin/shared';

import { apiClient, unwrap } from '@/lib/api-client';

export const fetchIssuedInvoices = async (
  params: IssuedInvoiceListQueryInput,
  signal?: AbortSignal,
): Promise<IssuedInvoiceListDto> => {
  const response = await apiClient.get<ApiResponse<IssuedInvoiceListDto>>('/invoices/issued', {
    params,
    signal,
  });

  return unwrap(response.data);
};
