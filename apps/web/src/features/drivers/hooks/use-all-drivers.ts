'use client';

import { useQuery } from '@tanstack/react-query';

import type { DriverOptionsQueryInput } from '@rental-admin/shared';

import { fetchAllDrivers } from '@/features/drivers/api/drivers-api';
import { queryKeys } from '@/lib/query-keys';

/** Every driver matching kind/status, for pickers. Driver mutations invalidate it through `drivers.all`. */
export const useAllDrivers = (params: DriverOptionsQueryInput = {}) =>
  useQuery({
    queryKey: queryKeys.drivers.options(params),
    queryFn: ({ signal }) => fetchAllDrivers(params, signal),
  });
