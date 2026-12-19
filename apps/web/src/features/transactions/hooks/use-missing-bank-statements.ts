'use client';

import { useQuery } from '@tanstack/react-query';

import { fetchMissingBankStatements } from '@/features/transactions/api/transactions-api';
import { queryKeys } from '@/lib/query-keys';

export const useMissingBankStatements = () =>
  useQuery({
    queryKey: queryKeys.transactions.missingStatements,
    queryFn: ({ signal }) => fetchMissingBankStatements(signal),
  });
