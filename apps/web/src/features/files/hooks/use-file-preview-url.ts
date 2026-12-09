'use client';

import { useQuery } from '@tanstack/react-query';

import { fetchPreviewUrl } from '@/features/files/api/files-api';
import { queryKeys } from '@/lib/query-keys';

/** Presigned URLs last 5 minutes; refetch before that so a shown image never points at a dead URL. */
const PREVIEW_STALE_MS = 4 * 60 * 1000;

/** A short-lived inline URL for showing a private file (e.g. a receipt photo) on the page. */
export const useFilePreviewUrl = (fileId: string | null) =>
  useQuery({
    queryKey: queryKeys.files.preview(fileId ?? ''),
    queryFn: () => fetchPreviewUrl(fileId ?? ''),
    enabled: fileId !== null,
    staleTime: PREVIEW_STALE_MS,
    gcTime: PREVIEW_STALE_MS,
    refetchInterval: PREVIEW_STALE_MS,
  });
