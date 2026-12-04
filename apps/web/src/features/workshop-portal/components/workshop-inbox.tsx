'use client';

import type { WorkshopFaultFilter } from '@rental-admin/shared';
import { Inbox } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import { Skeleton } from '@/components/ui/skeleton';
import { PortalMessage } from '@/features/driver-portal/components/portal-shell';
import { PortalCard } from '@/features/driver-portal/components/portal-ui';
import { formatKm } from '@/features/driver-portal/lib/portal';
import { FaultStatusChip } from '@/features/workshop-portal/components/workshop-ui';
import { useWorkshopFaults } from '@/features/workshop-portal/hooks/use-workshop';
import { workshopHref } from '@/features/workshop-portal/lib/workshop';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';

const FILTERS: Array<{ id: WorkshopFaultFilter; label: string }> = [
  { id: 'all', label: 'Sve prijave' },
  { id: 'open', label: 'Otvoreno' },
  { id: 'closed', label: 'Rešeno' },
];

const EMPTY: Record<WorkshopFaultFilter, string> = {
  all: 'Vozači još nisu prijavili nijedan kvar.',
  open: 'Nema otvorenih kvarova.',
  closed: 'Nema rešenih kvarova.',
};

/** Sanduče: the faults drivers reported, newest first; open one to check it. */
export function WorkshopInbox({ token }: { token: string }) {
  const [filter, setFilter] = useState<WorkshopFaultFilter>('all');
  const query = useWorkshopFaults(token, filter);

  return (
    <div className="flex flex-col gap-3">
      <div
        role="tablist"
        aria-label="Prijave kvarova"
        className="bg-muted grid grid-cols-3 gap-1 rounded-[14px] p-1 dark:bg-white/5"
      >
        {FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={filter === item.id}
            onClick={() => setFilter(item.id)}
            className={cn(
              'h-11 rounded-[11px] text-[13px] font-semibold transition-colors',
              filter === item.id
                ? 'bg-card text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {query.isPending ? (
        <Skeleton className="h-40 w-full rounded-2xl" />
      ) : query.isError ? (
        <PortalMessage title="Prijave nisu učitane" description={getApiErrorMessage(query.error)} />
      ) : query.data.length === 0 ? (
        <div className="bg-card flex flex-col items-center gap-2 rounded-2xl border px-4 py-10 text-center">
          <Inbox className="text-muted-foreground size-8" aria-hidden />
          <p className="text-muted-foreground text-sm">{EMPTY[filter]}</p>
        </div>
      ) : (
        <PortalCard className="overflow-hidden">
          {query.data.map((fault) => {
            const isNew = fault.status === 'REPORTED';

            return (
              <Link
                key={fault.id}
                href={workshopHref.fault(token, fault.id)}
                className={cn(
                  'hover:bg-accent flex items-start gap-2.5 border-b py-3.5 pr-4 pl-3 last:border-b-0',
                  isNew && 'bg-primary/[0.03]',
                )}
              >
                <span
                  className={cn(
                    'mt-1.5 size-2 shrink-0 rounded-full',
                    isNew ? 'bg-primary' : 'bg-transparent',
                  )}
                  aria-hidden
                />
                <div className="min-w-0 flex-1">
                  <p
                    className={cn(
                      'line-clamp-2 text-[15px]',
                      isNew ? 'font-bold' : 'font-semibold',
                    )}
                  >
                    {fault.description}
                  </p>
                  <p className="text-muted-foreground mt-0.5 text-[13px]">
                    {fault.vehicle.licensePlate} · {fault.driver?.name ?? 'Nepoznat vozač'} ·{' '}
                    {formatDate(fault.reportedAt)} · {formatKm(fault.odometerKm)}
                  </p>
                  {fault.workOrder ? (
                    <p className="text-muted-foreground mt-0.5 text-xs">
                      Radni nalog #{fault.workOrder.number}
                    </p>
                  ) : null}
                </div>
                <FaultStatusChip status={fault.status} />
              </Link>
            );
          })}
        </PortalCard>
      )}
    </div>
  );
}
