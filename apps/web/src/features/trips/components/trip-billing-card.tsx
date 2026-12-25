'use client';

import {
  PAYMENT_METHOD_LABELS,
  SEF_INVOICE_STATUS_LABELS,
  type TripDto,
} from '@rental-admin/shared';
import { ReceiptText, RotateCcw } from 'lucide-react';
import { useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { SefInvoiceCard } from '@/features/sef/components/sef-invoice-card';
import { SefLockNotice } from '@/features/sef/components/sef-lock-notice';
import { useTripSefLock } from '@/features/sef/hooks/use-trip-sef';
import { ReissueInvoiceDialog } from '@/features/trips/components/reissue-invoice-dialog';
import { TripInvoiceSheet } from '@/features/trips/components/trip-invoice-sheet';
import { formatDate, formatMoney } from '@/lib/format';

function BillingItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="text-sm font-medium wrap-break-word">{value}</dd>
    </div>
  );
}

/**
 * The trip's invoice (or cash record) and its SEF card. Shown on the trip's details and on its
 * edit screen, so invoicing does not wait for the trip to be saved first.
 */
interface TripBillingCardProps {
  trip: TripDto;
  /** The monthly series invoice this day belongs to, when shown from the invoices list. */
  series?: { tripCount: number; totalAmount: number };
}

export function TripBillingCard({ trip, series }: TripBillingCardProps) {
  const sefLock = useTripSefLock(trip);
  const [invoiceTarget, setInvoiceTarget] = useState<TripDto | null>(null);
  const [isConfirmingReissue, setIsConfirmingReissue] = useState(false);
  const canReissue = trip.invoiceVoidStatus === 'STORNO';
  const billingDate = trip.paymentMethod === 'CASH' ? trip.cashRecordedAt : trip.invoicedAt;

  return (
    <>
      <Card className="shadow-none">
        <CardHeader className="gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <CardTitle>
              {trip.paymentMethod === 'CASH' ? 'Keš evidencija' : 'Fakturisanje'}
            </CardTitle>
            <CardDescription>
              {trip.paymentMethod === 'CASH'
                ? 'Interna evidencija koja ne ulazi u zvanične finansije.'
                : 'Cena i način plaćanja unose se kroz jedinstven tok fakturisanja.'}
            </CardDescription>
          </div>
          {trip.invoiceVoidStatus ? (
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="destructive">
                {SEF_INVOICE_STATUS_LABELS[trip.invoiceVoidStatus]}
              </Badge>
              {canReissue ? (
                <Button type="button" onClick={() => setIsConfirmingReissue(true)}>
                  <RotateCcw className="size-4" aria-hidden />
                  Fakturiši ponovo
                </Button>
              ) : null}
            </div>
          ) : (
            <Button
              type="button"
              onClick={() => setInvoiceTarget(trip)}
              disabled={sefLock !== null}
            >
              <ReceiptText className="size-4" aria-hidden />
              {billingDate
                ? trip.paymentMethod === 'CASH'
                  ? 'Izmeni keš vožnju'
                  : 'Izmeni fakturu'
                : 'Fakturiši'}
            </Button>
          )}
        </CardHeader>
        {billingDate ? (
          <CardContent className="space-y-4">
            {sefLock ? <SefLockNotice invoice={sefLock} /> : null}
            {trip.invoiceVoidStatus ? (
              <p className="border-destructive/40 bg-destructive/10 rounded-lg border px-3 py-2 text-sm">
                {trip.invoiceVoidStatus === 'REJECTED'
                  ? 'Kupac je odbio fakturu na SEF-u.'
                  : 'Faktura je stornirana.'}{' '}
                Ne ulazi u dug kupca, prihod ni PDV.{' '}
                {canReissue
                  ? 'Za novu fakturu kliknite „Fakturiši ponovo“.'
                  : 'Za novu fakturu napravite novu vožnju.'}
              </p>
            ) : null}
            {series ? (
              <p className="bg-muted/50 rounded-lg border px-3 py-2 text-sm">
                {`Mesečna faktura serije za ${series.tripCount} dana. Datumi i iznos ispod su sa prvog dana (${formatDate(trip.departureDate)}).`}
              </p>
            ) : null}
            <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <BillingItem
                label={trip.paymentMethod === 'CASH' ? 'Datum evidencije' : 'Datum fakture'}
                value={formatDate(billingDate)}
              />
              {trip.paymentMethod === 'ACCOUNT' ? (
                <BillingItem
                  label="Datum prometa"
                  value={trip.invoiceSupplyDate ? formatDate(trip.invoiceSupplyDate) : '—'}
                />
              ) : null}
              {series ? (
                <BillingItem
                  label="Ukupno za seriju"
                  value={`${formatMoney(series.totalAmount)} · ${series.tripCount} dana`}
                />
              ) : null}
              <BillingItem
                label={trip.invoiceGroupId ? 'Iznos ovog dana' : 'Ukupno'}
                value={formatMoney(
                  trip.paymentMethod === 'CASH'
                    ? (trip.cashAmount ?? trip.price)
                    : (trip.invoiceGrossAmount ?? trip.price),
                )}
              />
              <BillingItem
                label="Način plaćanja"
                value={trip.paymentMethod ? PAYMENT_METHOD_LABELS[trip.paymentMethod] : '—'}
              />
            </dl>
          </CardContent>
        ) : null}
      </Card>

      <SefInvoiceCard trip={trip} />

      <ReissueInvoiceDialog
        trip={trip}
        open={isConfirmingReissue}
        onOpenChange={setIsConfirmingReissue}
        onConfirm={() => setInvoiceTarget(trip)}
      />
      <TripInvoiceSheet
        trip={invoiceTarget}
        reissue={invoiceTarget?.invoiceVoidStatus === 'STORNO'}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            setInvoiceTarget(null);
          }
        }}
      />
    </>
  );
}
