import type {
  ApiPaginatedResponse,
  ApiResponse,
  BankStatementImportResult,
  BankStatementPreviewResult,
  MissingBankStatementsDto,
  MissingSupplyDatesDto,
  OpenItemsTotalsDto,
  ReceivablesAgingDto,
  BankStatementXmlImportInput,
  BankStatementEntryWriteRequest,
  CreatePaymentAllocationResult,
  DeleteTransactionResult,
  FinanceReportDto,
  FinanceDuplicateExpenseLinkRequest,
  FinanceReconciliationDto,
  FinanceReconciliationRunRequest,
  FinanceReconciliationRunResult,
  PaymentAllocationWriteRequest,
  PaginationMeta,
  PaymentMethod,
  SettleAdvancesRequest,
  SettleAdvancesResult,
  SettlementTargetsDto,
  TransactionDto,
  TransactionWriteRequest,
  UnsettledAdvancesDto,
  VatReportDto,
} from '@rental-admin/shared';

import { apiClient, unwrap } from '@/lib/api-client';
import type { TransactionListQueryParams } from '@/lib/query-keys';

// A statement processes multiple rows and can outlast the default API timeout. Each row may take
// up to two minutes on the server, so wait long enough for a normal statement to finish.
const BANK_STATEMENT_TIMEOUT_MS = 300_000;

export interface TransactionListPage {
  transactions: TransactionDto[];
  pagination: PaginationMeta;
}

export const fetchTransactions = async (
  params: TransactionListQueryParams,
  signal?: AbortSignal,
): Promise<TransactionListPage> => {
  const response = await apiClient.get<ApiPaginatedResponse<TransactionDto>>('/transactions', {
    params,
    signal,
  });

  return { transactions: response.data.data, pagination: response.data.pagination };
};

export const fetchUnsettledAdvances = async (
  supplier?: string,
  signal?: AbortSignal,
): Promise<UnsettledAdvancesDto> => {
  const response = await apiClient.get<ApiResponse<UnsettledAdvancesDto>>(
    '/transactions/unsettled-advances',
    { params: supplier ? { supplier } : undefined, signal },
  );

  return unwrap(response.data);
};

export const fetchSettlementTargets = async (
  params: {
    transactionId?: string;
    type?: TransactionDto['type'];
    search?: string;
    limit?: number;
  },
  signal?: AbortSignal,
): Promise<SettlementTargetsDto> => {
  const response = await apiClient.get<ApiResponse<SettlementTargetsDto>>(
    '/transactions/settlement-targets',
    { params, signal },
  );

  return unwrap(response.data);
};

export const fetchTransaction = async (
  id: string,
  signal?: AbortSignal,
): Promise<TransactionDto> => {
  const response = await apiClient.get<ApiResponse<TransactionDto>>(`/transactions/${id}`, {
    signal,
  });

  return unwrap(response.data);
};

export const createTransaction = async (body: TransactionWriteRequest): Promise<TransactionDto> => {
  const response = await apiClient.post<ApiResponse<TransactionDto>>('/transactions', body);

  return unwrap(response.data);
};

export const createBankStatementEntry = async (
  body: BankStatementEntryWriteRequest,
): Promise<TransactionDto> => {
  const response = await apiClient.post<ApiResponse<TransactionDto>>(
    '/transactions/bank-statements',
    body,
  );

  return unwrap(response.data);
};

export const importBankStatementXml = async (
  body: BankStatementXmlImportInput,
): Promise<BankStatementImportResult> => {
  const response = await apiClient.post<ApiResponse<BankStatementImportResult>>(
    '/transactions/bank-statements/import-xml',
    body,
    { timeout: BANK_STATEMENT_TIMEOUT_MS },
  );

  return unwrap(response.data);
};

export const previewBankStatementXml = async (
  body: BankStatementXmlImportInput,
): Promise<BankStatementPreviewResult> => {
  const response = await apiClient.post<ApiResponse<BankStatementPreviewResult>>(
    '/transactions/bank-statements/preview-xml',
    body,
    { timeout: BANK_STATEMENT_TIMEOUT_MS },
  );

  return unwrap(response.data);
};

