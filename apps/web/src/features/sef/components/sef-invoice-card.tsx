'use client';

import {
  isSefInvoiceActive,
  isSefInvoiceVoidStatus,
  SEF_INVOICE_CANCELLABLE_STATUSES,
  SEF_INVOICE_STORNO_STATUSES,
  type SefInvoiceDto,
  type SefInvoiceStatus,
  type TripDto,
} from '@rental-admin/shared';
import { Ban, FileDown, FileText, RefreshCw, Send, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { ErrorState } from '@/components/common/error-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useOrganizationUsage } from '@/features/auth/hooks/use-organization-usage';
import { SefInvoiceActionDialog } from '@/features/sef/components/sef-invoice-action-dialog';
import { SefInvoiceStatusBadge } from '@/features/sef/components/sef-invoice-status-badge';
import { SefSendDialog } from '@/features/sef/components/sef-send-dialog';
import {
  useRefreshSefInvoiceStatus,
  useDownloadSefSalesInvoicePdf,
  useDownloadSefVatNotice,
  useTripSefState,
  type SefInvoiceAction,
} from '@/features/sef/hooks/use-trip-sef';
import { formatDateTime, formatMoney } from '@/lib/format';

/** SEF may still move these on (buyer answers, payment, due date), so opening the trip asks again. */
const REFRESH_ON_OPEN: readonly SefInvoiceStatus[] = [
  'NEW',
  'DRAFT',
  'SENDING',
  'SENT',
  'APPROVED',
  'OVERDUE',
  'UNKNOWN',
];

const RETRYABLE: readonly SefInvoiceStatus[] = ['PENDING', 'FAILED'];

function InvoiceDetails({ invoice }: { invoice: SefInvoiceDto }) {
  return (
    <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <div className="space-y-1">
        <dt className="text-muted-foreground text-sm">Broj računa</dt>
        <dd className="text-sm font-medium">{invoice.invoiceNumber}</dd>
      </div>
      <div className="space-y-1">
        <dt className="text-muted-foreground text-sm">Status</dt>
        <dd className="flex items-center gap-2 text-sm">
          <SefInvoiceStatusBadge status={invoice.status} />
          {invoice.environment === 'DEMO' ? <Badge variant="outline">Demo</Badge> : null}
        </dd>
      </div>
      <div className="space-y-1">
        <dt className="text-muted-foreground text-sm">Za uplatu</dt>
        <dd className="text-sm font-medium">{formatMoney(invoice.grossAmount)}</dd>
      </div>
      <div className="space-y-1">
        <dt className="text-muted-foreground text-sm">Poslato</dt>
        <dd className="text-sm">
          {invoice.sentAt ? formatDateTime(invoice.sentAt) : '—'}
          {invoice.sentByUsername ? ` · ${invoice.sentByUsername}` : ''}
        </dd>
      </div>
      <div className="space-y-1">
        <dt className="text-muted-foreground text-sm">Status proveren</dt>
        <dd className="text-sm">{formatDateTime(invoice.statusCheckedAt)}</dd>
      </div>
      {invoice.contractNumber || invoice.orderNumber ? (
        <div className="space-y-1">
          <dt className="text-muted-foreground text-sm">Ugovor / narudžbenica</dt>
          <dd className="text-sm">
            {[invoice.contractNumber, invoice.orderNumber].filter(Boolean).join(' / ')}
          </dd>
        </div>
      ) : null}
      {invoice.cancelComment || invoice.stornoComment ? (
        <div className="space-y-1">
          <dt className="text-muted-foreground text-sm">
            {invoice.stornoComment ? 'Razlog storna' : 'Razlog otkazivanja'}
          </dt>
          <dd className="text-sm">{invoice.stornoComment ?? invoice.cancelComment}</dd>
        </div>
      ) : null}
    </dl>
  );
}

/**
 * The trip's invoice on SEF: send it, follow its status, cancel or storno it. Shown only to firms
 * with SEF switched on; everyone else sees nothing new.
 */
export function SefInvoiceCard({ trip }: { trip: TripDto }) {
  const usage = useOrganizationUsage();
  const enabled = Boolean(usage.data?.features.sef) && trip.paymentMethod !== 'CASH';
  const state = useTripSefState(trip.id, enabled);
  const refresh = useRefreshSefInvoiceStatus();
  const vatNotice = useDownloadSefVatNotice();
  const pdf = useDownloadSefSalesInvoicePdf();
  const [isSending, setIsSending] = useState(false);
  const [action, setAction] = useState<SefInvoiceAction | null>(null);
  const refreshedFor = useRef<string | null>(null);
  const current = state.data?.current ?? null;

  useEffect(() => {
    if (
      current?.sefSalesInvoiceId &&
      REFRESH_ON_OPEN.includes(current.status) &&
      refreshedFor.current !== current.id
    ) {
      refreshedFor.current = current.id;
      refresh.mutate({ id: current.id, silent: true });
    }
  }, [current, refresh]);

  if (!enabled) {
    return null;
  }

  // A rejected or stornoed invoice stays the trip's last one until "Fakturiši ponovo" replaces it.
  const canSend =
    !trip.invoiceVoidStatus &&
    (!current || !isSefInvoiceActive(current.status) || current.status === 'PENDING');
  const isRetry = current !== null && RETRYABLE.includes(current.status);

  return (
    <Card className="shadow-none">
      <CardHeader className="gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <CardTitle>SEF (e-faktura)</CardTitle>
          <CardDescription>
            {state.data?.targetType === 'TRIP_SERIES_MONTH'
              ? 'Mesečni račun serije ide na SEF kao jedan račun za sve vožnje tog meseca.'
              : 'Račun ove vožnje šalje se kupcu preko Sistema e-faktura.'}
          </CardDescription>
        </div>
        {state.data?.invoiced ? (
          <div className="flex flex-wrap gap-2">
            {current?.sefSalesInvoiceId && isSefInvoiceActive(current.status) ? (
              <Button
                type="button"
                variant="outline"
                disabled={refresh.isPending}
                onClick={() => refresh.mutate({ id: current.id })}
              >
                <RefreshCw className="size-4" aria-hidden />
                {refresh.isPending ? 'Osvežavam…' : 'Osveži status'}
              </Button>
            ) : null}
            {current?.sefSalesInvoiceId ? (
              <Button
                type="button"
                variant="outline"
                disabled={pdf.isPending}
                onClick={() => pdf.mutate(current.id)}
              >
                <FileDown className="size-4" aria-hidden />
                {pdf.isPending ? 'Preuzimam…' : 'Preuzmi PDF'}
              </Button>
            ) : null}
            {current && SEF_INVOICE_CANCELLABLE_STATUSES.includes(current.status) ? (
              <Button type="button" variant="outline" onClick={() => setAction('cancel')}>
                <Ban className="size-4" aria-hidden />
                Otkaži
              </Button>
            ) : null}
            {current && SEF_INVOICE_STORNO_STATUSES.includes(current.status) ? (
              <Button type="button" variant="outline" onClick={() => setAction('storno')}>
                <Undo2 className="size-4" aria-hidden />
                Storniraj
              </Button>
            ) : null}
            {current && isSefInvoiceVoidStatus(current.status) ? (
              <Button
                type="button"
                variant="outline"
                disabled={vatNotice.isPending}
                onClick={() => vatNotice.mutate(current.id)}
              >
                <FileText className="size-4" aria-hidden />
                {vatNotice.isPending ? 'Pripremam…' : 'Izjava o nekorišćenju PDV-a'}
              </Button>
            ) : null}
            {canSend ? (
              <Button type="button" onClick={() => setIsSending(true)}>
                <Send className="size-4" aria-hidden />
                {isRetry ? 'Pošalji ponovo' : current ? 'Pošalji novi račun' : 'Pošalji na SEF'}
              </Button>
            ) : null}
          </div>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-4">
        {state.isError ? (
          <ErrorState
            error={state.error}
            title="SEF stanje nije učitano"
            retryLabel="Pokušaj ponovo"
            retryingLabel="Učitavanje…"
            onRetry={() => void state.refetch()}
            isRetrying={state.isFetching}
          />
        ) : !state.data ? (
          <div className="grid gap-4 sm:grid-cols-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : !state.data.invoiced ? (
          <p className="text-muted-foreground text-sm">
            Vožnja još nije fakturisana preko računa. Posle fakturisanja račun može da se pošalje na
            SEF.
          </p>
        ) : !current ? (
          <p className="text-muted-foreground text-sm">
            Račun još nije poslat na SEF. Ako kupac nije na SEF-u, aplikacija će to javiti i račun
            se izdaje kao do sada.
          </p>
        ) : (
          <>
            <InvoiceDetails invoice={current} />
            {current.lastError ? (
              <p className="border-destructive/40 bg-destructive/10 rounded-lg border px-3 py-2 text-sm">
                {current.lastError}
              </p>
            ) : null}
          </>
        )}

        {state.data && state.data.history.length > 0 ? (
          <div className="space-y-2">
            <p className="text-muted-foreground text-xs font-medium uppercase">Ranije poslato</p>
            <ul className="divide-y rounded-lg border text-sm">
              {state.data.history.map((invoice) => (
                <li
                  key={invoice.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                >
                  <span className="font-medium">{invoice.invoiceNumber}</span>
                  <span className="text-muted-foreground">
                    {formatDateTime(invoice.sentAt ?? invoice.createdAt)}
                  </span>
                  <span className="flex items-center gap-2">
                    <SefInvoiceStatusBadge status={invoice.status} />
                    {isSefInvoiceVoidStatus(invoice.status) ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={vatNotice.isPending}
                        onClick={() => vatNotice.mutate(invoice.id)}
                      >
                        <FileText className="size-4" aria-hidden />
                        Izjava PDV
                      </Button>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>

      <SefSendDialog tripId={trip.id} open={isSending} onOpenChange={setIsSending} />
      {current ? (
        <SefInvoiceActionDialog invoice={current} action={action} onClose={() => setAction(null)} />
      ) : null}
    </Card>
  );
}
