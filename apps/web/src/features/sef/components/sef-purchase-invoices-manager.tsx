'use client';

import {
  SEF_PURCHASE_INVOICE_ANSWERABLE_STATUSES,
  SEF_PURCHASE_INVOICE_STATUS_LABELS,
  type SefPurchaseInvoiceDto,
  type SefPurchaseInvoiceStatus,
} from '@rental-admin/shared';
import { Check, FileDown, Inbox, ReceiptText, X } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';

import { DateField } from '@/components/common/date-field';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageHeader } from '@/components/common/page-header';
import { TableSkeleton } from '@/components/common/table-skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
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
  SefPurchaseAnswerDialog,
  type SefPurchaseAnswer,
} from '@/features/sef/components/sef-purchase-answer-dialog';
import { SefPurchaseExpenseDialog } from '@/features/sef/components/sef-purchase-expense-dialog';
import {
  useDownloadSefPurchaseInvoicePdf,
  useSefPurchaseInvoices,
} from '@/features/sef/hooks/use-sef-purchase-invoices';
import { formatDate, formatEuro, formatMoney } from '@/lib/format';

const STATUS_VARIANT: Record<
  SefPurchaseInvoiceStatus,
  'default' | 'secondary' | 'destructive' | 'outline'
> = {
  NEW: 'outline',
  SEEN: 'outline',
  RENOTIFIED: 'outline',
  APPROVED: 'default',
  REJECTED: 'destructive',
  CANCELLED: 'secondary',
  STORNO: 'secondary',
  DELETED: 'secondary',
  SENDINGINPROGRESS: 'outline',
  UNKNOWN: 'outline',
};

const DOCUMENT_TYPE_LABELS: Record<string, string> = {
  CreditNote: 'Knjižno odobrenje',
  DebitNote: 'Knjižno zaduženje',
  Prepayment: 'Avansni račun',
};

const localIsoDate = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
};

/** From the first day of last month to today: covers a monthly invoice and everything since. */
const defaultPeriod = (): { from: string; to: string } => {
  const today = new Date();

  return {
    from: localIsoDate(new Date(today.getFullYear(), today.getMonth() - 1, 1)),
    to: localIsoDate(today),
  };
};

/** Rejected or withdrawn: nothing to book, so no hint either. */
const CLOSED_STATUSES: readonly SefPurchaseInvoiceStatus[] = [
  'REJECTED',
  'CANCELLED',
  'STORNO',
  'DELETED',
];

const isAnswerable = (invoice: SefPurchaseInvoiceDto): boolean =>
  SEF_PURCHASE_INVOICE_ANSWERABLE_STATUSES.includes(invoice.status);

const amountText = (invoice: SefPurchaseInvoiceDto): string =>
  invoice.currency === 'EUR'
    ? formatEuro(invoice.grossAmount)
    : invoice.currency === 'RSD'
      ? formatMoney(invoice.grossAmount)
      : `${invoice.grossAmount.toFixed(2)} ${invoice.currency}`;

const COLUMNS = 5;

