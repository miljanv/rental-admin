'use client';

import type {
  AvailableTransportPermitsQuery,
  TransportPermitReturnRequest,
  TransportPermitWriteRequest,
} from '@rental-admin/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import {
  createTransportPermit,
  deleteTransportPermit,
  fetchAvailableTransportPermits,
  fetchTransportPermits,
  returnTransportPermit,
  updateTransportPermit,
} from '@/features/transport-permits/api/transport-permits-api';
import { getApiErrorMessage } from '@/lib/api-error';
import { queryKeys, type TransportPermitListQueryParams } from '@/lib/query-keys';

export const useTransportPermits = (params: TransportPermitListQueryParams) =>
  useQuery({
    queryKey: queryKeys.transportPermits.list(params),
    queryFn: ({ signal }) => fetchTransportPermits(params, signal),
    placeholderData: (previous) => previous,
  });

/** Permits the trip form can offer for a departure day. */
export const useAvailableTransportPermits = (
  params: AvailableTransportPermitsQuery,
  enabled = true,
) =>
  useQuery({
    queryKey: queryKeys.transportPermits.available(params),
    queryFn: ({ signal }) => fetchAvailableTransportPermits(params, signal),
    enabled,
    placeholderData: (previous) => previous,
  });

const useInvalidatePermits = () => {
  const queryClient = useQueryClient();

  return async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.transportPermits.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.trips.all }),
    ]);
  };
};

/** Creates a permit, or updates one when an id is given. */
export const useSaveTransportPermit = () => {
  const invalidate = useInvalidatePermits();

  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: TransportPermitWriteRequest }) =>
      id ? updateTransportPermit({ id, body }) : createTransportPermit(body),
    onSuccess: async () => {
      toast.success('Dozvola je sačuvana.');
      await invalidate();
    },
    onError: (error) => {
      toast.error('Dozvola nije sačuvana.', { description: getApiErrorMessage(error) });
    },
  });
};

export const useReturnTransportPermit = () => {
  const invalidate = useInvalidatePermits();

  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: TransportPermitReturnRequest }) =>
      returnTransportPermit({ id, body }),
    onSuccess: async (permit) => {
      toast.success(`Dozvola ${permit.number} je razdužena.`);
      await invalidate();
    },
    onError: (error) => {
      toast.error('Dozvola nije razdužena.', { description: getApiErrorMessage(error) });
    },
  });
};

export const useDeleteTransportPermit = () => {
  const invalidate = useInvalidatePermits();

  return useMutation({
    mutationFn: deleteTransportPermit,
    onSuccess: async () => {
      toast.success('Dozvola je obrisana.');
      await invalidate();
    },
    onError: (error) => {
      toast.error('Dozvola nije obrisana.', { description: getApiErrorMessage(error) });
    },
  });
};
