import type {
  ApiResponse,
  CompanyProfileDto,
  CompanyProfileWriteRequest,
} from '@rental-admin/shared';

import { apiClient, unwrap } from '@/lib/api-client';

export const fetchCompanyProfile = async (signal?: AbortSignal): Promise<CompanyProfileDto> => {
  const response = await apiClient.get<ApiResponse<CompanyProfileDto>>('/company-profile', {
    signal,
  });

  return unwrap(response.data);
};

export const updateCompanyProfile = async (
  body: CompanyProfileWriteRequest,
): Promise<CompanyProfileDto> => {
  const response = await apiClient.put<ApiResponse<CompanyProfileDto>>('/company-profile', body);

  return unwrap(response.data);
};
