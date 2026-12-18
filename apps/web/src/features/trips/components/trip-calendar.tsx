'use client';

import {
  TRIP_STATUS_LABELS,
  TRIP_STATUSES,
  tripClientDisplayName,
  type TripDto,
  type TripStatus,
} from '@rental-admin/shared';
import { ArrowRight, Building2, ChevronLeft, ChevronRight, Clock, Users } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';

import { ErrorState } from '@/components/common/error-state';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { TRIP_STATUS_CLASS } from '@/features/trips/components/trip-status-badge';
import { useCalendarTrips } from '@/features/trips/hooks/use-calendar-trips';
import { tripLabel, tripRouteLabel } from '@/features/trips/lib/trip';
import { formatMonthYear, formatWeekdayDate } from '@/lib/format';
import { cn } from '@/lib/utils';

const NONE = 'none';
const WEEKDAY_HEADER = ['Pon', 'Uto', 'Sre', 'Čet', 'Pet', 'Sub', 'Ned'];
const CELL_COUNT = 42;
const VISIBLE_TRIPS_PER_DAY = 3;

type CalendarView = 'board' | 'list' | 'month';

/** Serbian count forms: 1 vožnja, 2–4 vožnje, 5+ vožnji (21 vožnja, 12 vožnji). */
const pluralSr = (count: number, one: string, few: string, many: string): string => {
  const lastTwo = count % 100;
  const last = count % 10;

  if (last === 1 && lastTwo !== 11) return one;
  if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return few;
  return many;
};

const tripCount = (count: number): string =>
  `${count} ${pluralSr(count, 'vožnja', 'vožnje', 'vožnji')}`;

const toIsoDate = (date: Date): string => date.toISOString().slice(0, 10);

/** Six full weeks (Monday-first) covering the given UTC month, including lead/trail days. */
function buildMonthGrid(year: number, month: number): Date[] {
  const firstOfMonth = new Date(Date.UTC(year, month, 1));
  const leadDays = (firstOfMonth.getUTCDay() + 6) % 7;
  const start = new Date(Date.UTC(year, month, 1 - leadDays));

  return Array.from({ length: CELL_COUNT }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(start.getUTCDate() + index);
    return date;
  });
}

