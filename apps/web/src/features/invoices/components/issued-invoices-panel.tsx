'use client';

import {
  ISSUED_INVOICE_FILTER_LABELS,
  ISSUED_INVOICE_FILTERS,
  ISSUED_INVOICE_SEF_FILTER_LABELS,
  ISSUED_INVOICE_SEF_FILTERS,
  type IssuedInvoiceDto,
  type IssuedInvoiceFilter,
  type IssuedInvoiceSefFilter,
} from '@rental-admin/shared';
import { ChevronRight, ReceiptText } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useDeferredValue, useState } from 'react';

import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { TableSkeleton } from '@/components/common/table-skeleton';
import {
  RefreshingContent,
  SearchSpinner,
  isShowingStaleRows,
} from '@/components/common/search-status';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  InvoicePaymentStatus,
  InvoiceSefStatus,
} from '@/features/invoices/components/invoice-status';
import { IssuedInvoiceSheet } from '@/features/invoices/components/issued-invoice-sheet';
import { useIssuedInvoices } from '@/features/invoices/hooks/use-issued-invoices';
import { formatDate, formatEuro, formatMoney } from '@/lib/format';
import { openRowOnClick } from '@/lib/row-click';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 25;

const EMPTY_TITLES: Record<IssuedInvoiceFilter, string> = {
  ALL: 'Još nema izdatih faktura',
  UNPAID: 'Sve fakture su plaćene',
  OVERDUE: 'Nijedna faktura ne kasni',
  PAID: 'Još nema plaćenih faktura',
  SEF_ATTENTION: 'Nijedna faktura nema grešku na SEF-u',
  VOIDED: 'Nema odbijenih ni storniranih faktura',
  UNINVOICED: 'Sve odrađene vožnje su fakturisane',
};

function SummaryTile({
  label,
  value,
  hint,
  tone,
  active,
  onClick,
}: {
  label: string;
  value: string;
  hint: string;
  tone: 'amber' | 'red' | 'orange';
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'bg-card hover:bg-muted/50 rounded-xl border p-4 text-left transition-colors',
        active && 'ring-primary ring-2',
      )}
    >
      <span className="text-muted-foreground flex items-center gap-1.5 text-xs font-medium">
        <span
          className={cn(
            'size-2 rounded-full',
            tone === 'amber' && 'bg-amber-500',
            tone === 'red' && 'bg-red-500',
            tone === 'orange' && 'bg-orange-500',
          )}
          aria-hidden
        />
        {label}
      </span>
      <span className="mt-1 block text-xl font-semibold tabular-nums">{value}</span>
      <span className="text-muted-foreground block text-xs">{hint}</span>
    </button>
  );
}

/** Serbian noun form after a count: 1 faktura, 2 fakture, 5 faktura. */
const pluralSr = (count: number, one: string, few: string, many: string): string => {
  const lastTwo = count % 100;
  const last = count % 10;

  if (last === 1 && lastTwo !== 11) return `${count} ${one}`;
  if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return `${count} ${few}`;

  return `${count} ${many}`;
};

const invoiceCountLabel = (count: number): string =>
  pluralSr(count, 'faktura', 'fakture', 'faktura');

const tripCountLabel = (count: number): string => pluralSr(count, 'vožnja', 'vožnje', 'vožnji');

function AmountCell({ invoice }: { invoice: IssuedInvoiceDto }) {
  if (invoice.kind === 'UNINVOICED_TRIP' && invoice.totalAmount === 0) {
    return <span className="text-muted-foreground text-sm">bez cene</span>;
  }

  const showsRemainder =
    invoice.paidAmount > 0.005 && (invoice.status === 'PARTIAL' || invoice.status === 'OVERDUE');

  return (
    <div className="space-y-0.5">
      <span className="font-semibold whitespace-nowrap tabular-nums">
        {invoice.currencyTotalAmount !== null
          ? formatEuro(invoice.currencyTotalAmount)
          : formatMoney(invoice.totalAmount)}
      </span>
      {showsRemainder ? (
        <span className="text-muted-foreground block text-xs whitespace-nowrap">
          ostalo {formatMoney(invoice.remainingAmount)}
        </span>
      ) : invoice.currencyTotalAmount !== null ? (
        <span className="text-muted-foreground block text-xs whitespace-nowrap">
          {formatMoney(invoice.totalAmount)}
        </span>
      ) : null}
    </div>
  );
}

