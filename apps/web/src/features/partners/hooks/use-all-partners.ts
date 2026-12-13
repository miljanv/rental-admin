'use client';

import { useQuery } from '@tanstack/react-query';

import { fetchAllPartners } from '@/features/partners/api/partners-api';
import { queryKeys } from '@/lib/query-keys';

/** Every partner, for pickers. Partner mutations invalidate it through `partners.all`. */
export const useAllPartners = () =>
  useQuery({
    queryKey: queryKeys.partners.options(),
    queryFn: ({ signal }) => fetchAllPartners(signal),
  });
