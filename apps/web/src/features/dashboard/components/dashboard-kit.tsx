import { ArrowUpRight, type LucideIcon } from 'lucide-react';
import Link from 'next/link';

import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export type DashboardTone = 'primary' | 'destructive' | 'accent' | 'warning';

export const TONE_TEXT: Record<DashboardTone, string> = {
  primary: 'text-primary',
  destructive: 'text-destructive',
  accent: 'text-accent',
  warning: 'text-warning',
};

const TONE_BAR: Record<DashboardTone, string> = {
  primary: 'bg-primary/15',
  destructive: 'bg-destructive/15',
  accent: 'bg-accent/15',
  warning: 'bg-warning/15',
};

export function DashboardCard({ className, ...props }: React.ComponentProps<typeof Card>) {
  return (
    <Card
      className={cn('min-w-0 gap-0 rounded-2xl border p-[18px] ring-0', className)}
      {...props}
    />
  );
}

interface DashboardLabelProps {
  icon: LucideIcon;
  children: React.ReactNode;
  /** A link on the right: "Svi kupci ↗". */
  action?: React.ReactNode;
}

/** The small uppercase title every dashboard card starts with. */
export function DashboardLabel({ icon: Icon, children, action }: DashboardLabelProps) {
  return (
    <div className="text-muted-foreground flex items-center gap-2 text-[11px] font-semibold tracking-[0.12em] uppercase">
      <Icon className="size-[15px] shrink-0" aria-hidden />
      <h2 className="min-w-0 truncate">{children}</h2>
      {action ? <span className="ml-auto shrink-0">{action}</span> : null}
    </div>
  );
}

const MORE_CLASS =
  'inline-flex items-center gap-1 rounded-sm text-xs font-semibold tracking-normal normal-case hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none';

export function DashboardMoreLink({
  href,
  tone = 'primary',
  children,
}: {
  href: string;
  tone?: DashboardTone;
  children: React.ReactNode;
}) {
  return (
    <Link href={href} className={cn(MORE_CLASS, TONE_TEXT[tone])}>
      {children}
      <ArrowUpRight className="size-[13px]" aria-hidden />
    </Link>
  );
}

export function DashboardMoreButton({
  onClick,
  tone = 'primary',
  children,
}: {
  onClick: () => void;
  tone?: DashboardTone;
  children: React.ReactNode;
}) {
  return (
    <button type="button" onClick={onClick} className={cn(MORE_CLASS, TONE_TEXT[tone])}>
      {children}
      <ArrowUpRight className="size-[13px]" aria-hidden />
    </button>
  );
}

/** "ISTEKLO 2" — a section label inside a card, with an optional count. */
export function DashboardSubLabel({
  children,
  count,
  className,
}: {
  children: React.ReactNode;
  count?: number;
  className?: string;
}) {
  return (
    <p
      className={cn(
        'text-muted-foreground/70 mt-3.5 mb-1.5 flex items-center gap-2 text-[10.5px] font-semibold tracking-[0.12em] uppercase',
        className,
      )}
    >
      {children}
      {count === undefined ? null : (
        <span className="bg-muted text-foreground rounded-[5px] px-1.5 font-mono tracking-normal">
          {count}
        </span>
      )}
    </p>
  );
}

interface RankRowProps {
  index: number;
  /** 0–1: how much of the row the bar fills, against the largest value in the list. */
  share: number;
  tone: DashboardTone;
  children: React.ReactNode;
  value: React.ReactNode;
}

/** One line of a top-5 list: a bar filled from the left, the name over it, the value on the right. */
export function RankRow({ index, share, tone, children, value }: RankRowProps) {
  return (
    <span className="relative flex w-full items-center gap-2.5 overflow-hidden rounded-[9px] px-2.5 py-2 text-left">
      <span
        className={cn('absolute inset-y-0 left-0 rounded-[9px]', TONE_BAR[tone])}
        style={{ width: `${Math.max(0, Math.min(1, share)) * 100}%` }}
        aria-hidden
      />
      <span className="text-muted-foreground relative w-4 shrink-0 text-right font-mono text-[11.5px]">
        {index + 1}
      </span>
      <span className="relative min-w-0 flex-1 truncate text-[13.5px] font-medium">{children}</span>
      <span className="relative shrink-0 font-mono text-[13px] font-semibold tabular-nums">
        {value}
      </span>
    </span>
  );
}

export const ROW_INTERACTION =
  'block w-full rounded-[9px] transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none';
