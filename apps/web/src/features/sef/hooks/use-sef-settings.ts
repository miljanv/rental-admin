'use client';

import type { SefSettingsWriteRequest } from '@rental-admin/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import {
  deleteSefApiKey,
  fetchSefSettings,
  testSefConnection,
  updateSefSettings,
} from '@/features/sef/api/sef-api';
import { getApiErrorMessage } from '@/lib/api-error';
import { queryKeys } from '@/lib/query-keys';

/** Only asked for while the firm has SEF switched on; the API refuses otherwise. */
export const useSefSettings = (enabled: boolean) =>
  useQuery({
    queryKey: queryKeys.sef.settings(),
    queryFn: ({ signal }) => fetchSefSettings(signal),
    enabled,
  });

export const useUpdateSefSettings = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: SefSettingsWriteRequest) => updateSefSettings(body),
    onSuccess: async () => {
      toast.success('SEF podešavanja su sačuvana.');
      await queryClient.invalidateQueries({ queryKey: queryKeys.sef.all });
    },
    onError: (error) => {
      toast.error('SEF podešavanja nisu sačuvana.', { description: getApiErrorMessage(error) });
    },
  });
};

export const useDeleteSefApiKey = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deleteSefApiKey,
    onSuccess: async () => {
      toast.success('SEF API ključ je uklonjen.');
      await queryClient.invalidateQueries({ queryKey: queryKeys.sef.all });
    },
    onError: (error) => {
      toast.error('Ključ nije uklonjen.', { description: getApiErrorMessage(error) });
    },
  });
};

/** A rejected key is a normal answer (`ok: false`), shown as an error toast with SEF's reason. */
export const useTestSefConnection = () =>
  useMutation({
    mutationFn: testSefConnection,
    onSuccess: (result) => {
      if (result.ok) {
        toast.success(result.message);
      } else {
        toast.error('Veza sa SEF-om ne radi.', { description: result.message });
      }
    },
    onError: (error) => {
      toast.error('Provera nije uspela.', { description: getApiErrorMessage(error) });
    },
  });
