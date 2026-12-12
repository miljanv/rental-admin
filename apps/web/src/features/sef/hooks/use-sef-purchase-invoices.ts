'use client';

import type {
  SefPurchaseInvoiceAnswerInput,
  SefPurchaseInvoiceExpenseInput,
  SefPurchaseInvoiceListQuery,
} from '@rental-admin/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { invalidateCompanyExpenseQueries } from '@/features/company-expenses/hooks/invalidate-company-expenses';
import {
  answerSefPurchaseInvoice,
  createExpenseFromSefPurchaseInvoice,
  downloadSefPurchaseInvoicePdf,
  fetchSefPurchaseExpenseDraft,
  fetchSefPurchaseInvoices,
} from '@/features/sef/api/sef-api';
import { getApiErrorMessage } from '@/lib/api-error';
import { saveBlob } from '@/lib/download';
import { queryKeys } from '@/lib/query-keys';

/** Incoming invoices of a period, read from SEF each time. */
export const useSefPurchaseInvoices = (params: SefPurchaseInvoiceListQuery, enabled: boolean) =>
  useQuery({
    queryKey: queryKeys.sef.purchaseInvoices(params),
    queryFn: ({ signal }) => fetchSefPurchaseInvoices(params, signal),
    enabled,
    placeholderData: (previous) => previous,
  });

/** What "Prebaci u troškove" would save; asked for when the dialog opens. */
export const useSefPurchaseExpenseDraft = (invoiceId: string | null) =>
  useQuery({
    queryKey: queryKeys.sef.purchaseExpenseDraft(invoiceId ?? ''),
    queryFn: ({ signal }) => fetchSefPurchaseExpenseDraft(invoiceId ?? '', signal),
    enabled: invoiceId !== null,
    staleTime: 0,
  });

export const useDownloadSefPurchaseInvoicePdf = () =>
  useMutation({
    mutationFn: (invoiceId: string) => downloadSefPurchaseInvoicePdf(invoiceId),
    onSuccess: ({ blob, fileName }) => saveBlob(blob, fileName),
    onError: (error) => {
      toast.error('PDF računa nije preuzet.', { description: getApiErrorMessage(error) });
    },
  });

export const useAnswerSefPurchaseInvoice = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (variables: { invoiceId: string; body: SefPurchaseInvoiceAnswerInput }) =>
      answerSefPurchaseInvoice(variables.invoiceId, variables.body),
    onSuccess: async (_result, variables) => {
      toast.success(variables.body.accepted ? 'Račun je prihvaćen.' : 'Račun je odbijen.');
      await queryClient.invalidateQueries({ queryKey: queryKeys.sef.all });
    },
    onError: (error, variables) => {
      toast.error(variables.body.accepted ? 'Račun nije prihvaćen.' : 'Račun nije odbijen.', {
        description: getApiErrorMessage(error),
      });
    },
  });
};

export const useCreateExpenseFromSefPurchaseInvoice = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (variables: { invoiceId: string; body: SefPurchaseInvoiceExpenseInput }) =>
      createExpenseFromSefPurchaseInvoice(variables.invoiceId, variables.body),
    onSuccess: async () => {
      toast.success('Račun je prebačen u troškove.');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.sef.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.suppliers.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all }),
        invalidateCompanyExpenseQueries(queryClient),
      ]);
    },
    onError: (error) => {
      toast.error('Račun nije prebačen u troškove.', { description: getApiErrorMessage(error) });
    },
  });
};
