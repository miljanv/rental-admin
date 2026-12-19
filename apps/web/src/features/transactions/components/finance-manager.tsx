'use client';

import {
  TRANSACTION_CATEGORIES,
  TRANSACTION_CATEGORY_LABELS,
  TRANSACTION_TYPE_LABELS,
  TRANSACTION_TYPES,
  type TransactionCategory,
  type TransactionDto,
  type TransactionType,
  type UnsettledAdvanceGroupDto,
} from '@rental-admin/shared';
import { Plus, RefreshCw } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { DateField } from '@/components/common/date-field';
import { ErrorState } from '@/components/common/error-state';
import { PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  RefreshingContent,
  SearchSpinner,
  isShowingStaleRows,
} from '@/components/common/search-status';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { DeleteTransactionDialog } from '@/features/transactions/components/delete-transaction-dialog';
import { FinanceExportMenu } from '@/features/transactions/components/finance-export-menu';
import { FinanceOverview } from '@/features/transactions/components/finance-overview';
import { BankStatementEntrySheet } from '@/features/transactions/components/bank-statement-entry-form';
import { BankStatementImportButton } from '@/features/transactions/components/bank-statement-import-card';
import { CashTripsLedger } from '@/features/transactions/components/cash-trips-ledger';
import { MissingStatementsAlert } from '@/features/transactions/components/missing-statements-alert';
import { PaymentSheet } from '@/features/transactions/components/payment-sheet';
import { StatementsTable } from '@/features/transactions/components/statements-table';
import { SettleAdvancesDialog } from '@/features/transactions/components/settle-advances-dialog';
import { TransactionSheet } from '@/features/transactions/components/transaction-form';
import { TransactionDetailsSheet } from '@/features/transactions/components/transaction-details-sheet';
import { UnsettledAdvancesCard } from '@/features/transactions/components/unsettled-advances-card';
import { VatReportCard } from '@/features/transactions/components/vat-report-card';
import { useTransaction } from '@/features/transactions/hooks/use-transaction';
import { useTransactions } from '@/features/transactions/hooks/use-transactions';
import { formatDate, formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 10;
const SEARCH_DEBOUNCE_MS = 350;
const ALL = 'all';
const FINANCE_TABS = [
  { id: 'overview', label: 'Pregled' },
  { id: 'vat', label: 'PDV obračun' },
  { id: 'ledger', label: 'Transakcije' },
  { id: 'statements', label: 'Izvodi' },
  { id: 'cash', label: 'Keš vožnje' },
] as const;

type FinanceTabId = (typeof FINANCE_TABS)[number]['id'];

const escapeHtml = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');

export function FinanceManager() {
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [typeFilter, setTypeFilter] = useState<typeof ALL | TransactionType>(ALL);
  const [categoryFilter, setCategoryFilter] = useState<typeof ALL | TransactionCategory>(ALL);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isStatementFormOpen, setIsStatementFormOpen] = useState(false);
  const [transactionToEdit, setTransactionToEdit] = useState<TransactionDto | null>(null);
  const [transactionToDelete, setTransactionToDelete] = useState<TransactionDto | null>(null);
  const [transactionToAllocate, setTransactionToAllocate] = useState<TransactionDto | null>(null);
  // Where the open payment stood in the list: once it is fully linked it may drop out of a
  // "Nepovezano" list, and "Sledeća" then takes the row that moved into its place.
  const [allocateIndex, setAllocateIndex] = useState<number | null>(null);
  const [unlinkedOnly, setUnlinkedOnly] = useState(false);
  const [groupToSettle, setGroupToSettle] = useState<UnsettledAdvanceGroupDto | null>(null);
  const [activeTab, setActiveTab] = useState<FinanceTabId>('overview');
  const router = useRouter();
  // "/finance?payment=<id>": a payment opened from a partner's ledger, shown with its links.
  const linkedPaymentId = useSearchParams().get('payment');
  const linkedPayment = useTransaction(linkedPaymentId);
  const [openedPaymentId, setOpenedPaymentId] = useState<string | null>(null);

  if (!linkedPaymentId && openedPaymentId) {
    // The link was handled and cleared; the same payment may be opened from the ledger again.
    setOpenedPaymentId(null);
  } else if (linkedPayment.data && openedPaymentId !== linkedPayment.data.id) {
    setOpenedPaymentId(linkedPayment.data.id);
    setActiveTab(linkedPayment.data.sourceType === 'BANK_STATEMENT' ? 'statements' : 'ledger');
    setTransactionToAllocate(linkedPayment.data);
  }

  useEffect(() => {
    if (openedPaymentId) {
      router.replace('/finance', { scroll: false });
    }
  }, [openedPaymentId, router]);

  const type = typeFilter === ALL ? undefined : typeFilter;
  const category = categoryFilter === ALL ? undefined : categoryFilter;
  const sourceType = activeTab === 'statements' ? 'BANK_STATEMENT' : undefined;
  const isStatements = activeTab === 'statements';
  const paymentMethod =
    activeTab === 'cash' ? 'CASH' : activeTab === 'ledger' ? 'ACCOUNT' : undefined;

  useEffect(() => {
    const timeout = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);

    return () => clearTimeout(timeout);
  }, [searchInput]);

  const query = useTransactions({
    page,
    limit: PAGE_SIZE,
    sortBy: 'occurredAt',
    sortOrder: 'desc',
    ...(search ? { search } : {}),
    ...(type && !isStatements ? { type } : {}),
    ...(category && !isStatements ? { category } : {}),
    ...(sourceType ? { sourceType } : {}),
    ...(isStatements && unlinkedOnly ? { unallocatedOnly: true } : {}),
    ...(paymentMethod ? { paymentMethod } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  });
  const isSearching = searchInput.trim() !== search || isShowingStaleRows(query);

  const unresolvedQuery = useTransactions({
    page: 1,
    limit: 1,
    sourceType: 'BANK_STATEMENT',
    unallocatedOnly: true,
    sortBy: 'occurredAt',
    sortOrder: 'desc',
  });
  const unresolvedCount = unresolvedQuery.data?.pagination.total ?? 0;

  const transactions = query.data?.transactions ?? [];
  const pagination = query.data?.pagination;
  const totalPages = pagination?.totalPages ?? 0;
  const total = pagination?.total ?? 0;
  const showStatementForm =
    isStatementFormOpen || transactionToEdit?.sourceType === 'BANK_STATEMENT';
  const showTransactionForm =
    isFormOpen || (transactionToEdit !== null && transactionToEdit.sourceType !== 'BANK_STATEMENT');
  const [transactionToView, setTransactionToView] = useState<TransactionDto | null>(null);

  const closeForm = () => {
    setIsFormOpen(false);
    setIsStatementFormOpen(false);
    setTransactionToEdit(null);
  };

  const scrollPageToTop = () => {
    document.scrollingElement?.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    window.scrollTo(0, 0);
  };

  const requestFinanceTabsScroll = scrollPageToTop;

  const openTransactionForm = () => {
    setIsFormOpen(true);
    requestFinanceTabsScroll();
  };

  const openStatementForm = () => {
    setIsStatementFormOpen(true);
  };

  const openAllocation = (transaction: TransactionDto) => {
    setTransactionToAllocate(transaction);
    setAllocateIndex(transactions.findIndex((row) => row.id === transaction.id));
  };

  const openIndex = transactionToAllocate
    ? transactions.findIndex((row) => row.id === transactionToAllocate.id)
    : -1;
  const baseIndex = openIndex >= 0 ? openIndex : (allocateIndex ?? -1);
  const previousPayment = baseIndex > 0 ? (transactions[baseIndex - 1] ?? null) : null;
  const nextPayment =
    baseIndex < 0 ? null : (transactions[openIndex >= 0 ? openIndex + 1 : baseIndex] ?? null);

  const handleEdit = (transaction: TransactionDto) => {
    setTransactionToEdit(transaction);
  };

  const printCashReceipt = (transaction: TransactionDto) => {
    const title = transaction.type === 'INCOME' ? 'Potvrda o prijemu novca' : 'Isplatnica';
    const counterparty =
      transaction.partner ?? transaction.supplier ?? transaction.route ?? transaction.note ?? '';
    const popup = window.open('', '_blank', 'width=760,height=900');

    if (!popup) {
      return;
    }

    popup.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 40px; color: #111; }
    h1 { font-size: 24px; margin: 0 0 24px; text-transform: uppercase; }
    .row { display: flex; justify-content: space-between; border-bottom: 1px solid #ddd; padding: 10px 0; gap: 24px; }
    .label { color: #555; }
    .value { font-weight: 700; text-align: right; }
    .signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 64px; margin-top: 72px; }
    .line { border-top: 1px solid #111; padding-top: 8px; text-align: center; }
  </style>
</head>
<body>
  <h1>${escapeHtml(title)}</h1>
  <div class="row"><span class="label">Datum</span><span class="value">${formatDate(
    transaction.occurredAt,
  )}</span></div>
  <div class="row"><span class="label">Iznos</span><span class="value">${formatMoney(
    transaction.amount,
  )}</span></div>
  <div class="row"><span class="label">Stranka</span><span class="value">${escapeHtml(
    counterparty || '-',
  )}</span></div>
  <div class="row"><span class="label">Opis</span><span class="value">${escapeHtml(
    transaction.note ?? '-',
  )}</span></div>
  <div class="row"><span class="label">Interni broj</span><span class="value">${escapeHtml(
    transaction.id,
  )}</span></div>
  <div class="signatures">
    <div class="line">Predao</div>
    <div class="line">Primio</div>
  </div>
  <script>window.print();</script>
</body>
</html>`);
    popup.document.close();
  };

  return (
    <>
      <PageHeader
        title="Finansije"
        description="Finansijski promet preko izvoda, ručne transakcije i odvojeni pregled prihoda i rashoda."
        actions={
          activeTab === 'overview' || activeTab === 'vat' ? null : isStatements ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={openStatementForm}>
                <Plus className="size-4" aria-hidden />
                Ručna stavka
              </Button>
              <BankStatementImportButton />
            </div>
          ) : (
            <Button onClick={openTransactionForm}>
              <Plus className="size-4" aria-hidden />
              {activeTab === 'cash' ? 'Nova keš stavka' : 'Nova transakcija'}
            </Button>
          )
        }
      />

      <div className="mb-6 flex gap-1 overflow-x-auto border-b">
        {FINANCE_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => {
              setActiveTab(tab.id);
              setPage(1);
              setUnlinkedOnly(false);
              closeForm();
              setTransactionToAllocate(null);
            }}
            className={cn(
              'shrink-0 border-b-2 px-3 py-2 text-sm transition-colors',
              activeTab === tab.id
                ? 'border-primary text-foreground font-medium'
                : 'text-muted-foreground hover:text-foreground border-transparent',
            )}
          >
            {tab.label}
            {tab.id === 'statements' && unresolvedCount > 0 ? (
              <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                {unresolvedCount}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {linkedPayment.isError ? (
        <div className="mb-6">
          <ErrorState
            error={linkedPayment.error}
            title="Uplata sa kartice nije učitana"
            onRetry={() => void linkedPayment.refetch()}
          />
        </div>
      ) : null}

      {unresolvedQuery.isError ? (
        <ErrorState
          error={unresolvedQuery.error}
          title="Neraspoređene uplate nisu učitane"
          onRetry={() => void unresolvedQuery.refetch()}
        />
      ) : unresolvedCount > 0 && !(isStatements && unlinkedOnly) ? (
        <div
          role="status"
          className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100"
        >
          <span>
            {unresolvedCount}{' '}
            {unresolvedCount === 1 ? 'stavka izvoda nije povezana' : 'stavki izvoda nije povezano'}{' '}
            sa računima.
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setActiveTab('statements');
              setUnlinkedOnly(true);
              setPage(1);
              setSearchInput('');
              setSearch('');
              setTypeFilter(ALL);
              setCategoryFilter(ALL);
              setFrom('');
              setTo('');
              closeForm();
            }}
          >
            Prikaži nepovezane
          </Button>
        </div>
      ) : null}

      {activeTab === 'overview' ? <FinanceOverview onSettleAdvance={setGroupToSettle} /> : null}

      {activeTab === 'vat' ? <VatReportCard /> : null}

      {activeTab !== 'overview' && activeTab !== 'vat' ? (
        <>
          {activeTab === 'cash' ? (
            <div className="mb-6">
              <CashTripsLedger />
            </div>
          ) : null}

          {isStatements ? (
            <MissingStatementsAlert
              onShowPeriod={(periodFrom, periodTo) => {
                setUnlinkedOnly(false);
                setSearchInput('');
                setSearch('');
                setFrom(periodFrom);
                setTo(periodTo);
                setPage(1);
              }}
            />
          ) : null}

          {activeTab === 'ledger' ? (
            <div className="mb-6">
              <UnsettledAdvancesCard onSettle={setGroupToSettle} />
            </div>
          ) : null}

          <Card className="shadow-none">
            <CardHeader>
              <CardTitle>
                {isStatements
                  ? 'Stavke izvoda'
                  : activeTab === 'cash'
                    ? 'Ostale keš transakcije'
                    : 'Sve transakcije'}
              </CardTitle>
              <CardDescription>
                {isStatements
                  ? 'Kliknite na stavku da je povežete sa računima.'
                  : total === 0
                    ? 'Još nema knjiženja.'
                    : `${total} ${total === 1 ? 'transakcija' : 'transakcija'} u evidenciji.`}
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-4 px-0">
              {isStatements ? (
                <div className="flex flex-wrap gap-2 px-6" role="group" aria-label="Prikaz stavki">
                  {(
                    [
                      [false, 'Sve'],
                      [true, `Nepovezano (${unresolvedCount})`],
                    ] as const
                  ).map(([value, label]) => (
                    <Button
                      key={label}
                      type="button"
                      size="sm"
                      variant={unlinkedOnly === value ? 'default' : 'outline'}
                      aria-pressed={unlinkedOnly === value}
                      className="rounded-full"
                      onClick={() => {
                        setUnlinkedOnly(value);
                        setPage(1);
                      }}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              ) : null}
              <div className="flex flex-col gap-3 px-6 lg:flex-row lg:flex-wrap lg:items-end">
                <div className="min-w-0 flex-1 space-y-1.5 lg:min-w-64">
                  <Label htmlFor="transaction-search" className="text-xs">
                    Pretraga
                  </Label>
                  <div className="relative">
                    <Input
                      id="transaction-search"
                      value={searchInput}
                      onChange={(event) => setSearchInput(event.target.value)}
                      placeholder="Stranka, napomena, broj izvoda ili iznos"
                      className="pr-9"
                    />
                    <SearchSpinner active={isSearching} />
                  </div>
                </div>

                {isStatements ? null : (
                  <>
                    <div className="space-y-1.5 lg:w-40">
                      <Label className="text-xs">Tip</Label>
                      <Select
                        value={typeFilter}
                        onValueChange={(value) => {
                          setTypeFilter(value as typeof ALL | TransactionType);
                          setPage(1);
                        }}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={ALL}>Svi tipovi</SelectItem>
                          {TRANSACTION_TYPES.map((value) => (
                            <SelectItem key={value} value={value}>
                              {TRANSACTION_TYPE_LABELS[value]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5 lg:w-48">
                      <Label className="text-xs">Kategorija</Label>
                      <Select
                        value={categoryFilter}
                        onValueChange={(value) => {
                          setCategoryFilter(value as typeof ALL | TransactionCategory);
                          setPage(1);
                        }}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={ALL}>Sve kategorije</SelectItem>
                          {TRANSACTION_CATEGORIES.map((value) => (
                            <SelectItem key={value} value={value}>
                              {TRANSACTION_CATEGORY_LABELS[value]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </>
                )}

                <div className="space-y-1.5 lg:w-40">
                  <Label htmlFor="from" className="text-xs">
                    Od
                  </Label>
                  <DateField
                    id="from"
                    value={from}
                    onChange={(value) => {
                      setFrom(value);
                      setPage(1);
                    }}
                  />
                </div>

                <div className="space-y-1.5 lg:w-40">
                  <Label htmlFor="to" className="text-xs">
                    Do
                  </Label>
                  <DateField
                    id="to"
                    value={to}
                    onChange={(value) => {
                      setTo(value);
                      setPage(1);
                    }}
                  />
                </div>

                <Button
                  variant="outline"
                  onClick={() => void query.refetch()}
                  disabled={query.isFetching}
                  aria-label="Osveži listu transakcija"
                >
                  <RefreshCw
                    className={cn('size-4', query.isFetching && 'animate-spin')}
                    aria-hidden
                  />
                  Osveži
                </Button>
                <FinanceExportMenu
                  params={{
                    ...(search ? { search } : {}),
                    ...(type ? { type } : {}),
                    ...(category ? { category } : {}),
                    ...(sourceType ? { sourceType } : {}),
                    ...(paymentMethod ? { paymentMethod } : {}),
                    ...(from ? { from } : {}),
                    ...(to ? { to } : {}),
                  }}
                />
              </div>

              {query.isError ? (
                <ErrorState
                  error={query.error}
                  title="Lista transakcija nije učitana"
                  retryLabel="Pokušaj ponovo"
                  retryingLabel="Učitavanje…"
                  onRetry={() => void query.refetch()}
                  isRetrying={query.isFetching}
                />
              ) : (
                <RefreshingContent active={isSearching}>
                  {isStatements ? (
                    <StatementsTable
                      transactions={transactions}
                      isLoading={query.isPending}
                      hasFilters={search.length > 0 || Boolean(from) || Boolean(to) || unlinkedOnly}
                      openId={transactionToAllocate?.id ?? null}
                      onOpen={openAllocation}
                      onEdit={handleEdit}
                      onRequestDelete={setTransactionToDelete}
                      emptyAction={<BankStatementImportButton />}
                    />
                  ) : (
                    <StatementsTable
                      variant="all"
                      transactions={transactions}
                      isLoading={query.isPending}
                      hasFilters={
                        search.length > 0 ||
                        Boolean(type) ||
                        Boolean(category) ||
                        Boolean(from) ||
                        Boolean(to)
                      }
                      openId={transactionToAllocate?.id ?? null}
                      onOpen={openAllocation}
                      onEdit={handleEdit}
                      onRequestDelete={setTransactionToDelete}
                      onViewDetails={setTransactionToView}
                      onPrintCashReceipt={printCashReceipt}
                      emptyAction={
                        <Button size="sm" onClick={openTransactionForm}>
                          {activeTab === 'cash' ? 'Dodaj keš stavku' : 'Dodaj transakciju'}
                        </Button>
                      }
                    />
                  )}
                </RefreshingContent>
              )}

              {totalPages > 1 ? (
                <div className="flex items-center justify-between gap-4 px-6 pt-2">
                  <p className="text-muted-foreground text-sm">
                    Strana {pagination?.page ?? page} od {totalPages}
                  </p>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPage((current) => Math.max(1, current - 1))}
                      disabled={page <= 1 || query.isFetching}
                    >
                      Prethodna
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                      disabled={page >= totalPages || query.isFetching}
                    >
                      Sledeća
                    </Button>
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>
        </>
      ) : null}

      <TransactionSheet
        open={showTransactionForm}
        transaction={
          transactionToEdit && transactionToEdit.sourceType !== 'BANK_STATEMENT'
            ? transactionToEdit
            : undefined
        }
        onOpenChange={(open) => {
          if (!open) closeForm();
        }}
        fixedPaymentMethod={activeTab === 'cash' ? 'CASH' : undefined}
        title={
          activeTab === 'cash'
            ? transactionToEdit
              ? 'Izmena keš stavke'
              : 'Nova keš stavka'
            : undefined
        }
        description={
          activeTab === 'cash'
            ? 'Keš primanja i isplate vode se odvojeno od bankarskih izvoda.'
            : undefined
        }
      />

      <TransactionDetailsSheet
        transaction={transactionToView}
        onOpenChange={(open) => {
          if (!open) setTransactionToView(null);
        }}
      />

      <BankStatementEntrySheet
        open={showStatementForm}
        transaction={transactionToEdit?.sourceType === 'BANK_STATEMENT' ? transactionToEdit : null}
        onOpenChange={(open) => {
          if (!open) closeForm();
        }}
        onSavedAndLink={(saved) => {
          closeForm();
          openAllocation(saved);
        }}
      />

      <PaymentSheet
        transaction={transactionToAllocate}
        onOpenChange={(open) => {
          if (!open) {
            setTransactionToAllocate(null);
            setAllocateIndex(null);
          }
        }}
        previous={previousPayment}
        next={nextPayment}
        onNavigate={openAllocation}
        positionLabel={
          baseIndex >= 0 && transactions.length > 0
            ? `${Math.min(baseIndex + 1, transactions.length)} / ${transactions.length} na strani`
            : null
        }
      />

      <DeleteTransactionDialog
        transaction={transactionToDelete}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            setTransactionToDelete(null);
          }
        }}
      />

      <SettleAdvancesDialog
        group={groupToSettle}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            setGroupToSettle(null);
          }
        }}
      />
    </>
  );
}
