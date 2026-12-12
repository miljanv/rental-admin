'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { FinanceDuplicateExpenseLinkRequest } from '@rental-admin/shared';
import { toast } from 'sonner';

import {
  fetchFinanceReconciliation,
  linkDuplicateCompanyExpense,
  runFinanceReconciliation,
} from '@/features/transactions/api/transactions-api';
import { getApiErrorMessage } from '@/lib/api-error';
import { queryKeys } from '@/lib/query-keys';

export const useFinanceReconciliation = () =>
  useQuery({
    queryKey: queryKeys.transactions.reconciliation,
    queryFn: ({ signal }) => fetchFinanceReconciliation(signal),
  });

export const useRepairFinancePostings = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => runFinanceReconciliation({ mode: 'APPLY' }),
    onSuccess: async (result) => {
      toast.success('Provera finansijskih veza je završena.', {
        description: `Ispravljeno: ${result.repaired} · preostalo: ${result.summary.totalIssues}`,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.transactions.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.analytics.all }),
      ]);
    },
    onError: (error) => {
      toast.error('Finansijske veze nisu popravljene.', {
        description: getApiErrorMessage(error),
      });
    },
  });
};

export const useLinkDuplicateCompanyExpense = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: FinanceDuplicateExpenseLinkRequest) => linkDuplicateCompanyExpense(body),
    onSuccess: async () => {
      toast.success('Račun je povezan sa operativnim troškom.');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.transactions.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.companyExpenses.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.analytics.all }),
      ]);
    },
    onError: (error) => {
      toast.error('Račun nije povezan.', { description: getApiErrorMessage(error) });
    },
  });
};
