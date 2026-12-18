'use client';

import type { IssuedInvoiceDto, TripDto } from '@rental-admin/shared';
import { ExternalLink, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import { ErrorState } from '@/components/common/error-state';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { InvoicePaymentStatus } from '@/features/invoices/components/invoice-status';
import { TripBillingCard } from '@/features/trips/components/trip-billing-card';
import { TripSettlementSheet } from '@/features/trips/components/trip-settlement-sheet';
import { useTrip } from '@/features/trips/hooks/use-trip';
import { formatDate, formatEuro, formatMoney } from '@/lib/format';

interface IssuedInvoiceSheetProps {
  invoice: IssuedInvoiceDto | null;
  onOpenChange: (open: boolean) => void;
}

function SummaryItem({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="text-sm font-medium tabular-nums">{children}</dd>
    </div>
  );
}

/**
 * One issued invoice: what the customer owes, and the trip's invoice card with PDF, SEF and the
 * VAT notice. The invoice is still made and changed on its trip; this only brings it closer.
 */
export function IssuedInvoiceSheet({ invoice, onOpenChange }: IssuedInvoiceSheetProps) {
  // Keeps the last invoice while the sheet animates closed (invoice becomes null).
  const [shown, setShown] = useState<IssuedInvoiceDto | null>(invoice);
  const [settlementTrip, setSettlementTrip] = useState<TripDto | null>(null);

  if (invoice && invoice !== shown) {
    setShown(invoice);
  }

  const trip = useTrip(shown?.tripId ?? '');

  return (
    <>
      <Sheet open={Boolean(invoice)} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          className="w-full gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-2xl"
        >
          <SheetHeader className="border-b px-6 py-4">
            <SheetTitle>
              {shown?.number ? `Faktura ${shown.number}` : 'Faktura bez broja'}
            </SheetTitle>
            <SheetDescription>
              {shown
                ? [
                    shown.customer,
                    shown.tripCount > 1 ? `serija, ${shown.tripCount} dana` : shown.description,
                  ].join(' · ')
                : ''}
            </SheetDescription>
          </SheetHeader>

          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-5">
            {shown ? (
              <dl className="bg-muted/40 grid grid-cols-2 gap-4 rounded-lg border p-4 sm:grid-cols-4">
                <SummaryItem label="Iznos">
                  {shown.currencyTotalAmount !== null
                    ? formatEuro(shown.currencyTotalAmount)
                    : formatMoney(shown.totalAmount)}
                </SummaryItem>
                <SummaryItem label="Uplaćeno">{formatMoney(shown.paidAmount)}</SummaryItem>
                <SummaryItem label="Ostalo">
                  <span className={shown.remainingAmount > 0.005 ? 'text-red-600' : undefined}>
                    {shown.status === 'VOIDED' ? '—' : formatMoney(shown.remainingAmount)}
                  </span>
                </SummaryItem>
                <SummaryItem label={`Rok · izdata ${formatDate(shown.issuedAt)}`}>
                  {formatDate(shown.dueDate)}
                </SummaryItem>
                <div className="col-span-2 sm:col-span-4">
                  <InvoicePaymentStatus invoice={shown} />
                </div>
              </dl>
            ) : null}

            {trip.isError ? (
              <ErrorState
                error={trip.error}
                title="Vožnja sa fakturom nije učitana"
                retryLabel="Pokušaj ponovo"
                retryingLabel="Učitavanje…"
                onRetry={() => void trip.refetch()}
                isRetrying={trip.isFetching}
              />
            ) : trip.data ? (
              <TripBillingCard
                trip={trip.data}
                series={
                  shown && shown.tripCount > 1
                    ? { tripCount: shown.tripCount, totalAmount: shown.totalAmount }
                    : undefined
                }
              />
            ) : (
              <div className="space-y-3">
                <Skeleton className="h-6 w-40" />
                <Skeleton className="h-28 w-full" />
                <Skeleton className="h-40 w-full" />
              </div>
            )}
          </div>

          <SheetFooter className="flex-row items-center justify-between border-t px-6 py-3">
            <Button type="button" variant="outline" asChild>
              <Link href={shown ? `/trips/${shown.tripId}` : '/trips'}>
                <ExternalLink className="size-4" aria-hidden />
                Otvori vožnju
              </Link>
            </Button>
            {shown && shown.status !== 'VOIDED' ? (
              <Button
                type="button"
                disabled={!trip.data}
                onClick={() => setSettlementTrip(trip.data ?? null)}
              >
                <Wallet className="size-4" aria-hidden />
                Naplata
              </Button>
            ) : null}
          </SheetFooter>
        </SheetContent>
      </Sheet>
      <TripSettlementSheet
        trip={settlementTrip}
        onOpenChange={(open) => {
          if (!open) {
            setSettlementTrip(null);
          }
        }}
      />
    </>
  );
}
