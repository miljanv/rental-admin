'use client';

import type { IssuedInvoiceListQueryInput } from '@rental-admin/shared';
import { useQuery } from '@tanstack/react-query';

import { fetchIssuedInvoices } from '@/features/invoices/api/invoices-api';
import { queryKeys } from '@/lib/query-keys';

export const useIssuedInvoices = (params: IssuedInvoiceListQueryInput) =>
  useQuery({
    queryKey: queryKeys.trips.invoices(params),
    queryFn: ({ signal }) => fetchIssuedInvoices(params, signal),
    placeholderData: (previous) => previous,
  });