export function TripCalendar() {
  const today = useMemo(() => new Date(), []);
  const [year, setYear] = useState(today.getUTCFullYear());
  const [month, setMonth] = useState(today.getUTCMonth());
  const [status, setStatus] = useState<TripStatus | ''>('');
  const [view, setView] = useState<CalendarView>('board');
  const [dayInDialog, setDayInDialog] = useState<string | null>(null);

  const days = useMemo(() => buildMonthGrid(year, month), [year, month]);
  const from = toIsoDate(days[0] ?? new Date());
  const to = toIsoDate(days[CELL_COUNT - 1] ?? new Date());
  const todayIso = toIsoDate(today);

  const query = useCalendarTrips({ from, to, status: status || undefined });

  const tripsByDate = useMemo(() => {
    const map = new Map<string, TripDto[]>();

    for (const trip of query.data ?? []) {
      const bucket = map.get(trip.departureDate) ?? [];
      bucket.push(trip);
      map.set(trip.departureDate, bucket);
    }

    // Earliest pickup first; trips without a time go last.
    for (const bucket of map.values()) {
      bucket.sort((left, right) =>
        (left.departureTime ?? '99:99').localeCompare(right.departureTime ?? '99:99'),
      );
    }

    return map;
  }, [query.data]);

  const goToPreviousMonth = () => {
    if (month === 0) {
      setYear((value) => value - 1);
      setMonth(11);
    } else {
      setMonth((value) => value - 1);
    }
  };

  const goToNextMonth = () => {
    if (month === 11) {
      setYear((value) => value + 1);
      setMonth(0);
    } else {
      setMonth((value) => value + 1);
    }
  };

  const goToToday = () => {
    setYear(today.getUTCFullYear());
    setMonth(today.getUTCMonth());
  };

  if (query.isError) {
    return (
      <ErrorState
        error={query.error}
        title="Kalendar nije učitan"
        retryLabel="Pokušaj ponovo"
        retryingLabel="Učitavanje…"
        onRetry={() => void query.refetch()}
        isRetrying={query.isFetching}
      />
    );
  }

  const monthDays = days.filter((date) => date.getUTCMonth() === month);
  const busyDays = monthDays.filter((date) => tripsByDate.has(toIsoDate(date)));
  const monthTripCount = busyDays.reduce(
    (sum, date) => sum + (tripsByDate.get(toIsoDate(date))?.length ?? 0),
    0,
  );

  const dialogTrips = dayInDialog ? (tripsByDate.get(dayInDialog) ?? []) : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            onClick={goToPreviousMonth}
            aria-label="Prethodni mesec"
          >
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <p className="w-40 text-center text-sm font-medium capitalize">
            {formatMonthYear(year, month + 1)}
          </p>
          <Button variant="outline" size="icon" onClick={goToNextMonth} aria-label="Sledeći mesec">
            <ChevronRight className="size-4" aria-hidden />
          </Button>
          <Button variant="outline" size="sm" onClick={goToToday}>
            Danas
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="bg-muted inline-flex rounded-lg p-0.5"
            role="group"
            aria-label="Prikaz kalendara"
          >
            {(
              [
                ['board', 'Po danima'],
                ['list', 'Lista'],
                ['month', 'Mesec'],
              ] as const
            ).map(([value, label]) => (
              <Button
                key={value}
                type="button"
                size="sm"
                variant={view === value ? 'default' : 'ghost'}
                aria-pressed={view === value}
                onClick={() => setView(value)}
              >
                {label}
              </Button>
            ))}
          </div>
          <Select
            value={status || NONE}
            onValueChange={(value) => setStatus(value === NONE ? '' : (value as TripStatus))}
          >
            <SelectTrigger className="w-48">
              <SelectValue placeholder="Svi statusi" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Svi statusi</SelectItem>
              {TRIP_STATUSES.map((value) => (
                <SelectItem key={value} value={value}>
                  {TRIP_STATUS_LABELS[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <p className="text-muted-foreground text-xs" aria-live="polite">
        {query.isPending
          ? 'Učitavanje vožnji…'
          : `${tripCount(monthTripCount)} u ${busyDays.length} ${pluralSr(busyDays.length, 'dan', 'dana', 'dana')} ovog meseca.`}
      </p>

      {view === 'board' ? (
        <DayBoard
          days={monthDays}
          tripsByDate={tripsByDate}
          todayIso={todayIso}
          isLoading={query.isPending}
        />
      ) : view === 'list' ? (
        <DayList
          days={busyDays}
          tripsByDate={tripsByDate}
          todayIso={todayIso}
          isLoading={query.isPending}
        />
      ) : (
        <div className="overflow-hidden rounded-lg border">
          <div className="bg-muted grid grid-cols-7 border-b">
            {WEEKDAY_HEADER.map((label) => (
              <div
                key={label}
                className="text-muted-foreground p-2 text-center text-xs font-medium"
              >
                {label}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7">
            {days.map((date) => {
              const iso = toIsoDate(date);
              const isCurrentMonth = date.getUTCMonth() === month;
              const isToday = iso === todayIso;
              const dayTrips = tripsByDate.get(iso) ?? [];
              const visibleTrips = dayTrips.slice(0, VISIBLE_TRIPS_PER_DAY);
              const hiddenCount = dayTrips.length - visibleTrips.length;

              return (
                <div
                  key={iso}
                  className={cn(
                    'min-h-[112px] space-y-1 border-r border-b p-1.5 last:border-r-0',
                    !isCurrentMonth && 'bg-muted/30',
                  )}
                >
                  <p
                    className={cn(
                      'text-xs',
                      isCurrentMonth ? 'text-foreground' : 'text-muted-foreground',
                      isToday &&
                        'bg-primary text-primary-foreground inline-flex size-5 items-center justify-center rounded-full font-medium',
                    )}
                  >
                    {date.getUTCDate()}
                  </p>

                  {query.isPending ? null : (
                    <div className="space-y-1">
                      {visibleTrips.map((trip) => (
                        <Link
                          key={trip.id}
                          href={`/trips/${trip.id}`}
                          title={tripLabel(trip)}
                          className={cn(
                            'block truncate rounded px-1 py-0.5 text-[10px] leading-tight',
                            TRIP_STATUS_CLASS[trip.status],
                          )}
                        >
                          {tripRouteLabel(trip)}
                        </Link>
                      ))}
                      {hiddenCount > 0 ? (
                        <button
                          type="button"
                          onClick={() => setDayInDialog(iso)}
                          className="text-primary px-1 text-[10px] font-medium hover:underline"
                        >
                          +{hiddenCount} više
                        </button>
                      ) : null}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <Dialog open={dayInDialog !== null} onOpenChange={(open) => !open && setDayInDialog(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle className="capitalize">
              {dayInDialog ? formatWeekdayDate(dayInDialog) : ''}
            </DialogTitle>
            <DialogDescription>{tripCount(dialogTrips.length)} tog dana.</DialogDescription>
          </DialogHeader>
          <div className="grid max-h-[70dvh] gap-2 overflow-y-auto px-6 pb-6 sm:grid-cols-2">
            {dialogTrips.map((trip) => (
              <TripCard key={trip.id} trip={trip} />
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Every day of the month that has trips, one row each, with all of its trips. */
function DayList({
  days,
  tripsByDate,
  todayIso,
  isLoading,
}: {
  days: Date[];
  tripsByDate: Map<string, TripDto[]>;
  todayIso: string;
  isLoading: boolean;
}) {
  if (isLoading) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="bg-muted h-16 animate-pulse rounded-lg" />
        ))}
      </div>
    );
  }

  if (days.length === 0) {
    return (
      <p className="text-muted-foreground rounded-lg border px-4 py-8 text-center text-sm">
        Nema vožnji u ovom mesecu.
      </p>
    );
  }

  return (
    <div className="divide-y rounded-lg border">
      {days.map((date) => {
        const iso = toIsoDate(date);
        const dayTrips = tripsByDate.get(iso) ?? [];

        return (
          <section
            key={iso}
            className={cn(
              'grid gap-3 p-3 sm:grid-cols-[11rem_1fr]',
              iso === todayIso && 'bg-primary/5',
            )}
          >
            <div className="flex items-baseline justify-between gap-2 sm:block">
              <p className="text-sm font-medium capitalize">
                {formatWeekdayDate(iso)}
                {iso === todayIso ? (
                  <span className="text-primary ml-1 text-xs font-normal">· danas</span>
                ) : null}
              </p>
              <p className="text-muted-foreground text-xs">{tripCount(dayTrips.length)}</p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {dayTrips.map((trip) => (
                <Link
                  key={trip.id}
                  href={`/trips/${trip.id}`}
                  title={tripLabel(trip)}
                  className={cn(
                    'max-w-full truncate rounded-md border px-2 py-1 text-xs hover:opacity-80',
                    TRIP_STATUS_CLASS[trip.status],
                  )}
                >
                  {trip.departureTime ? (
                    <span className="tabular-nums">{trip.departureTime} · </span>
                  ) : null}
                  {trip.referenceNumber ? (
                    <span className="font-medium">{trip.referenceNumber} · </span>
                  ) : null}
                  {tripRouteLabel(trip)}
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** Share of the board one day takes: about four and a half days are in view at once. */
const DAY_COLUMN_CLASS = 'w-[calc((100%-3rem)/4.5)] min-w-[15rem] shrink-0 snap-start';

/** Left edge and dot colour of a trip card, by status. */
const STATUS_ACCENT: Record<TripStatus, { edge: string; dot: string }> = {
  PLANNED: { edge: 'border-l-blue-500', dot: 'bg-blue-500' },
  IN_PROGRESS: { edge: 'border-l-amber-500', dot: 'bg-amber-500' },
  COMPLETED: { edge: 'border-l-emerald-500', dot: 'bg-emerald-500' },
  CANCELLED: { edge: 'border-l-red-500', dot: 'bg-red-500' },
  FREE: { edge: 'border-l-muted-foreground/40', dot: 'bg-muted-foreground/60' },
};

const weekdayName = (iso: string): string =>
  new Intl.DateTimeFormat('sr-Latn', { weekday: 'long', timeZone: 'UTC' }).format(
    new Date(`${iso}T00:00:00.000Z`),
  );

const monthShort = (iso: string): string =>
  new Intl.DateTimeFormat('sr-Latn', { month: 'short', timeZone: 'UTC' }).format(
    new Date(`${iso}T00:00:00.000Z`),
  );

function TripCard({ trip }: { trip: TripDto }) {
  const accent = STATUS_ACCENT[trip.status];
  const drivers = trip.drivers.map((driver) => `${driver.firstName} ${driver.lastName.charAt(0)}.`);

  return (
    <Link
      href={`/trips/${trip.id}`}
      title={tripLabel(trip)}
      className={cn(
        'bg-card block rounded-lg border border-l-4 p-3 shadow-sm transition',
        'hover:border-primary/40 hover:-translate-y-px hover:shadow-md',
        'focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none',
        accent.edge,
        trip.status === 'CANCELLED' && 'opacity-70',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="truncate text-sm font-semibold">
          {trip.referenceNumber ?? 'Bez RN broja'}
        </span>
        <span className="text-muted-foreground flex shrink-0 items-center gap-1.5 text-[11px]">
          <span className={cn('size-2 rounded-full', accent.dot)} aria-hidden />
          {TRIP_STATUS_LABELS[trip.status]}
        </span>
      </div>

      <p
        className={cn(
          'mt-2 flex flex-wrap items-center gap-x-1.5 text-sm leading-snug font-medium',
          trip.status === 'CANCELLED' && 'line-through',
        )}
      >
        <span>{trip.origin}</span>
        <ArrowRight className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
        <span>{trip.destination}</span>
      </p>

      <div className="text-muted-foreground mt-2 space-y-1 text-xs">
        {trip.departureTime ? (
          <p className="flex items-center gap-1.5">
            <Clock className="size-3.5 shrink-0" aria-hidden />
            <span className="text-foreground font-medium tabular-nums">{trip.departureTime}</span>
            {trip.pickupLocation ? <span className="truncate">· {trip.pickupLocation}</span> : null}
          </p>
        ) : null}
        <p className="flex items-center gap-1.5">
          <Building2 className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">{tripClientDisplayName(trip) || 'Bez kupca'}</span>
        </p>
        {drivers.length > 0 ? (
          <p className="flex items-center gap-1.5">
            <Users className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{drivers.join(', ')}</span>
          </p>
        ) : null}
      </div>

      {trip.vehicles.length > 0 ? (
        <div className="mt-2.5 flex flex-wrap gap-1">
          {trip.vehicles.map((vehicle) => (
            <span
              key={vehicle.id}
              className="bg-muted rounded px-1.5 py-0.5 font-mono text-[11px] font-medium"
            >
              {vehicle.licensePlate}
            </span>
          ))}
        </div>
      ) : null}
    </Link>
  );
}

/**
 * The whole month as columns side by side, scrolled horizontally; each day lists all of its trips
 * under it. Opens on today when it is in the month.
 */
function DayBoard({
  days,
  tripsByDate,
  todayIso,
  isLoading,
}: {
  days: Date[];
  tripsByDate: Map<string, TripDto[]>;
  todayIso: string;
  isLoading: boolean;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const firstIso = days[0] ? toIsoDate(days[0]) : '';
  const target = todayIso;

  useEffect(() => {
    const scroller = scrollerRef.current;
    const column = scroller?.querySelector<HTMLElement>(`[data-day="${target}"]`);

    if (scroller) {
      scroller.scrollLeft = column ? column.offsetLeft - scroller.offsetLeft : 0;
    }
  }, [target, firstIso, isLoading]);

  const scrollByDays = (direction: 1 | -1) => {
    const scroller = scrollerRef.current;
    const column = scroller?.querySelector<HTMLElement>('[data-day]');

    if (scroller && column) {
      scroller.scrollBy({ left: direction * (column.offsetWidth + 12) * 4, behavior: 'smooth' });
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          {(['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const).map((value) => (
            <span key={value} className="flex items-center gap-1.5">
              <span className={cn('size-2 rounded-full', STATUS_ACCENT[value].dot)} aria-hidden />
              {TRIP_STATUS_LABELS[value]}
            </span>
          ))}
        </div>
        <div className="flex shrink-0 gap-1">
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => scrollByDays(-1)}
            aria-label="Prethodni dani"
          >
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => scrollByDays(1)}
            aria-label="Sledeći dani"
          >
            <ChevronRight className="size-4" aria-hidden />
          </Button>
        </div>
      </div>

      <div
        ref={scrollerRef}
        className="flex snap-x gap-3 overflow-x-auto overscroll-x-contain pb-3"
        aria-label="Dani u mesecu"
      >
        {days.map((date) => {
          const iso = toIsoDate(date);
          const dayTrips = tripsByDate.get(iso) ?? [];
          const isToday = iso === todayIso;
          const isWeekend = date.getUTCDay() === 0 || date.getUTCDay() === 6;

          return (
            <section
              key={iso}
              data-day={iso}
              aria-label={formatWeekdayDate(iso)}
              className={cn(
                DAY_COLUMN_CLASS,
                'flex max-h-[min(72vh,46rem)] flex-col self-start rounded-xl p-2',
                isWeekend ? 'bg-muted/50' : 'bg-muted/25',
              )}
            >
              <header
                className={cn(
                  'mb-2 flex items-center gap-3 rounded-lg px-3 py-2.5',
                  isToday ? 'bg-primary text-primary-foreground' : 'bg-card border',
                )}
              >
                <span className="text-3xl leading-none font-semibold tabular-nums">
                  {date.getUTCDate()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium capitalize">
                    {weekdayName(iso)}
                  </span>
                  <span
                    className={cn(
                      'block text-xs capitalize',
                      isToday ? 'text-primary-foreground/80' : 'text-muted-foreground',
                    )}
                  >
                    {isToday ? 'Danas' : monthShort(iso)}
                  </span>
                </span>
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums',
                    isToday
                      ? 'bg-primary-foreground/15'
                      : dayTrips.length > 0
                        ? 'bg-primary/15 text-primary'
                        : 'bg-muted text-muted-foreground',
                  )}
                  title={tripCount(dayTrips.length)}
                >
                  {isLoading ? '…' : dayTrips.length}
                </span>
              </header>

              <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5">
                {isLoading ? (
                  <>
                    <div className="bg-card h-28 animate-pulse rounded-lg border" />
                    <div className="bg-card h-28 animate-pulse rounded-lg border opacity-60" />
                  </>
                ) : dayTrips.length === 0 ? (
                  <div className="text-muted-foreground flex h-24 items-center justify-center rounded-lg border border-dashed text-xs">
                    Nema vožnji
                  </div>
                ) : (
                  dayTrips.map((trip) => <TripCard key={trip.id} trip={trip} />)
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
