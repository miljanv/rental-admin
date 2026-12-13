'use client';

import { useQuery } from '@tanstack/react-query';

import type { VehicleOptionsQueryInput } from '@rental-admin/shared';

import { fetchAllVehicles } from '@/features/vehicles/api/vehicles-api';
import { queryKeys } from '@/lib/query-keys';

/** Every vehicle, for pickers. Vehicle mutations invalidate it through `vehicles.all`. */
export const useAllVehicles = (params: VehicleOptionsQueryInput = {}) =>
  useQuery({
    queryKey: queryKeys.vehicles.options(params),
    queryFn: ({ signal }) => fetchAllVehicles(params, signal),
  });
