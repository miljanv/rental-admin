'use client';

import {
  groupTripsByDepartureDate,
  PAYMENT_METHOD_LABELS,
  SEF_INVOICE_STATUS_LABELS,
  TRIP_BILLING_STATUS_LABELS,
  tripBillingStatus,
  tripVehicleCountLabel,
  type TripBillingStatus,
  type TripDto,
} from '@rental-admin/shared';
import { MoreHorizontal, Pencil, Repeat, Route, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Fragment, useState } from 'react';

import { EmptyState } from '@/components/common/empty-state';
import { TableSkeleton } from '@/components/common/table-skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { TripInvoiceSheet } from '@/features/trips/components/trip-invoice-sheet';
import { TripSettlementSheet } from '@/features/trips/components/trip-settlement-sheet';
import { tripClientDisplayName, tripLabel, tripRouteLabel } from '@/features/trips/lib/trip';
import { formatDate, formatMoney, formatWeekdayDate, localTodayIso } from '@/lib/format';
import { cn } from '@/lib/utils';

const COLUMN_COUNT = 6;

const BILLING_STATUS_CLASS: Record<TripBillingStatus, string> = {
  UNINVOICED: 'bg-orange-500/10 text-orange-700 dark:text-orange-300',
  INVOICED: 'bg-red-500/10 text-red-700 dark:text-red-300',
  PAID: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  VOIDED: 'bg-muted text-muted-foreground line-through',
};

const BILLING_STATUS_DOT: Record<TripBillingStatus, string> = {
  UNINVOICED: 'bg-orange-500',
  INVOICED: 'bg-red-500',
  PAID: 'bg-emerald-500',
  VOIDED: 'bg-muted-foreground/50',
};

function TruncatedHint({
  items,
  className,
  mono,
}: {
  items: string[];
  className?: string;
  mono?: boolean;
}) {
  if (items.length === 0) {
    return <span className="text-muted-foreground">—</span>;
  }

  const first = items[0];
  const rest = items.slice(1);

  if (!first) {
    return <span className="text-muted-foreground">—</span>;
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className={cn(
            'flex max-w-full cursor-default items-center gap-1.5 bg-transparent p-0 text-left text-sm font-normal',
            className,
          )}
        >
          <span className={cn('min-w-0 truncate', mono && 'font-mono text-xs')}>{first}</span>
          {rest.length > 0 ? (
            <Badge variant="secondary" className="px-1.5 font-normal tabular-nums">
              +{rest.length}
            </Badge>
          ) : null}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-sm flex-col items-start gap-1 py-2 text-left">
        {items.map((item, index) => (
          <span key={`${item}-${index}`} className={cn('block', mono && 'font-mono')}>
            {item}
          </span>
        ))}
      </TooltipContent>
    </Tooltip>
  );
}

function tripVehicleItems(trip: TripDto): string[] {
  const plates = trip.vehicles.map((vehicle) => vehicle.licensePlate).filter(Boolean);
  const count = Math.max(trip.vehicleCount, plates.length, 1);

  if (plates.length === 0) {
    return [tripVehicleCountLabel(count)];
  }

  if (count > plates.length) {
    return [...plates, tripVehicleCountLabel(count)];
  }

  return plates;
}

interface TripsTableProps {
  trips: TripDto[];
  isLoading: boolean;
  hasFilters: boolean;
  groupByDay?: boolean;
  onRequestDelete: (trip: TripDto) => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
}

