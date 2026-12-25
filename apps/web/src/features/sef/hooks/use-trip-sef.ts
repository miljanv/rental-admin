'use client';

import {
  isSefInvoiceActive,
  type SefInvoiceDto,
  type SefInvoiceSendInput,
  type TripDto,
} from '@rental-admin/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import {
  cancelSefInvoice,
  downloadSefSalesInvoicePdf,
  downloadSefVatNoticePdf,
  fetchSefInvoicePreview,
  fetchTripSefState,
  refreshSefInvoiceStatus,
  sendTripSefInvoice,
  stornoSefInvoice,
} from '@/features/sef/api/sef-api';
import { useOrganizationUsage } from '@/features/auth/hooks/use-organization-usage';
import { getApiErrorMessage } from '@/lib/api-error';
import { saveBlob } from '@/lib/download';
import { queryKeys } from '@/lib/query-keys';

/** How often an open screen re-reads statuses the API synced from SEF (our database, not SEF). */
export const SEF_STATUS_POLL_MS = 60_000;

/** SEF state of a trip's invoice. Asked for only while the firm has SEF switched on. */
export const useTripSefState = (tripId: string, enabled: boolean) =>
  useQuery({
    queryKey: queryKeys.sef.trip(tripId),
    queryFn: ({ signal }) => fetchTripSefState(tripId, signal),
    enabled,
    // The API syncs statuses from SEF in the background; pick them up while the invoice is live.
    refetchInterval: (query) => {
      const current = query.state.data?.current;

      return current && isSefInvoiceActive(current.status) ? SEF_STATUS_POLL_MS : false;
    },
  });

/**
 * The invoice that stands on SEF and locks the trip's invoice and deletion, or null. Shares the
 * SEF card's query, so the trip screen locks the moment an invoice is sent, without a reload.
 */
export const useTripSefLock = (trip: TripDto | null): SefInvoiceDto | null => {
  const usage = useOrganizationUsage();
  const enabled =
    trip !== null && Boolean(usage.data?.features.sef) && trip.paymentMethod !== 'CASH';
  const state = useTripSefState(trip?.id ?? '', enabled);
  const current = enabled ? (state.data?.current ?? null) : null;

  return current && isSefInvoiceActive(current.status) ? current : null;
};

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

/** Downloads the PDF SEF made of a sent invoice. */
export const useDownloadSefSalesInvoicePdf = () =>
  useMutation({
    mutationFn: (invoiceId: string) => downloadSefSalesInvoicePdf(invoiceId),
    onSuccess: ({ blob, fileName }) => saveBlob(blob, fileName),
    onError: (error) => {
      toast.error('PDF računa nije preuzet.', { description: getApiErrorMessage(error) });
    },
  });

/** Downloads the buyer's VAT notice ("Izjava o nekorišćenju PDV-a") of a rejected/stornoed invoice. */
export const useDownloadSefVatNotice = () =>
  useMutation({
    mutationFn: (invoiceId: string) => downloadSefVatNoticePdf(invoiceId),
    onSuccess: ({ blob, fileName }) => saveBlob(blob, fileName),
    onError: (error) => {
      toast.error('Izjava nije preuzeta.', { description: getApiErrorMessage(error) });
    },
  });