/** Incoming invoices on SEF: read the PDF, accept or reject, book as an expense. */
export function SefPurchaseInvoicesManager({ embedded = false }: { embedded?: boolean }) {
  const [period, setPeriod] = useState(defaultPeriod);
  const [waitingOnly, setWaitingOnly] = useState(false);
  const [answer, setAnswer] = useState<SefPurchaseAnswer | null>(null);
  const [toBook, setToBook] = useState<SefPurchaseInvoiceDto | null>(null);
  const validPeriod = Boolean(period.from && period.to && period.from <= period.to);
  const query = useSefPurchaseInvoices({ from: period.from, to: period.to }, validPeriod);
  const pdf = useDownloadSefPurchaseInvoicePdf();

  const invoices = useMemo(
    () => (query.data ?? []).filter((invoice) => !waitingOnly || isAnswerable(invoice)),
    [query.data, waitingOnly],
  );
  const waitingCount = (query.data ?? []).filter(isAnswerable).length;

  return (
    <>
      {embedded ? null : (
        <PageHeader
          title="Ulazni računi"
          description="Računi dobavljača sa SEF-a: pregled, prihvatanje ili odbijanje i prebacivanje u troškove."
        />
      )}

      <Card className="mb-4 shadow-none">
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-end">
          <div className="space-y-1.5">
            <Label htmlFor="sef-purchase-from">Stigli od</Label>
            <DateField
              id="sef-purchase-from"
              value={period.from}
              onChange={(from) => setPeriod((current) => ({ ...current, from }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sef-purchase-to">do</Label>
            <DateField
              id="sef-purchase-to"
              value={period.to}
              onChange={(to) => setPeriod((current) => ({ ...current, to }))}
            />
          </div>
          <div className="flex items-center gap-2 sm:pb-2">
            <Checkbox
              id="sef-purchase-waiting"
              checked={waitingOnly}
              onCheckedChange={(checked) => setWaitingOnly(checked === true)}
            />
            <Label htmlFor="sef-purchase-waiting" className="font-normal">
              Samo oni koji čekaju odgovor{waitingCount > 0 ? ` (${waitingCount})` : ''}
            </Label>
          </div>
        </CardContent>
      </Card>

      <Card className="shadow-none">
        <CardContent className="px-0">
          {!validPeriod ? (
            <EmptyState
              icon={Inbox}
              title="Izaberite period"
              description="Unesite datume od i do, najviše godinu dana."
            />
          ) : query.isError ? (
            <ErrorState
              error={query.error}
              title="Ulazni računi nisu učitani sa SEF-a"
              retryLabel="Pokušaj ponovo"
              retryingLabel="Učitavanje…"
              onRetry={() => void query.refetch()}
              isRetrying={query.isFetching}
              className="m-6"
            />
          ) : query.data && invoices.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title={waitingOnly ? 'Nema računa koji čekaju odgovor' : 'Nema ulaznih računa'}
              description="SEF u ovom periodu nema računa za vašu firmu."
            />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[110px] pl-6">Stigao</TableHead>
                    <TableHead>Dobavljač / račun</TableHead>
                    <TableHead className="w-[160px] text-right">Za uplatu</TableHead>
                    <TableHead className="w-[130px]">Status</TableHead>
                    <TableHead className="pr-6 text-right">Akcije</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!query.data ? (
                    <TableSkeleton columns={COLUMNS} />
                  ) : (
                    invoices.map((invoice) => (
                      <TableRow key={invoice.id}>
                        <TableCell className="pl-6 whitespace-nowrap">
                          {formatDate(invoice.sentAt?.slice(0, 10) ?? null)}
                        </TableCell>
                        <TableCell className="max-w-0">
                          <span className="block truncate font-medium">{invoice.supplierName}</span>
                          <span className="text-muted-foreground block truncate text-xs">
                            {[
                              `račun ${invoice.documentNumber}`,
                              DOCUMENT_TYPE_LABELS[invoice.documentType] || null,
                              `PIB ${invoice.supplierTaxId ?? '—'}`,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap tabular-nums">
                          <span className="font-semibold">{amountText(invoice)}</span>
                          <span className="text-muted-foreground block text-xs">
                            rok {formatDate(invoice.dueDate)}
                          </span>
                        </TableCell>
                        <TableCell>
                          <Badge variant={STATUS_VARIANT[invoice.status]}>
                            {SEF_PURCHASE_INVOICE_STATUS_LABELS[invoice.status]}
                          </Badge>
                        </TableCell>
                        <TableCell className="pr-6">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <Button
                              type="button"
                              size="icon-sm"
                              variant="ghost"
                              aria-label={`PDF računa ${invoice.documentNumber}`}
                              title="Preuzmi PDF"
                              disabled={pdf.isPending && pdf.variables === invoice.id}
                              onClick={() => pdf.mutate(invoice.id)}
                            >
                              <FileDown className="size-4" aria-hidden />
                            </Button>
                            {isAnswerable(invoice) ? (
                              <>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setAnswer({ invoice, accepted: true })}
                                >
                                  <Check className="size-4" aria-hidden />
                                  Prihvati
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setAnswer({ invoice, accepted: false })}
                                >
                                  <X className="size-4" aria-hidden />
                                  Odbij
                                </Button>
                              </>
                            ) : null}
                            {invoice.expenseId ? (
                              <>
                                {CLOSED_STATUSES.includes(invoice.status) ? (
                                  <span className="self-center px-2 text-xs font-medium text-rose-700 dark:text-rose-400">
                                    Već je u troškovima — proverite trošak
                                  </span>
                                ) : null}
                                <Button type="button" size="sm" variant="secondary" asChild>
                                  <Link href="/expenses">
                                    <ReceiptText className="size-4" aria-hidden />U troškovima
                                  </Link>
                                </Button>
                              </>
                            ) : invoice.expenseBlockedReason ? (
                              CLOSED_STATUSES.includes(invoice.status) ? null : (
                                <span
                                  className="text-muted-foreground self-center px-2 text-xs"
                                  title={invoice.expenseBlockedReason}
                                >
                                  Trošak ručno
                                </span>
                              )
                            ) : (
                              <Button type="button" size="sm" onClick={() => setToBook(invoice)}>
                                <ReceiptText className="size-4" aria-hidden />U troškove
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <SefPurchaseAnswerDialog answer={answer} onClose={() => setAnswer(null)} />
      <SefPurchaseExpenseDialog invoice={toBook} onClose={() => setToBook(null)} />
    </>
  );
}
