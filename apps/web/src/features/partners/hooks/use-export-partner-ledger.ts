'use client';

import type { PartnerLedgerQuery } from '@rental-admin/shared';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';

import { downloadPartnerLedgerExport } from '@/features/partners/api/partners-api';
import { getApiErrorMessage } from '@/lib/api-error';
import { saveBlob } from '@/lib/download';

export const useExportPartnerLedger = (id: string) =>
  useMutation({
    mutationFn: (params: PartnerLedgerQuery) => downloadPartnerLedgerExport(id, params),
    onSuccess: ({ blob, fileName }) => {
      saveBlob(blob, fileName);
      toast.success('Kartica je preuzeta.');
    },
    onError: (error) => {
      toast.error('Kartica nije izvezena.', { description: getApiErrorMessage(error) });
    },
  });
