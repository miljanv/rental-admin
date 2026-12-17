'use client';

import type { SupplierLedgerQuery } from '@rental-admin/shared';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';

import { downloadSupplierLedgerExport } from '@/features/suppliers/api/suppliers-api';
import { getApiErrorMessage } from '@/lib/api-error';
import { saveBlob } from '@/lib/download';

export const useExportSupplierLedger = (id: string) =>
  useMutation({
    mutationFn: (params: SupplierLedgerQuery) => downloadSupplierLedgerExport(id, params),
    onSuccess: ({ blob, fileName }) => {
      saveBlob(blob, fileName);
      toast.success('Kartica je preuzeta.');
    },
    onError: (error) => {
      toast.error('Kartica nije izvezena.', { description: getApiErrorMessage(error) });
    },
  });
