import type { DashboardExpiredItemsDto } from '@rental-admin/shared';
import type { LucideIcon } from 'lucide-react';
import Link from 'next/link';

import {
  DashboardCard,
  DashboardLabel,
  DashboardMoreLink,
  DashboardSubLabel,
} from '@/features/dashboard/components/dashboard-kit';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';

interface DashboardExpiryCardProps {
  title: string;
  data: DashboardExpiredItemsDto;
  icon: LucideIcon;
}

const overdueLabel = (days: number): string => (days === 1 ? 'kasni 1 dan' : `kasni ${days} dana`);

const upcomingLabel = (days: number): string => {
  if (days === 0) {
    return 'ističe danas';
  }

  return days === 1 ? 'za 1 dan' : `za ${days} dana`;
};

interface ExpiryRowProps {
  href: string;
  subject: string;
  title: string;
  expiresAt: string;
  label: string;
  late: boolean;
}

function ExpiryRow({ href, subject, title, expiresAt, label, late }: ExpiryRowProps) {
  return (
    <li>
      <Link
        href={href}
        className="bg-muted hover:bg-muted/70 focus-visible:ring-ring/50 flex items-center gap-2.5 rounded-[9px] px-2.5 py-2 transition-colors focus-visible:ring-2 focus-visible:outline-none"
      >
        <span
          className={cn(
            'size-[7px] shrink-0 rounded-full',
            late ? 'bg-destructive ring-destructive/20 ring-[3px]' : 'bg-warning',
          )}
          aria-hidden
        />
        <p className="min-w-0 flex-1 truncate text-[13.5px] font-medium">
          {subject}
          <span className="text-muted-foreground font-normal">
            {' '}
            · {title} · {formatDate(expiresAt)}
          </span>
        </p>
        <span
          className={cn(
            'shrink-0 text-xs font-semibold tabular-nums',
            late ? 'text-destructive' : 'text-warning',
          )}
        >
          {label}
        </span>
      </Link>
    </li>
  );
}

export function DashboardExpiryCard({ title, data, icon }: DashboardExpiryCardProps) {
  return (
    <DashboardCard>
      <DashboardLabel
        icon={icon}
        action={<DashboardMoreLink href="/alarms">Alarm centar</DashboardMoreLink>}
      >
        {title}
      </DashboardLabel>
      <section>
        <DashboardSubLabel count={data.total}>Isteklo</DashboardSubLabel>
        {data.items.length === 0 ? (
          <p className="text-muted-foreground py-3 text-center text-sm">
            Nema isteklih aktivnosti.
          </p>
        ) : (
          <ol className="space-y-[5px]">
            {data.items.map((item) => (
              <ExpiryRow
                key={`${item.kind}:${item.id}`}
                href={item.href}
                subject={item.subject}
                title={item.title}
                expiresAt={item.expiresAt}
                label={overdueLabel(item.daysOverdue)}
                late
              />
            ))}
          </ol>
        )}
      </section>
      <section>
        <DashboardSubLabel count={data.upcomingTotal}>Uskoro ističe</DashboardSubLabel>
        {data.upcoming.length === 0 ? (
          <p className="text-muted-foreground py-3 text-center text-sm">
            Nema predstojećih isteka.
          </p>
        ) : (
          <ol className="space-y-[5px]">
            {data.upcoming.map((item) => (
              <ExpiryRow
                key={`${item.kind}:${item.id}`}
                href={item.href}
                subject={item.subject}
                title={item.title}
                expiresAt={item.expiresAt}
                label={upcomingLabel(item.daysUntil)}
                late={false}
              />
            ))}
          </ol>
        )}
      </section>
    </DashboardCard>
  );
}
