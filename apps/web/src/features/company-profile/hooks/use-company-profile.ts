'use client';

import type { CompanyProfileWriteRequest } from '@rental-admin/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import {
  fetchCompanyProfile,
  updateCompanyProfile,
} from '@/features/company-profile/api/company-profile-api';
import { fetchPreviewUrl } from '@/features/files/api/files-api';
import { getApiErrorMessage } from '@/lib/api-error';
import { queryKeys } from '@/lib/query-keys';

/** The firm's identity on its documents; also the source of document form defaults. */
export const useCompanyProfile = () =>
  useQuery({
    queryKey: queryKeys.companyProfile.detail(),
    queryFn: ({ signal }) => fetchCompanyProfile(signal),
  });

export const useUpdateCompanyProfile = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: CompanyProfileWriteRequest) => updateCompanyProfile(body),
    onSuccess: async () => {
      toast.success('Podaci firme su sačuvani.');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.companyProfile.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.files.all }),
      ]);
    },
    onError: (error) => {
      toast.error('Podaci firme nisu sačuvani.', { description: getApiErrorMessage(error) });
    },
  });
};

/** Short-lived inline URL for showing the uploaded stamp; the bucket stays private. */
export const useCompanyStampPreview = (fileId: string | null) =>
  useQuery({
    queryKey: queryKeys.companyProfile.stampPreview(fileId ?? ''),
    queryFn: async () => (await fetchPreviewUrl(fileId ?? '')).previewUrl,
    enabled: Boolean(fileId),
    // Presigned URLs expire after a few minutes; refresh before that.
    staleTime: 3 * 60_000,
  });
