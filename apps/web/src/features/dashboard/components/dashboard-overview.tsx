'use client';

import { Building2, Bus, CalendarDays, CircleDollarSign, IdCard, Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import { ErrorState } from '@/components/common/error-state';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { DashboardExpiryCard } from '@/features/dashboard/components/dashboard-expiry-card';
import {
  CLOSED_FINANCE_DIALOG,
  DashboardFinanceDialog,
  DashboardFinanceKpi,
  DashboardFinanceTop,
} from '@/features/dashboard/components/dashboard-finance-card';
import { DashboardFuelCard } from '@/features/dashboard/components/dashboard-fuel-card';
import {
  DashboardTodayHero,
  DashboardTodayTrips,
} from '@/features/dashboard/components/dashboard-today-trips';
import { useDashboardStats } from '@/features/dashboard/hooks/use-dashboard-stats';
import { formatWeekdayDate } from '@/lib/format';

const RECEIVABLES_TITLE = 'Ukupno za naplatu';
const PAYABLES_TITLE = 'Dugovanja prema dobavljačima';

function DashboardSkeleton() {
  return (
    <div className="space-y-3.5" aria-label="Učitavanje kontrolne table">
      <div className="grid gap-3.5 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, index) => (
          <Card key={index} className="h-40 rounded-2xl p-4">
            <Skeleton className="h-full w-full" />
          </Card>
        ))}
      </div>
      <Card className="h-72 rounded-2xl p-4">
        <Skeleton className="h-full w-full" />
      </Card>
      <div className="grid gap-3.5 lg:grid-cols-2">
        {Array.from({ length: 2 }).map((_, index) => (
          <Card key={index} className="h-60 rounded-2xl p-4">
            <Skeleton className="h-full w-full" />
          </Card>
        ))}
      </div>
    </div>
  );
}

export function DashboardOverview() {
  const query = useDashboardStats();
  const [receivablesDialog, setReceivablesDialog] = useState(CLOSED_FINANCE_DIALOG);
  const [payablesDialog, setPayablesDialog] = useState(CLOSED_FINANCE_DIALOG);

  return (
    <>
      <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-[-0.03em]">
            Kontrolna tabla
          </h1>
          <p className="text-muted-foreground mt-0.5 text-sm">
            {query.data
              ? `${formatWeekdayDate(query.data.today)}`
              : 'Najvažniji podaci poslovanja na jednom mestu.'}
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Button variant="outline" asChild>
            <Link href="/trips">
              <CalendarDays aria-hidden />
              Raspored vožnji
            </Link>
          </Button>
          <Button asChild className="font-bold">
            <Link href="/trips/new">
              <Plus aria-hidden />
              Nova vožnja
            </Link>
          </Button>
        </div>
      </div>
      {query.isPending ? <DashboardSkeleton /> : null}
      {query.isError ? (
        <Card className="rounded-2xl">
          <ErrorState
            error={query.error}
            title="Kontrolna tabla nije učitana"
            retryLabel="Pokušaj ponovo"
            retryingLabel="Učitavanje…"
            onRetry={() => void query.refetch()}
            isRetrying={query.isFetching}
          />
        </Card>
      ) : null}
      {query.data ? (
        <div className="space-y-3.5">
          <div className="grid gap-3.5 lg:grid-cols-3">
            <DashboardTodayHero data={query.data.todayTrips} />
            <DashboardFinanceKpi
              title={RECEIVABLES_TITLE}
              data={query.data.receivables}
              icon={CircleDollarSign}
              tone="income"
              onOpen={() => setReceivablesDialog({ open: true, selectedKey: null })}
            />
            <DashboardFinanceKpi
              title={PAYABLES_TITLE}
              data={query.data.payables}
              icon={Building2}
              tone="expense"
              onOpen={() => setPayablesDialog({ open: true, selectedKey: null })}
            />
          </div>

          <DashboardTodayTrips data={query.data.todayTrips} />

          <div className="grid gap-3.5 lg:grid-cols-2">
            <DashboardExpiryCard
              title="Rokovi vozača"
              data={query.data.expiredDriverActivities}
              icon={IdCard}
            />
            <DashboardExpiryCard
              title="Rokovi vozila"
              data={query.data.expiredVehicleActivities}
              icon={Bus}
            />
          </div>

          <div className="grid gap-3.5 lg:grid-cols-2">
            <DashboardFinanceTop
              title="Top 5 kupaca za naplatu"
              moreLabel="Svi kupci"
              data={query.data.receivables}
              icon={CircleDollarSign}
              tone="income"
              onSelect={(selectedKey) => setReceivablesDialog({ open: true, selectedKey })}
            />
            <DashboardFinanceTop
              title="Top 5 dobavljača"
              moreLabel="Svi dobavljači"
              data={query.data.payables}
              icon={Building2}
              tone="expense"
              onSelect={(selectedKey) => setPayablesDialog({ open: true, selectedKey })}
            />
          </div>

          <DashboardFuelCard {...query.data.fuelConsumption} />

          <DashboardFinanceDialog
            title={RECEIVABLES_TITLE}
            modalDescription="Otvorena potraživanja sabrana po kupcu."
            data={query.data.receivables}
            tone="income"
            state={receivablesDialog}
            onChange={setReceivablesDialog}
          />
          <DashboardFinanceDialog
            title={PAYABLES_TITLE}
            modalDescription="Otvorena dugovanja sabrana po dobavljaču."
            data={query.data.payables}
            tone="expense"
            state={payablesDialog}
            onChange={setPayablesDialog}
          />
        </div>
      ) : null}
    </>
  );
}
