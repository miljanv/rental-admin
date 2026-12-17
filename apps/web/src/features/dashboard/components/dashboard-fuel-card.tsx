import type { DashboardFuelConsumptionDto } from '@rental-admin/shared';
import { Fuel, TrendingDown, TrendingUp } from 'lucide-react';
import Link from 'next/link';

import {
  DashboardCard,
  DashboardLabel,
  DashboardSubLabel,
  RankRow,
  ROW_INTERACTION,
  TONE_TEXT,
  type DashboardTone,
} from '@/features/dashboard/components/dashboard-kit';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';

interface DashboardFuelCardProps {
  from: string;
  to: string;
  /** Ordered from the lowest consumption to the highest. */
  items: DashboardFuelConsumptionDto[];
}

const consumption = (value: number): string =>
  value.toLocaleString('sr-Latn', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The API label is "BG 123-AB — Setra S 515"; the plate is shown as a chip. */
const splitVehicleLabel = (label: string): { plate: string; model: string } => {
  const [plate = label, ...rest] = label.split(' — ');

  return { plate, model: rest.join(' — ') };
};

interface FuelRankingProps {
  title: string;
  items: DashboardFuelConsumptionDto[];
  largest: number;
  tone: DashboardTone;
  icon: typeof TrendingDown;
}

function FuelRanking({ title, items, largest, tone, icon: Icon }: FuelRankingProps) {
  return (
    <div className="min-w-0">
      <DashboardSubLabel className="mt-0">
        <Icon className={cn('size-[15px]', TONE_TEXT[tone])} aria-hidden />
        {title}
      </DashboardSubLabel>
      <ol className="space-y-[3px]">
        {items.map((item, index) => {
          const { plate, model } = splitVehicleLabel(item.vehicleLabel);

          return (
            <li key={item.vehicleId}>
              <Link href={`/vehicles/${item.vehicleId}`} className={ROW_INTERACTION}>
                <RankRow
                  index={index}
                  share={largest > 0 ? item.avgConsumptionPer100Km / largest : 0}
                  tone={tone}
                  value={
                    <>
                      {consumption(item.avgConsumptionPer100Km)}{' '}
                      <span className="text-muted-foreground font-sans text-[11.5px] font-normal">
                        L/100 km
                      </span>
                    </>
                  }
                >
                  <span
                    className={cn(
                      'bg-background mr-2 rounded-[5px] border px-1.5 font-mono text-[11.5px] font-semibold',
                      TONE_TEXT[tone],
                    )}
                  >
                    {plate}
                  </span>
                  {model}
                  <span className="text-muted-foreground font-normal">
                    {' '}
                    · {item.fillUpCount} {item.fillUpCount === 1 ? 'sipanje' : 'sipanja'}
                  </span>
                </RankRow>
              </Link>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function DashboardFuelCard({ from, to, items }: DashboardFuelCardProps) {
  const largest = Math.max(...items.map((item) => item.avgConsumptionPer100Km), 0);

  return (
    <DashboardCard>
      <DashboardLabel icon={Fuel}>
        Potrošnja vozila · {formatDate(from)} – {formatDate(to)}
      </DashboardLabel>
      {items.length === 0 ? (
        <p className="text-muted-foreground py-8 text-center text-sm">
          Nema dovoljno podataka o sipanjima za ovaj period.
        </p>
      ) : (
        <div className="mt-3.5 grid gap-x-7 gap-y-5 lg:grid-cols-2">
          <FuelRanking
            title="Najmanja potrošnja"
            items={items.slice(0, 5)}
            largest={largest}
            tone="accent"
            icon={TrendingDown}
          />
          <FuelRanking
            title="Najveća potrošnja"
            items={[...items].reverse().slice(0, 5)}
            largest={largest}
            tone="warning"
            icon={TrendingUp}
          />
        </div>
      )}
    </DashboardCard>
  );
}