export const updateTransaction = async (
  id: string,
  body: TransactionWriteRequest,
): Promise<TransactionDto> => {
  const response = await apiClient.patch<ApiResponse<TransactionDto>>(`/transactions/${id}`, body);

  return unwrap(response.data);
};

export const updateBankStatementEntry = async (
  id: string,
  body: BankStatementEntryWriteRequest,
): Promise<TransactionDto> => {
  const response = await apiClient.patch<ApiResponse<TransactionDto>>(
    `/transactions/bank-statements/${id}`,
    body,
  );

  return unwrap(response.data);
};

export const createPaymentAllocation = async (
  transactionId: string,
  body: PaymentAllocationWriteRequest,
): Promise<CreatePaymentAllocationResult> => {
  const response = await apiClient.post<ApiResponse<CreatePaymentAllocationResult>>(
    `/transactions/${transactionId}/allocations`,
    body,
  );

  return unwrap(response.data);
};

export const deleteTransaction = async (id: string): Promise<DeleteTransactionResult> => {
  const response = await apiClient.delete<ApiResponse<DeleteTransactionResult>>(
    `/transactions/${id}`,
  );

  return unwrap(response.data);
};

export const settleAdvances = async (
  body: SettleAdvancesRequest,
): Promise<SettleAdvancesResult> => {
  const response = await apiClient.post<ApiResponse<SettleAdvancesResult>>(
    '/transactions/settle-advances',
    body,
  );

  return unwrap(response.data);
};

export const fetchFinanceReport = async (
  params: { from?: string; to?: string; paymentMethod?: PaymentMethod },
  signal?: AbortSignal,
): Promise<FinanceReportDto> => {
  const response = await apiClient.get<ApiResponse<FinanceReportDto>>('/transactions/reports', {
    params,
    signal,
  });

  return unwrap(response.data);
};

export const fetchMissingBankStatements = async (
  signal?: AbortSignal,
): Promise<MissingBankStatementsDto> => {
  const response = await apiClient.get<ApiResponse<MissingBankStatementsDto>>(
    '/transactions/bank-statements/missing',
    { signal },
  );

  return unwrap(response.data);
};

export const fetchMissingSupplyDates = async (
  signal?: AbortSignal,
): Promise<MissingSupplyDatesDto> => {
  const response = await apiClient.get<ApiResponse<MissingSupplyDatesDto>>(
    '/transactions/reports/missing-supply-dates',
    { signal },
  );

  return unwrap(response.data);
};

export const fetchOpenItemsTotals = async (signal?: AbortSignal): Promise<OpenItemsTotalsDto> => {
  const response = await apiClient.get<ApiResponse<OpenItemsTotalsDto>>(
    '/transactions/reports/open-items',
    { signal },
  );

  return unwrap(response.data);
};

export const fetchReceivablesAging = async (signal?: AbortSignal): Promise<ReceivablesAgingDto> => {
  const response = await apiClient.get<ApiResponse<ReceivablesAgingDto>>(
    '/transactions/reports/receivables-aging',
    { signal },
  );

  return unwrap(response.data);
};

export const fetchFinanceReconciliation = async (
  signal?: AbortSignal,
): Promise<FinanceReconciliationDto> => {
  const response = await apiClient.get<ApiResponse<FinanceReconciliationDto>>(
    '/transactions/reports/reconciliation',
    { signal },
  );

  return unwrap(response.data);
};

export const runFinanceReconciliation = async (
  body: FinanceReconciliationRunRequest,
): Promise<FinanceReconciliationRunResult> => {
  const response = await apiClient.post<ApiResponse<FinanceReconciliationRunResult>>(
    '/transactions/reports/reconciliation',
    body,
  );

  return unwrap(response.data);
};

export const linkDuplicateCompanyExpense = async (
  body: FinanceDuplicateExpenseLinkRequest,
): Promise<FinanceReconciliationDto> => {
  const response = await apiClient.post<ApiResponse<FinanceReconciliationDto>>(
    '/transactions/reports/reconciliation/link-expense',
    body,
  );

  return unwrap(response.data);
};

export const fetchVatReport = async (
  params: { from?: string; to?: string },
  signal?: AbortSignal,
): Promise<VatReportDto> => {
  const response = await apiClient.get<ApiResponse<VatReportDto>>('/transactions/reports/vat', {
    params,
    signal,
  });

  return unwrap(response.data);
};