function TripRow({
  trip,
  onRequestDelete,
  onInvoice,
  onSettle,
}: {
  trip: TripDto;
  onRequestDelete: (trip: TripDto) => void;
  onInvoice: (trip: TripDto) => void;
  onSettle: (trip: TripDto) => void;
}) {
  const billingStatus = tripBillingStatus(trip);
  const billingLabel = trip.invoiceVoidStatus
    ? SEF_INVOICE_STATUS_LABELS[trip.invoiceVoidStatus]
    : trip.paymentMethod === 'CASH' && trip.cashRecordedAt
      ? billingStatus === 'PAID'
        ? 'Naplaćeno'
        : 'Za naplatu'
      : TRIP_BILLING_STATUS_LABELS[billingStatus];

  const router = useRouter();
  const dates =
    trip.returnDate && trip.returnDate !== trip.departureDate
      ? `${formatDate(trip.departureDate)} – ${formatDate(trip.returnDate)}`
      : formatDate(trip.departureDate);
  const foreign =
    trip.country && trip.country.trim().toLowerCase() !== 'srbija' ? trip.country : null;
  const drivers = trip.drivers.map((driver) => `${driver.firstName} ${driver.lastName}`.trim());

  return (
    <TableRow className="cursor-pointer" onClick={() => router.push(`/trips/${trip.id}`)}>
      <TableCell className="pl-6 align-top">
        <Link
          href={`/trips/${trip.id}`}
          className="hover:text-primary block truncate font-medium"
          onClick={(event) => event.stopPropagation()}
        >
          {trip.referenceNumber ?? 'Bez RN broja'}
        </Link>
        <span className="text-muted-foreground block text-xs whitespace-nowrap">
          {dates}
          {trip.departureTime ? ` · ${trip.departureTime}` : ''}
        </span>
        {trip.seriesId ? (
          <span className="text-primary inline-flex items-center gap-1 text-xs">
            <Repeat className="size-3" aria-hidden />
            serija
          </span>
        ) : null}
        <DriverReportHint trip={trip} />
      </TableCell>
      <TableCell className="max-w-0 align-top">
        <span className="block truncate font-medium">
          {tripRouteLabel(trip)}
          {foreign ? <span className="text-muted-foreground font-normal"> · {foreign}</span> : null}
        </span>
        <span className="text-muted-foreground block truncate text-xs">
          {[tripClientDisplayName(trip), trip.notes].filter(Boolean).join(' · ') || '—'}
        </span>
      </TableCell>
      <TableCell className="max-w-0 align-top">
        <TruncatedHint items={tripVehicleItems(trip)} mono />
        <span className="text-muted-foreground block truncate text-xs">
          {drivers.length > 0 ? drivers.join(', ') : 'Bez vozača'}
        </span>
      </TableCell>
      <TableCell
        className="text-right align-top whitespace-nowrap"
        onClick={(event) => event.stopPropagation()}
      >
        {trip.price != null ? (
          <button
            type="button"
            className="font-semibold tabular-nums hover:underline disabled:no-underline"
            onClick={() => onInvoice(trip)}
            disabled={billingStatus === 'VOIDED'}
            title={
              billingStatus === 'VOIDED'
                ? 'Faktura je odbijena ili stornirana. Otvorite vožnju za detalje.'
                : 'Fakturisanje'
            }
          >
            {formatMoney(trip.price)}
          </button>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 border-orange-500/50 bg-orange-500/10 text-orange-700 hover:bg-orange-500/20 dark:text-orange-300"
            onClick={() => onInvoice(trip)}
          >
            Fakturiši
          </Button>
        )}
        {trip.paymentMethod ? (
          <span className="text-muted-foreground block text-xs">
            {PAYMENT_METHOD_LABELS[trip.paymentMethod]}
          </span>
        ) : null}
      </TableCell>
      <TableCell className="align-top" onClick={(event) => event.stopPropagation()}>
        <button
          type="button"
          aria-label={`Obračun, ${billingLabel}`}
          onClick={() => onSettle(trip)}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap hover:underline',
            BILLING_STATUS_CLASS[billingStatus],
          )}
        >
          <span
            className={cn('size-2 rounded-full', BILLING_STATUS_DOT[billingStatus])}
            aria-hidden
          />
          {billingLabel}
        </button>
      </TableCell>
      <TableCell className="pr-6 text-right align-top" onClick={(event) => event.stopPropagation()}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Akcije za vožnju ${tripLabel(trip)}`}
            >
              <MoreHorizontal className="size-4" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem asChild className="gap-2">
              <Link href={`/trips/${trip.id}`}>
                <Route className="size-4" aria-hidden />
                Detalji
              </Link>
            </DropdownMenuItem>
            {trip.seriesId ? (
              <DropdownMenuItem asChild className="gap-2">
                <Link href={`/trips/series/${trip.seriesId}`}>
                  <Repeat className="size-4" aria-hidden />
                  Izmeni celu seriju
                </Link>
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem asChild className="gap-2">
              <Link href={`/trips/${trip.id}/edit`}>
                <Pencil className="size-4" aria-hidden />
                {trip.seriesId ? 'Izmeni ovaj dan' : 'Izmeni'}
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onClick={() => onRequestDelete(trip)}
              className="gap-2"
            >
              <Trash2 className="size-4" aria-hidden />
              Obriši
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </TableCell>
    </TableRow>
  );
}

/** Whether drivers sent something from the portal and whether the office still has to act. */
function DriverReportHint({ trip }: { trip: TripDto }) {
  const { count, pendingExpenses, returned } = trip.driverReports;

  if (pendingExpenses > 0) {
    return (
      <span className="block text-xs font-medium text-amber-700 dark:text-amber-400">
        Troškovi vozača čekaju ({pendingExpenses})
      </span>
    );
  }

  if (returned > 0) {
    return <span className="text-destructive block text-xs">Vraćeno vozaču</span>;
  }

  return count > 0 ? (
    <span className="block text-xs text-emerald-700 dark:text-emerald-400">Vozač poslao</span>
  ) : null;
}

export function TripsTable({
  trips,
  isLoading,
  hasFilters,
  groupByDay = false,
  onRequestDelete,
  emptyTitle,
  emptyDescription,
  emptyAction,
}: TripsTableProps) {
  const todayIso = localTodayIso();
  const [invoiceTarget, setInvoiceTarget] = useState<TripDto | null>(null);
  const [settlementTarget, setSettlementTarget] = useState<TripDto | null>(null);

  if (!isLoading && trips.length === 0) {
    return (
      <EmptyState
        icon={Route}
        title={emptyTitle ?? (hasFilters ? 'Nema rezultata' : 'Još nema vožnji')}
        description={
          emptyDescription ??
          (hasFilters
            ? 'Nijedna vožnja ne odgovara filterima. Pokušajte sa drugim kriterijumima.'
            : 'Kreirajte prvu vožnju.')
        }
        action={emptyAction}
      />
    );
  }

  const dayGroups = groupByDay ? groupTripsByDepartureDate(trips) : null;

  return (
    <TooltipProvider delayDuration={250}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-[150px] pl-6">RN / datum</TableHead>
            <TableHead>Relacija / naručilac</TableHead>
            <TableHead className="w-[200px]">Vozila / vozači</TableHead>
            <TableHead className="w-[140px] text-right">Cena</TableHead>
            <TableHead className="w-[150px]">Naplata</TableHead>
            <TableHead className="w-[56px] pr-6" aria-label="Akcije" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {isLoading ? (
            <TableSkeleton rows={5} columns={COLUMN_COUNT} />
          ) : dayGroups ? (
            dayGroups.map((group) => (
              <Fragment key={group.date}>
                <TableRow className="hover:bg-transparent">
                  <TableCell
                    colSpan={COLUMN_COUNT}
                    className={cn(
                      'px-6 py-2 text-sm font-semibold whitespace-normal text-white',
                      group.date === todayIso ? 'bg-emerald-700' : 'bg-emerald-600',
                    )}
                  >
                    {group.date === todayIso ? 'Danas · ' : null}
                    {formatWeekdayDate(group.date)}
                    <span className="ml-2 font-normal opacity-90">
                      {group.trips.length} {group.trips.length === 1 ? 'vožnja' : 'vožnji'}
                    </span>
                  </TableCell>
                </TableRow>
                {group.trips.map((trip) => (
                  <TripRow
                    key={trip.id}
                    trip={trip}
                    onRequestDelete={onRequestDelete}
                    onInvoice={setInvoiceTarget}
                    onSettle={setSettlementTarget}
                  />
                ))}
              </Fragment>
            ))
          ) : (
            trips.map((trip) => (
              <TripRow
                key={trip.id}
                trip={trip}
                onRequestDelete={onRequestDelete}
                onInvoice={setInvoiceTarget}
                onSettle={setSettlementTarget}
              />
            ))
          )}
        </TableBody>
      </Table>
      <TripInvoiceSheet
        trip={invoiceTarget}
        onOpenChange={(open) => {
          if (!open) {
            setInvoiceTarget(null);
          }
        }}
      />
      <TripSettlementSheet
        trip={settlementTarget}
        onOpenChange={(open) => {
          if (!open) {
            setSettlementTarget(null);
          }
        }}
      />
    </TooltipProvider>
  );
}