/**
 * "Izdate": every invoice the firm issued, sent to SEF or not, as one list of documents with what
 * the customer still owes. A row opens the invoice; a trip still to invoice opens the trip.
 */
export function IssuedInvoicesPanel({ sefEnabled }: { sefEnabled: boolean }) {
  const router = useRouter();
  const [filter, setFilter] = useState<IssuedInvoiceFilter>('ALL');
  const [sefFilter, setSefFilter] = useState<IssuedInvoiceSefFilter>('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [opened, setOpened] = useState<IssuedInvoiceDto | null>(null);
  const deferredSearch = useDeferredValue(search.trim());
  const query = useIssuedInvoices({
    page,
    limit: PAGE_SIZE,
    filter,
    sef: sefEnabled ? sefFilter : 'ALL',
    search: deferredSearch || undefined,
  });
  const isSearching = search.trim() !== deferredSearch || isShowingStaleRows(query);
  const invoices = query.data?.invoices;
  const pagination = query.data?.pagination;
  const summary = query.data?.summary;
  const filters = ISSUED_INVOICE_FILTERS.filter((value) => sefEnabled || value !== 'SEF_ATTENTION');
  const columnCount = sefEnabled ? 5 : 4;
  const isUninvoiced = filter === 'UNINVOICED';

  const choose = (value: IssuedInvoiceFilter) => {
    setFilter((current) => (current === value && value !== 'ALL' ? 'ALL' : value));
    setPage(1);
  };

  const filterCount = (value: IssuedInvoiceFilter): number | null => {
    if (!summary) return null;
    if (value === 'UNPAID') return summary.unpaidCount;
    if (value === 'OVERDUE') return summary.overdueCount;
    if (value === 'SEF_ATTENTION') return summary.sefAttentionCount;
    if (value === 'UNINVOICED') return summary.uninvoicedCount;

    return null;
  };

  return (
    <>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <SummaryTile
          label="Neplaćeno"
          value={summary ? formatMoney(summary.unpaidAmount) : '…'}
          hint={summary ? invoiceCountLabel(summary.unpaidCount) : ' '}
          tone="amber"
          active={filter === 'UNPAID'}
          onClick={() => choose('UNPAID')}
        />
        <SummaryTile
          label="Od toga kasni"
          value={summary ? formatMoney(summary.overdueAmount) : '…'}
          hint={summary ? `${invoiceCountLabel(summary.overdueCount)} posle roka` : ' '}
          tone="red"
          active={filter === 'OVERDUE'}
          onClick={() => choose('OVERDUE')}
        />
        <SummaryTile
          label="Čeka fakturu"
          value={summary ? tripCountLabel(summary.uninvoicedCount) : '…'}
          hint="odrađene, a nisu fakturisane"
          tone="orange"
          active={isUninvoiced}
          onClick={() => choose('UNINVOICED')}
        />
      </div>

      <Card className="mb-4 shadow-none">
        <CardContent className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Prikaz faktura">
              {filters.map((value) => {
                const count = filterCount(value);

                return (
                  <Button
                    key={value}
                    type="button"
                    size="sm"
                    variant={filter === value ? 'default' : 'outline'}
                    aria-pressed={filter === value}
                    onClick={() => {
                      setFilter(value);
                      setPage(1);
                    }}
                  >
                    {ISSUED_INVOICE_FILTER_LABELS[value]}
                    {count ? (
                      <span
                        className={cn(
                          'rounded-full px-1.5 text-xs tabular-nums',
                          filter === value ? 'bg-primary-foreground/20' : 'bg-muted',
                        )}
                      >
                        {count}
                      </span>
                    ) : null}
                  </Button>
                );
              })}
            </div>
            {sefEnabled ? (
              <div
                className={cn(
                  'flex flex-wrap items-center gap-2',
                  isUninvoiced && 'pointer-events-none opacity-50',
                )}
                role="group"
                aria-label="Faktura na SEF-u"
              >
                <span className="text-muted-foreground text-xs font-medium">SEF:</span>
                <div className="bg-muted inline-flex rounded-lg p-0.5">
                  {ISSUED_INVOICE_SEF_FILTERS.map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={sefFilter === value}
                      disabled={isUninvoiced}
                      onClick={() => {
                        setSefFilter(value);
                        setPage(1);
                      }}
                      className={cn(
                        'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                        sefFilter === value
                          ? 'bg-background text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {ISSUED_INVOICE_SEF_FILTER_LABELS[value]}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
          <div className="space-y-1.5 lg:w-72">
            <Label htmlFor="issued-invoices-search">Pretraga</Label>
            <div className="relative">
              <Input
                id="issued-invoices-search"
                placeholder="Broj, kupac, opis ili iznos"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                className="pr-9"
              />
              <SearchSpinner active={isSearching} />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="shadow-none">
        <CardContent className="space-y-4 px-0">
          {query.isError ? (
            <ErrorState
              error={query.error}
              title="Fakture nisu učitane"
              retryLabel="Pokušaj ponovo"
              retryingLabel="Učitavanje…"
              onRetry={() => void query.refetch()}
              isRetrying={query.isFetching}
              className="m-6"
            />
          ) : invoices && invoices.length === 0 ? (
            <EmptyState
              icon={ReceiptText}
              title={deferredSearch ? 'Ništa ne odgovara pretrazi' : EMPTY_TITLES[filter]}
              description={
                filter === 'ALL' && !deferredSearch
                  ? 'Faktura se izdaje na vožnji, dugmetom „Fakturiši“.'
                  : 'Promenite prikaz ili pretragu.'
              }
            />
          ) : (
            <RefreshingContent active={isSearching}>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[170px] pl-6">
                        {isUninvoiced ? 'Vožnja' : 'Faktura'}
                      </TableHead>
                      <TableHead>Kupac / opis</TableHead>
                      <TableHead className="w-[150px] text-right">Iznos</TableHead>
                      {sefEnabled ? <TableHead className="w-[140px]">SEF</TableHead> : null}
                      <TableHead className="w-[170px] pr-6">Naplata</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {!invoices ? (
                      <TableSkeleton columns={columnCount} />
                    ) : (
                      invoices.map((invoice) => (
                        <TableRow
                          key={invoice.key}
                          className={cn(
                            'group cursor-pointer',
                            invoice.status === 'VOIDED' && 'opacity-60',
                          )}
                          onClick={openRowOnClick(() =>
                            invoice.kind === 'UNINVOICED_TRIP'
                              ? router.push(`/trips/${invoice.tripId}`)
                              : setOpened(invoice),
                          )}
                        >
                          <TableCell className="pl-6">
                            <span
                              className={cn(
                                'block font-medium',
                                !invoice.number && 'text-muted-foreground font-normal',
                              )}
                            >
                              {invoice.number ?? 'Bez broja'}
                            </span>
                            <span className="text-muted-foreground block text-xs">
                              {invoice.issuedAt
                                ? `izdata ${formatDate(invoice.issuedAt)}`
                                : `vožnja ${formatDate(invoice.serviceDate)}`}
                            </span>
                          </TableCell>
                          <TableCell className="max-w-0">
                            <span className="block truncate font-medium">{invoice.customer}</span>
                            <span className="text-muted-foreground block truncate text-xs">
                              {[
                                invoice.description,
                                invoice.tripCount > 1 ? `serija, ${invoice.tripCount} dana` : null,
                                invoice.issuedAt
                                  ? `promet ${formatDate(invoice.serviceDate)}`
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          </TableCell>
                          <TableCell className="text-right">
                            <AmountCell invoice={invoice} />
                          </TableCell>
                          {sefEnabled ? (
                            <TableCell>
                              <InvoiceSefStatus invoice={invoice} />
                            </TableCell>
                          ) : null}
                          <TableCell className="pr-6">
                            <div className="flex items-center justify-between gap-2">
                              {invoice.kind === 'UNINVOICED_TRIP' ? (
                                <span className="text-sm font-medium text-orange-700 dark:text-orange-300">
                                  Fakturiši na vožnji
                                </span>
                              ) : (
                                <InvoicePaymentStatus invoice={invoice} />
                              )}
                              <ChevronRight
                                className="text-muted-foreground size-4 shrink-0 opacity-0 transition-opacity group-hover:opacity-100"
                                aria-hidden
                              />
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </RefreshingContent>
          )}

          {pagination && pagination.totalPages > 1 ? (
            <div className="flex items-center justify-end gap-2 px-6">
              <span className="text-muted-foreground text-xs tabular-nums">
                Strana {pagination.page} od {pagination.totalPages} · ukupno {pagination.total}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                Prethodna
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage(page + 1)}
              >
                Sledeća
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <IssuedInvoiceSheet
        invoice={opened}
        onOpenChange={(open) => {
          if (!open) {
            setOpened(null);
          }
        }}
      />
    </>
  );
}
