'use client';

import {
  isSefInvoiceVoidStatus,
  SEF_SALES_INVOICE_FILTER_LABELS,
  SEF_SALES_INVOICE_FILTERS,
  type SefSalesInvoiceFilter,
  type SefSalesInvoiceListItemDto,
} from '@rental-admin/shared';
import { ExternalLink, FileDown, FileText, RefreshCw, Send } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useDeferredValue, useState } from 'react';

import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageHeader } from '@/components/common/page-header';
import { TableSkeleton } from '@/components/common/table-skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  RefreshingContent,
  SearchSpinner,
  isShowingStaleRows,
} from '@/components/common/search-status';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { SefInvoiceStatusBadge } from '@/features/sef/components/sef-invoice-status-badge';
import {
  useDownloadSefSalesInvoicePdf,
  useDownloadSefVatNotice,
} from '@/features/sef/hooks/use-trip-sef';
import {
  useRefreshOpenSefInvoices,
  useSefSalesInvoices,
} from '@/features/sef/hooks/use-sef-sales-invoices';
import { formatDateTime, formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';
import { openRowOnClick } from '@/lib/row-click';

const COLUMNS = 5;
const PAGE_SIZE = 20;

const EMPTY_TITLES: Record<SefSalesInvoiceFilter, string> = {
  ALL: 'Još nijedan račun nije poslat na SEF',
  ATTENTION: 'Nijedan račun ne traži pažnju',
  WAITING: 'Nijedan račun ne čeka kupca',
  APPROVED: 'Nema prihvaćenih računa',
  CLOSED: 'Nema otkazanih ni storniranih računa',
};

function tripLabel(invoice: SefSalesInvoiceListItemDto): string {
  if (invoice.targetType === 'TRIP_SERIES_MONTH') {
    return `Serija, ${invoice.tripCount} ${invoice.tripCount === 1 ? 'vožnja' : 'vožnji'}`;
  }

  return invoice.tripReferenceNumber ?? 'Vožnja';
}

/**
 * Outgoing invoices: everything the firm sent to SEF, with its status. Sending, cancelling and
 * storno stay on the trip, where the invoice is made.
 */
export function SefSalesInvoicesManager({ embedded = false }: { embedded?: boolean }) {
  const [filter, setFilter] = useState<SefSalesInvoiceFilter>('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const deferredSearch = useDeferredValue(search.trim());
  const vatNotice = useDownloadSefVatNotice();
  const pdf = useDownloadSefSalesInvoicePdf();
  const router = useRouter();
  const query = useSefSalesInvoices({
    page,
    limit: PAGE_SIZE,
    filter,
    search: deferredSearch || undefined,
  });
  const isSearching = search.trim() !== deferredSearch || isShowingStaleRows(query);
  const refresh = useRefreshOpenSefInvoices();
  const invoices = query.data?.invoices;
  const pagination = query.data?.pagination;
  const refreshButton = (
    <Button
      type="button"
      variant="outline"
      disabled={refresh.isPending}
      onClick={() => refresh.mutate()}
    >
      <RefreshCw className={cn('size-4', refresh.isPending && 'animate-spin')} aria-hidden />
      {refresh.isPending ? 'Proveravam na SEF-u…' : 'Osveži statuse sa SEF-a'}
    </Button>
  );

  return (
    <>
      {embedded ? (
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-muted-foreground text-sm">
            Svako slanje na SEF i njegov status, i ponovljeni pokušaji.
          </p>
          {refreshButton}
        </div>
      ) : (
        <PageHeader
          title="Izlazni računi"
          description="Računi poslati kupcima preko SEF-a i njihov status. Slanje, otkazivanje i storno rade se na vožnji."
          actions={refreshButton}
        />
      )}

      <Card className="mb-4 shadow-none">
        <CardContent className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Prikaz računa">
            {SEF_SALES_INVOICE_FILTERS.map((value) => (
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
                {SEF_SALES_INVOICE_FILTER_LABELS[value]}
              </Button>
            ))}
          </div>
          <div className="space-y-1.5 lg:w-64">
            <Label htmlFor="sef-sales-search">Broj računa</Label>
            <div className="relative">
              <Input
                id="sef-sales-search"
                placeholder="npr. RC-2026-0007"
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
              title="Izlazni računi nisu učitani"
              retryLabel="Pokušaj ponovo"
              retryingLabel="Učitavanje…"
              onRetry={() => void query.refetch()}
              isRetrying={query.isFetching}
              className="m-6"
            />
          ) : invoices && invoices.length === 0 ? (
            <EmptyState
              icon={Send}
              title={deferredSearch ? 'Nema računa sa tim brojem' : EMPTY_TITLES[filter]}
              description={
                filter === 'ALL' && !deferredSearch
                  ? 'Račun se šalje sa stranice fakturisane vožnje, dugmetom „Pošalji na SEF“.'
                  : 'Promenite prikaz ili pretragu.'
              }
            />
          ) : (
            <RefreshingContent active={isSearching}>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[150px] pl-6">Poslat</TableHead>
                      <TableHead>Račun / kupac</TableHead>
                      <TableHead className="w-[150px] text-right">Iznos</TableHead>
                      <TableHead className="w-[180px]">Status</TableHead>
                      <TableHead className="pr-6 text-right">Akcije</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {!invoices ? (
                      <TableSkeleton columns={COLUMNS} />
                    ) : (
                      invoices.map((invoice) => (
                        <TableRow
                          key={invoice.id}
                          className={cn(
                            invoice.tripId && 'cursor-pointer',
                            invoice.superseded && 'opacity-60',
                          )}
                          onClick={
                            invoice.tripId
                              ? openRowOnClick(() => router.push(`/trips/${invoice.tripId}`))
                              : undefined
                          }
                        >
                          <TableCell className="pl-6 whitespace-nowrap">
                            {invoice.sentAt ? formatDateTime(invoice.sentAt) : '—'}
                            {invoice.sentByUsername ? (
                              <span className="text-muted-foreground block text-xs">
                                {invoice.sentByUsername}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell className="max-w-0">
                            <span className="font-medium">{invoice.invoiceNumber}</span>
                            {invoice.environment === 'DEMO' ? (
                              <Badge variant="outline" className="ml-2">
                                Demo
                              </Badge>
                            ) : null}
                            {invoice.superseded ? (
                              <span className="text-muted-foreground block text-xs">
                                Kasnije poslat ponovo
                              </span>
                            ) : invoice.stornoNumber ? (
                              <span className="text-muted-foreground block text-xs">
                                Storno {invoice.stornoNumber}
                              </span>
                            ) : null}
                            <span className="text-muted-foreground block truncate text-xs">
                              {[invoice.buyerName ?? 'Bez kupca', tripLabel(invoice)]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          </TableCell>
                          <TableCell className="text-right font-semibold tabular-nums whitespace-nowrap">
                            {formatMoney(invoice.grossAmount)}
                          </TableCell>
                          <TableCell className="max-w-56 whitespace-normal">
                            <SefInvoiceStatusBadge status={invoice.status} />
                            {invoice.lastError ? (
                              <span className="text-destructive mt-1 block text-xs">
                                {invoice.lastError}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell className="pr-6 text-right">
                            {invoice.sefSalesInvoiceId ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={pdf.isPending && pdf.variables === invoice.id}
                                onClick={() => pdf.mutate(invoice.id)}
                              >
                                <FileDown className="size-4" aria-hidden />
                                PDF
                              </Button>
                            ) : null}
                            {isSefInvoiceVoidStatus(invoice.status) ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={vatNotice.isPending && vatNotice.variables === invoice.id}
                                onClick={() => vatNotice.mutate(invoice.id)}
                              >
                                <FileText className="size-4" aria-hidden />
                                Izjava PDV
                              </Button>
                            ) : null}
                            {invoice.tripId ? (
                              <Button type="button" size="sm" variant="ghost" asChild>
                                <Link href={`/trips/${invoice.tripId}`}>
                                  <ExternalLink className="size-4" aria-hidden />
                                  Otvori vožnju
                                </Link>
                              </Button>
                            ) : (
                              <span className="text-muted-foreground text-xs">Vožnja obrisana</span>
                            )}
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
                Strana {pagination.page} od {pagination.totalPages}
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
    </>
  );
}
