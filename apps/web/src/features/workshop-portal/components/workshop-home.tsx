'use client';

import { Bus, ChevronRight, Fuel, Inbox, Wrench } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useSyncExternalStore } from 'react';

import { Skeleton } from '@/components/ui/skeleton';
import { PortalFuelEntry } from '@/features/driver-portal/components/portal-fuel-entry';
import { usePortalMe } from '@/features/driver-portal/hooks/use-portal-me';
import {
  driverInitials,
  portalDateLabel,
  portalGreeting,
} from '@/features/driver-portal/lib/portal';
import { WorkshopFleet } from '@/features/workshop-portal/components/workshop-fleet';
import { WorkshopInbox } from '@/features/workshop-portal/components/workshop-inbox';
import { useWorkshopSummary } from '@/features/workshop-portal/hooks/use-workshop';
import { cn } from '@/lib/utils';

type WorkshopTab = 'sanduce' | 'park' | 'gorivo';

const readTab = (value: string | null): WorkshopTab =>
  value === 'park' || value === 'gorivo' ? value : 'sanduce';

const subscribeToNothing = () => () => {};

const readClock = (): string => {
  const now = new Date();

  return `${portalDateLabel(now)}|${now.getHours()}`;
};

function Tile({
  selected,
  onClick,
  icon,
  title,
  subtitle,
  badge,
}: {
  selected: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  badge?: number;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        'relative flex min-h-[124px] flex-col items-center justify-center gap-2 rounded-2xl border px-2 py-4 transition-colors',
        selected ? 'border-foreground bg-foreground text-background' : 'bg-card hover:bg-accent',
      )}
    >
      {badge ? (
        <span className="bg-primary text-primary-foreground absolute top-2.5 right-2.5 flex min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-bold">
          {badge}
        </span>
      ) : null}
      {icon}
      <span className="text-[15px] font-bold">{title}</span>
      <span
        className={cn('-mt-1 text-xs', selected ? 'text-background/75' : 'text-muted-foreground')}
      >
        {subtitle}
      </span>
    </button>
  );
}

/** The mechanic's start screen: inbox of driver faults, the fleet, and diesel entry. */
export function WorkshopHome({ token }: { token: string }) {
  const me = usePortalMe(token);
  const summary = useWorkshopSummary(token);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = readTab(searchParams.get('tab'));
  const clock = useSyncExternalStore(subscribeToNothing, readClock, () => '');
  const [dateLabel = '', hour = ''] = clock.split('|');

  const selectTab = (next: WorkshopTab) => {
    router.replace(next === 'sanduce' ? pathname : `${pathname}?tab=${next}`, { scroll: false });
  };

  const isFuel = tab === 'gorivo';
  const vehicles = summary.data?.vehicles;

  return (
    <div className="pb-8">
      <header className="flex items-center justify-between px-5 pt-5 pb-2">
        <div className="flex items-center gap-2.5">
          <span className="bg-primary text-primary-foreground flex size-10 shrink-0 items-center justify-center rounded-xl">
            <Wrench className="size-6" aria-hidden />
          </span>
          <div className="leading-tight">
            {me.data ? (
              <p className="text-[15px] font-bold">{me.data.organizationName}</p>
            ) : (
              <Skeleton className="h-4 w-28" />
            )}
            <p className="text-muted-foreground text-xs">Radionica</p>
          </div>
        </div>
        {me.data ? (
          <span
            className="bg-card flex size-10 items-center justify-center rounded-full border text-[13px] font-semibold"
            aria-label={`${me.data.driver.firstName} ${me.data.driver.lastName}`}
          >
            {driverInitials(me.data.driver.firstName, me.data.driver.lastName)}
          </span>
        ) : null}
      </header>

      <section className="px-5 pt-2.5 pb-3.5">
        <p className="text-muted-foreground min-h-5 text-sm">{dateLabel}</p>
        {me.data ? (
          <h1 className="mt-1 text-[28px] font-bold tracking-tight">
            {hour ? portalGreeting(Number(hour)) : 'Zdravo'}, {me.data.driver.firstName}
          </h1>
        ) : (
          <Skeleton className="mt-1 h-8 w-56" />
        )}
        {me.data?.roles.driver ? (
          <Link
            href={`${pathname}?portal=vozac`}
            className="text-muted-foreground mt-2 inline-flex min-h-11 items-center gap-1 text-sm font-medium underline-offset-4 hover:underline"
          >
            <Bus className="size-4" aria-hidden />
            Moje vožnje (portal za vozače)
          </Link>
        ) : null}
      </section>

      <div className="grid grid-cols-2 gap-2.5 px-4 pb-3">
        <Tile
          selected={tab === 'sanduce'}
          onClick={() => selectTab('sanduce')}
          icon={<Inbox className="size-7" aria-hidden />}
          title="Sanduče"
          subtitle="Prijave kvarova"
          badge={summary.data?.newFaults}
        />
        <Tile
          selected={tab === 'park'}
          onClick={() => selectTab('park')}
          icon={<Bus className="size-7" aria-hidden />}
          title="Vozni park"
          subtitle={vehicles === undefined ? 'Vozila' : `${vehicles} vozila`}
        />
      </div>

      <div className="px-4 pb-5">
        <button
          type="button"
          onClick={() => selectTab(isFuel ? 'sanduce' : 'gorivo')}
          aria-pressed={isFuel}
          className={cn(
            'flex min-h-16 w-full items-center gap-3.5 rounded-2xl border px-4 py-2.5 text-left transition-colors',
            isFuel ? 'border-foreground bg-foreground text-background' : 'bg-card hover:bg-accent',
          )}
        >
          <span
            className={cn(
              'flex size-[42px] shrink-0 items-center justify-center rounded-xl',
              isFuel ? 'bg-background/15' : 'bg-primary/10 text-primary',
            )}
          >
            <Fuel className="size-[22px]" aria-hidden />
          </span>
          <span className="flex-1">
            <span className="block text-base font-bold tracking-wide">UNOS SIPANOG DIZELA</span>
            <span
              className={cn(
                'mt-0.5 block text-[13px]',
                isFuel ? 'text-background/75' : 'text-muted-foreground',
              )}
            >
              Sipanje u radionici ili pri probnoj vožnji
            </span>
          </span>
          <ChevronRight className="size-[18px]" aria-hidden />
        </button>
      </div>

      <main className="px-4">
        {tab === 'sanduce' ? <WorkshopInbox token={token} /> : null}
        {tab === 'park' ? <WorkshopFleet token={token} /> : null}
        {tab === 'gorivo' ? (
          <PortalFuelEntry
            token={token}
            onReported={() => {
              selectTab('sanduce');
              window.scrollTo({ top: 0 });
            }}
          />
        ) : null}
      </main>
    </div>
  );
}
