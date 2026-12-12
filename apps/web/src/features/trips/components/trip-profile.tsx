'use client';

import {
  contractRouteLabel,
  PAYMENT_METHOD_LABELS,
  tripClientDisplayName,
  tripPickupAddress,
  tripRouteLabel,
  tripVehicleDisplay,
  type TripDto,
} from '@rental-admin/shared';
import { FileText, Pencil, ReceiptText, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import { ErrorState } from '@/components/common/error-state';
import { PageHeader } from '@/components/common/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useGenerateContractDocument } from '@/features/contract-documents/hooks/use-generate-contract-document';
import { transportPermitLabel } from '@/features/transport-permits/lib/transport-permit';
import { DeleteTripDialog } from '@/features/trips/components/delete-trip-dialog';
import { TripInvoiceSheet } from '@/features/trips/components/trip-invoice-sheet';
import { TripDriverReportsCard } from '@/features/driver-reports/components/trip-driver-reports-card';
import { SefInvoiceCard } from '@/features/sef/components/sef-invoice-card';
import { SefLockNotice } from '@/features/sef/components/sef-lock-notice';
import { useTripSefLock } from '@/features/sef/hooks/use-trip-sef';
import { TripSettlementSection } from '@/features/trips/components/trip-settlement-section';
import { TripStatusBadge } from '@/features/trips/components/trip-status-badge';
import { useTrip } from '@/features/trips/hooks/use-trip';
import { formatDate, formatDateTime, formatKilometers, formatMoney } from '@/lib/format';

interface TripProfileProps {
  tripId: string;
}

interface DetailItemProps {
  label: string;
  value: string;
}

function DetailItem({ label, value }: DetailItemProps) {
  return (
    <div className="space-y-1">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="text-sm font-medium wrap-break-word">{value}</dd>
    </div>
  );
}

function TripOverview({ trip, onInvoice }: { trip: TripDto; onInvoice: () => void }) {
  const sefLock = useTripSefLock(trip);
  const generateContractDocument = useGenerateContractDocument(trip.contract?.id ?? '');
  const billingDate = trip.paymentMethod === 'CASH' ? trip.cashRecordedAt : trip.invoicedAt;

  return (
    <div className="space-y-6">
      <Card className="shadow-none">
        <CardHeader>
          <CardTitle>Osnovni podaci</CardTitle>
          <CardDescription>Polazište, odredište, period i država.</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <DetailItem label="RN broj" value={trip.referenceNumber ?? 'Nije dodeljen'} />
            <DetailItem label="Polazište" value={trip.origin} />
            <DetailItem label="Odredište" value={trip.destination} />
            <DetailItem label="Država" value={trip.country ?? '—'} />
            <DetailItem label="Datum polaska" value={formatDate(trip.departureDate)} />
            <DetailItem label="Zaključni dan / povratak" value={formatDate(trip.returnDate)} />
            <DetailItem label="Vreme postavke" value={trip.departureTime ?? '—'} />
            <DetailItem
              label="Mesto postavke"
              value={
                [tripPickupAddress(trip), trip.pickupLocation].filter(Boolean).join(' · ') || '—'
              }
            />
            <DetailItem
              label="Organizator"
              value={[trip.organizerName, trip.organizerPhone].filter(Boolean).join(' · ') || '—'}
            />
            <DetailItem
              label="Broj putnika"
              value={trip.passengerCount != null ? String(trip.passengerCount) : '—'}
            />
            <DetailItem
              label="Kilometraža"
              value={trip.distanceKm != null ? formatKilometers(trip.distanceKm) : '—'}
            />
          </dl>
        </CardContent>
      </Card>

      <Card className="shadow-none">
        <CardHeader>
          <CardTitle>Naručilac</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <DetailItem label="Naručilac" value={tripClientDisplayName(trip) || '—'} />
            <DetailItem
              label="Povezan ugovor"
              value={trip.contract ? contractRouteLabel(trip.contract) : 'Nije povezano'}
            />
          </dl>
          {trip.contract ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" asChild>
                <Link href={`/contracts/${trip.contract.id}`}>Pogledaj ugovor</Link>
              </Button>
              <Button
                size="sm"
                onClick={() => generateContractDocument.mutate()}
                disabled={generateContractDocument.isPending}
              >
                <FileText className="size-4" aria-hidden />
                {generateContractDocument.isPending ? 'Generisanje…' : 'Generiši Ugovor o prevozu'}
              </Button>
            </div>
          ) : (
            <div className="mt-3">
              <p className="text-muted-foreground text-sm">
                Vožnja nije povezana ni sa jednim ugovorom.
              </p>
              <Button variant="link" size="sm" className="mt-1 h-auto px-0" asChild>
                <Link href={`/trips/${trip.id}/edit`}>Poveži ugovor</Link>
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="shadow-none">
        <CardHeader>
          <CardTitle>Vozila i vozači</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <p className="text-muted-foreground text-xs">Vozila</p>
            {trip.vehicles.length === 0 ? (
              <p className="text-sm">{tripVehicleDisplay(trip)}</p>
            ) : (
              <div className="space-y-1.5">
                <p className="text-sm">{tripVehicleDisplay(trip)}</p>
                <div className="flex flex-wrap gap-1.5">
                  {trip.vehicles.map((vehicle) => (
                    <Badge key={vehicle.id} variant="outline">
                      {vehicle.make} {vehicle.model} ({vehicle.licensePlate})
                    </Badge>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div className="space-y-1.5">
            <p className="text-muted-foreground text-xs">Vozači</p>
            {trip.drivers.length === 0 ? (
              <p className="text-muted-foreground text-sm">Nema dodeljenih vozača.</p>
            ) : (
              <ul className="space-y-1.5">
                {trip.drivers.map((driver) => (
                  <li key={driver.id} className="flex flex-wrap items-center gap-2 text-sm">
                    <Badge variant="outline">
                      {driver.firstName} {driver.lastName}
                    </Badge>
                    <span
                      className={
                        driver.confirmedAt
                          ? 'text-muted-foreground'
                          : 'text-amber-600 dark:text-amber-400'
                      }
                    >
                      {driver.confirmedAt
                        ? `Potvrdio zaduženje ${formatDateTime(driver.confirmedAt)}`
                        : 'Nije potvrdio zaduženje'}
                    </span>
                    {driver.advanceAmount && driver.advanceAmount > 0 ? (
                      <span className="text-muted-foreground">
                        · Akontacija {formatMoney(driver.advanceAmount)}:{' '}
                        {driver.advanceAcceptedAt
                          ? `prihvaćena ${formatDateTime(driver.advanceAcceptedAt)}`
                          : 'nije prihvaćena'}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {trip.permits.length > 0 ? (
            <div className="space-y-1.5">
              <p className="text-muted-foreground text-xs">Dozvole ministarstva</p>
              <div className="flex flex-wrap gap-1.5">
                {trip.permits.map((permit) => (
                  <Badge key={permit.id} variant="outline" asChild>
                    <Link href="/permits">{transportPermitLabel(permit)}</Link>
                  </Badge>
                ))}
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <TripDriverReportsCard trip={trip} />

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
          <Button type="button" onClick={onInvoice} disabled={sefLock !== null}>
            <ReceiptText className="size-4" aria-hidden />
            {billingDate
              ? trip.paymentMethod === 'CASH'
                ? 'Izmeni keš vožnju'
                : 'Izmeni fakturu'
              : 'Fakturiši'}
          </Button>
        </CardHeader>
        {billingDate ? (
          <CardContent className="space-y-4">
            {sefLock ? <SefLockNotice invoice={sefLock} /> : null}
            <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <DetailItem
                label={trip.paymentMethod === 'CASH' ? 'Datum evidencije' : 'Datum fakture'}
                value={formatDate(billingDate)}
              />
              {trip.paymentMethod === 'ACCOUNT' ? (
                <DetailItem
                  label="Datum prometa"
                  value={trip.invoiceSupplyDate ? formatDate(trip.invoiceSupplyDate) : '—'}
                />
              ) : null}
              <DetailItem
                label="Ukupno"
                value={formatMoney(
                  trip.paymentMethod === 'CASH'
                    ? (trip.cashAmount ?? trip.price)
                    : (trip.invoiceGrossAmount ?? trip.price),
                )}
              />
              <DetailItem
                label="Način plaćanja"
                value={trip.paymentMethod ? PAYMENT_METHOD_LABELS[trip.paymentMethod] : '—'}
              />
            </dl>
          </CardContent>
        ) : null}
      </Card>

      <SefInvoiceCard trip={trip} />

      {trip.itinerary ? (
        <Card className="shadow-none">
          <CardHeader>
            <CardTitle>Program putovanja</CardTitle>
            <CardDescription>Vozač ga vidi na svom linku i potvrđuje uz zaduženje.</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-sm wrap-break-word whitespace-pre-wrap">{trip.itinerary}</p>
          </CardContent>
        </Card>
      ) : null}

      {trip.notes ? (
        <Card className="shadow-none">
          <CardHeader>
            <CardTitle>Napomena</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm wrap-break-word whitespace-pre-wrap">{trip.notes}</p>
          </CardContent>
        </Card>
      ) : null}

      {trip.seriesId ? (
        <Card className="shadow-none">
          <CardHeader>
            <CardTitle>Deo je ponavljajuće serije</CardTitle>
            <CardDescription>
              Relacija, vozila, vozači i cena menjaju se odjednom za sve dane.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" size="sm" asChild>
              <Link href={`/trips/series/${trip.seriesId}`}>Izmeni celu seriju</Link>
            </Button>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

/** A trip whose invoice stands on SEF cannot be deleted; the API refuses it too. */
function DeleteTripButton({ trip, onDelete }: { trip: TripDto; onDelete: () => void }) {
  const sefLock = useTripSefLock(trip);

  return (
    <Button
      variant="destructive"
      onClick={onDelete}
      disabled={sefLock !== null}
      title={
        sefLock
          ? `Račun ${sefLock.invoiceNumber} je poslat na SEF. Pre brisanja ga otkažite ili stornirajte.`
          : undefined
      }
    >
      <Trash2 className="size-4" aria-hidden />
      Obriši
    </Button>
  );
}

export function TripProfile({ tripId }: TripProfileProps) {
  const query = useTrip(tripId);
  const [tripToDelete, setTripToDelete] = useState<TripDto | null>(null);
  const [invoiceTarget, setInvoiceTarget] = useState<TripDto | null>(null);

  if (query.isPending) {
    return (
      <div className="space-y-6">
        <div className="space-y-2">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-4 w-40" />
        </div>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (query.isError || !query.data) {
    return (
      <ErrorState
        error={query.error ?? new Error('Vožnja nije pronađena.')}
        title="Vožnja nije učitana"
        retryLabel="Pokušaj ponovo"
        retryingLabel="Učitavanje…"
        onRetry={() => void query.refetch()}
        isRetrying={query.isFetching}
      />
    );
  }

  const trip = query.data;

  return (
    <>
      <PageHeader
        title={trip.referenceNumber ?? 'Bez RN broja'}
        description={tripRouteLabel(trip)}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <TripStatusBadge status={trip.status} />
            <Button variant="outline" asChild>
              <Link href={`/trips/${trip.id}/edit`}>
                <Pencil className="size-4" aria-hidden />
                Izmeni
              </Link>
            </Button>
            <DeleteTripButton trip={trip} onDelete={() => setTripToDelete(trip)} />
          </div>
        }
      />

      <div className="space-y-6">
        <TripOverview trip={trip} onInvoice={() => setInvoiceTarget(trip)} />
        <TripSettlementSection tripId={trip.id} />
      </div>

      <TripInvoiceSheet
        trip={invoiceTarget}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            setInvoiceTarget(null);
          }
        }}
      />

      <DeleteTripDialog
        trip={tripToDelete}
        redirectToList
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            setTripToDelete(null);
          }
        }}
      />
    </>
  );
}
