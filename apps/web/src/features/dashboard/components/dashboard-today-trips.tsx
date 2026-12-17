import {
  TRIP_STATUS_LABELS,
  type DashboardTodayTripsDto,
  type TripStatus,
} from '@rental-admin/shared';
import { BusFront, CalendarDays, Route } from 'lucide-react';
import Link from 'next/link';

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  DashboardCard,
  DashboardLabel,
  DashboardMoreLink,
} from '@/features/dashboard/components/dashboard-kit';
import { cn } from '@/lib/utils';

const joined = (values: string[]): string => (values.length > 0 ? values.join(', ') : '—');

/** Pill and bar colors per status. Cancelled trips never reach the dashboard. */
const STATUS_STYLE: Record<TripStatus, { pill: string; bar: string }> = {
  IN_PROGRESS: { pill: 'bg-primary/15 text-primary', bar: 'bg-primary' },
  PLANNED: { pill: 'bg-plan/15 text-plan', bar: 'bg-plan' },
  COMPLETED: { pill: 'bg-muted text-muted-foreground', bar: 'bg-muted-foreground/50' },
  FREE: { pill: 'bg-accent/15 text-accent', bar: 'bg-accent' },
  CANCELLED: { pill: 'bg-destructive/15 text-destructive', bar: 'bg-destructive' },
};

const SUMMARY_STATUSES: TripStatus[] = ['IN_PROGRESS', 'PLANNED', 'COMPLETED', 'FREE'];

const tripCountLabel = (count: number): string => {
  const lastTwoDigits = count % 100;
  const lastDigit = count % 10;

  if (lastDigit === 1 && lastTwoDigits !== 11) return 'vožnja danas';
  if (lastDigit >= 2 && lastDigit <= 4 && (lastTwoDigits < 12 || lastTwoDigits > 14)) {
    return 'vožnje danas';
  }

  return 'vožnji danas';
};

/** Today's trip count, split by status. */
export function DashboardTodayHero({ data }: { data: DashboardTodayTripsDto }) {
  const counts = SUMMARY_STATUSES.map((status) => ({
    status,
    count: data.items.filter((trip) => trip.status === status).length,
  })).filter((entry) => entry.count > 0);

  return (
    <DashboardCard className="border-primary/25 from-primary/10 to-card bg-gradient-to-br to-55%">
      <DashboardLabel icon={Route}>Današnje vožnje</DashboardLabel>
      <p className="font-heading text-primary mt-3.5 text-[56px] leading-none font-semibold tracking-[-0.04em] tabular-nums">
        {data.total}{' '}
        <span className="text-foreground font-sans text-[15px] font-medium tracking-normal">
          {tripCountLabel(data.total)}
        </span>
      </p>
      {counts.length > 0 ? (
        <>
          <div className="mt-4 mb-2.5 flex h-2 gap-1" aria-hidden>
            {counts.map(({ status, count }) => (
              <span
                key={status}
                className={cn('rounded', STATUS_STYLE[status].bar)}
                style={{ flexGrow: count }}
              />
            ))}
          </div>
          <ul className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-[12.5px]">
            {counts.map(({ status, count }) => (
              <li key={status} className="flex items-center gap-1.5">
                <span className={cn('size-2 rounded-xs', STATUS_STYLE[status].bar)} aria-hidden />
                {TRIP_STATUS_LABELS[status]}
                <span className="text-foreground font-mono font-semibold">{count}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-muted-foreground mt-4 text-[12.5px]">Danas nema zakazanih vožnji.</p>
      )}
    </DashboardCard>
  );
}

export function DashboardTodayTrips({ data }: { data: DashboardTodayTripsDto }) {
  return (
    <DashboardCard>
      <DashboardLabel
        icon={CalendarDays}
        action={<DashboardMoreLink href="/trips">Sve vožnje</DashboardMoreLink>}
      >
        Današnji raspored
      </DashboardLabel>
      {data.items.length === 0 ? (
        <div className="text-muted-foreground flex min-h-36 flex-col items-center justify-center gap-2 text-center text-sm">
          <BusFront className="size-8 opacity-50" aria-hidden />
          Danas nema zakazanih vožnji.
        </div>
      ) : (
        <div className="mt-2.5 max-h-[520px] overflow-y-auto">
          <Table>
            <TableHeader className="bg-card sticky top-0 z-10">
              <TableRow className="hover:bg-transparent">
                {['RN broj', 'Relacija', 'Kupac', 'Vozilo', 'Vozač', 'Status'].map((heading) => (
                  <TableHead
                    key={heading}
                    className="text-muted-foreground/70 h-9 px-2.5 text-[10.5px] font-semibold tracking-[0.1em] uppercase"
                  >
                    {heading}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((trip) => (
                <TableRow key={trip.id}>
                  <TableCell className="px-2.5 py-[11px]">
                    <Link
                      href={`/trips/${trip.id}`}
                      className="text-primary font-mono text-[12.5px] font-medium hover:underline"
                    >
                      {trip.referenceNumber ?? 'Bez RN broja'}
                    </Link>
                  </TableCell>
                  <TableCell className="max-w-64 truncate px-2.5 font-semibold">
                    {trip.route}
                  </TableCell>
                  <TableCell className="text-foreground/75 max-w-52 truncate px-2.5">
                    {trip.client}
                  </TableCell>
                  <TableCell className="text-foreground/75 px-2.5 font-mono text-xs">
                    {joined(trip.vehicles)}
                  </TableCell>
                  <TableCell className="text-foreground/75 px-2.5">
                    {joined(trip.drivers)}
                  </TableCell>
                  <TableCell className="px-2.5">
                    <span
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold before:size-1.5 before:rounded-full before:bg-current',
                        STATUS_STYLE[trip.status].pill,
                      )}
                    >
                      {TRIP_STATUS_LABELS[trip.status]}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </DashboardCard>
  );
}
