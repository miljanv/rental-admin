'use client';

import { useQuery } from '@tanstack/react-query';

import { fetchAllSuppliers } from '@/features/suppliers/api/suppliers-api';
import { queryKeys } from '@/lib/query-keys';

/** Every supplier, for pickers. Supplier mutations invalidate it through `suppliers.all`. */
export const useAllSuppliers = () =>
  useQuery({
    queryKey: queryKeys.suppliers.options(),
    queryFn: ({ signal }) => fetchAllSuppliers(signal),
  });
