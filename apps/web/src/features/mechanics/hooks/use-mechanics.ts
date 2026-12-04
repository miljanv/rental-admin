'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';

import { createDriver, updateDriver } from '@/features/drivers/api/drivers-api';
import { useDrivers } from '@/features/drivers/hooks/use-drivers';
import { driverFullName } from '@/features/drivers/lib/driver';
import { getApiErrorMessage } from '@/lib/api-error';
import { queryKeys } from '@/lib/query-keys';

/** Everyone with the mechanic's job title; a workshop has a handful, so one page is enough. */
export const useMechanics = () =>
  useDrivers({ page: 1, limit: 100, sortBy: 'lastName', sortOrder: 'asc', kind: 'mechanics' });

/** Creates or updates a mechanic and opens their page in the Majstori tab. */
export const useSaveMechanic = (mechanicId: string | null) => {
  const queryClient = useQueryClient();
  const router = useRouter();

  return useMutation({
    mutationFn: (body: Parameters<typeof createDriver>[0]) =>
      mechanicId ? updateDriver(mechanicId, body) : createDriver(body),
    onSuccess: async (mechanic) => {
      toast.success(mechanicId ? 'Izmene su sačuvane.' : 'Majstor je dodat.', {
        description: driverFullName(mechanic),
      });
      await queryClient.invalidateQueries({ queryKey: queryKeys.drivers.all });
      router.push(`/mechanics/${mechanic.id}`);
    },
    onError: (error) => {
      toast.error('Majstor nije sačuvan.', { description: getApiErrorMessage(error) });
    },
  });
};
