'use client';

import { useQuery } from '@tanstack/react-query';

import { fetchReceivablesAging } from '@/features/transactions/api/transactions-api';
import { queryKeys } from '@/lib/query-keys';

/** Open customer invoices by buyer and days past due. Finance mutations refresh it via `transactions.all`. */
export const useReceivablesAging = () =>
  useQuery({
    queryKey: queryKeys.transactions.receivablesAging,
    queryFn: ({ signal }) => fetchReceivablesAging(signal),
  });
