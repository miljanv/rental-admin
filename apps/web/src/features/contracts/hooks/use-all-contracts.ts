'use client';

import { useQuery } from '@tanstack/react-query';

import { fetchAllContracts } from '@/features/contracts/api/contracts-api';
import { queryKeys } from '@/lib/query-keys';

/** Every contract, newest first, for pickers. Contract mutations invalidate it through `contracts.all`. */
export const useAllContracts = () =>
  useQuery({
    queryKey: queryKeys.contracts.options(),
    queryFn: ({ signal }) => fetchAllContracts(signal),
  });
