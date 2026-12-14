'use client';

import { useQuery } from '@tanstack/react-query';

import { fetchTransaction } from '@/features/transactions/api/transactions-api';
import { queryKeys } from '@/lib/query-keys';

/** One transaction by id, e.g. a payment opened from a partner's ledger. Off while `id` is null. */
export const useTransaction = (id: string | null) =>
  useQuery({
    queryKey: queryKeys.transactions.detail(id ?? ''),
    queryFn: ({ signal }) => fetchTransaction(id ?? '', signal),
    enabled: Boolean(id),
  });
