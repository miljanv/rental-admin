'use client';

import type { SefSalesInvoiceListQueryInput } from '@rental-admin/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { fetchSefSalesInvoices, refreshOpenSefInvoices } from '@/features/sef/api/sef-api';
import { SEF_STATUS_POLL_MS } from '@/features/sef/hooks/use-trip-sef';
import { getApiErrorMessage } from '@/lib/api-error';
import { queryKeys } from '@/lib/query-keys';

/** "Izlazni računi": invoices this firm sent to SEF, from our own records. */
export const useSefSalesInvoices = (params: SefSalesInvoiceListQueryInput) =>
  useQuery({
    queryKey: queryKeys.sef.salesInvoices(params),
    queryFn: ({ signal }) => fetchSefSalesInvoices(params, signal),
    placeholderData: (previous) => previous,
    refetchInterval: SEF_STATUS_POLL_MS,
  });

export const useRefreshOpenSefInvoices = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: refreshOpenSefInvoices,
    onSuccess: async ({ checked, changed }) => {
      toast.success(
        checked === 0
          ? 'Nema računa koji čekaju SEF ili kupca.'
          : changed === 0
            ? `Provereno ${checked} računa, bez promena.`
            : `Provereno ${checked} računa, promenjeno ${changed}.`,
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.sef.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.trips.all }),
      ]);
    },
    onError: (error) => {
      toast.error('Statusi sa SEF-a nisu osveženi.', { description: getApiErrorMessage(error) });
    },
  });
};
