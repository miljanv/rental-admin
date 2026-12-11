'use client';

import type { SefInvoiceDto, SefInvoiceSendInput } from '@rental-admin/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import {
  cancelSefInvoice,
  fetchSefInvoicePreview,
  fetchTripSefState,
  refreshSefInvoiceStatus,
  sendTripSefInvoice,
  stornoSefInvoice,
} from '@/features/sef/api/sef-api';
import { getApiErrorMessage } from '@/lib/api-error';
import { queryKeys } from '@/lib/query-keys';

/** SEF state of a trip's invoice. Asked for only while the firm has SEF switched on. */
export const useTripSefState = (tripId: string, enabled: boolean) =>
  useQuery({
    queryKey: queryKeys.sef.trip(tripId),
    queryFn: ({ signal }) => fetchTripSefState(tripId, signal),
    enabled,
  });

/** What would be sent: asks SEF about the buyer each time the dialog opens. */
export const useSefInvoicePreview = (tripId: string, enabled: boolean) =>
  useQuery({
    queryKey: queryKeys.sef.preview(tripId),
    queryFn: ({ signal }) => fetchSefInvoicePreview(tripId, signal),
    enabled,
    staleTime: 0,
    // The API is still downloading SEF's list of public institutions to find the buyer's JBKJS.
    refetchInterval: (query) => (query.state.data?.buyer.jbkjsLookupPending ? 5_000 : false),
  });

const useInvalidateSef = () => {
  const queryClient = useQueryClient();

  // A sent invoice locks the trip, so trip screens refetch too.
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.sef.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.trips.all }),
    ]);
};

export const useSendTripSefInvoice = () => {
  const invalidate = useInvalidateSef();

  return useMutation({
    mutationFn: (variables: { tripId: string; references: SefInvoiceSendInput }) =>
      sendTripSefInvoice(variables.tripId, variables.references),
    onSuccess: async (invoice) => {
      toast.success(`Račun ${invoice.invoiceNumber} je poslat na SEF.`);
      await invalidate();
    },
    onError: async (error) => {
      toast.error('Račun nije poslat na SEF.', { description: getApiErrorMessage(error) });
      await invalidate();
    },
  });
};

export const useRefreshSefInvoiceStatus = () => {
  const invalidate = useInvalidateSef();

  return useMutation({
    mutationFn: (variables: { id: string; silent?: boolean }) =>
      refreshSefInvoiceStatus(variables.id),
    onSuccess: async () => {
      await invalidate();
    },
    onError: (error, variables) => {
      if (!variables.silent) {
        toast.error('Status sa SEF-a nije osvežen.', { description: getApiErrorMessage(error) });
      }
    },
  });
};

export type SefInvoiceAction = 'cancel' | 'storno';

export const useSefInvoiceAction = () => {
  const invalidate = useInvalidateSef();

  return useMutation({
    mutationFn: (variables: {
      invoice: SefInvoiceDto;
      action: SefInvoiceAction;
      comment: string;
    }) =>
      variables.action === 'cancel'
        ? cancelSefInvoice(variables.invoice.id, { comment: variables.comment })
        : stornoSefInvoice(variables.invoice.id, { comment: variables.comment }),
    onSuccess: async (invoice, variables) => {
      toast.success(
        variables.action === 'cancel'
          ? `Račun ${invoice.invoiceNumber} je otkazan na SEF-u.`
          : `Račun ${invoice.invoiceNumber} je storniran na SEF-u.`,
      );
      await invalidate();
    },
    onError: (error, variables) => {
      toast.error(variables.action === 'cancel' ? 'Račun nije otkazan.' : 'Račun nije storniran.', {
        description: getApiErrorMessage(error),
      });
    },
  });
};
