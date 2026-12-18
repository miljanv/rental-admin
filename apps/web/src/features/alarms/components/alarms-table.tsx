import type { AlarmItemDto } from '@rental-admin/shared';
import { ArrowUpRight, Radar } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { EmptyState } from '@/components/common/empty-state';
import { TableSkeleton } from '@/components/common/table-skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { AlarmUrgencyBadge } from '@/features/alarms/components/alarm-urgency-badge';
import { formatDate } from '@/lib/format';
import { openRowOnClick } from '@/lib/row-click';

const COLUMN_COUNT = 4;

interface AlarmsTableProps {
  items: AlarmItemDto[];
  isLoading: boolean;
  hasFilters: boolean;
}

const daysLabel = (days: number): string => {
  if (days < 0) {
    return `−${Math.abs(days)}`;
  }

  if (days === 0) {
    return 'Danas';
  }

  return `+${days}`;
};

export function AlarmsTable({ items, isLoading, hasFilters }: AlarmsTableProps) {
  const router = useRouter();

  if (!isLoading && items.length === 0) {
    return hasFilters ? (
      <EmptyState
        icon={Radar}
        title="Nema rezultata"
        description="Nijedan rok ne odgovara filterima. Promenite tip, vozilo ili hitnost."
      />
    ) : (
      <EmptyState
        icon={Radar}
        title="Još nema rokova"
        description="Unesite dokumente zaposlenih, tehničke preglede, tahograf ili PP aparate da bi se rokovi pojavili ovde."
      />
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-[150px] pl-6">Rok</TableHead>
          <TableHead>Šta ističe / za koga</TableHead>
          <TableHead className="w-[150px]">Hitnost</TableHead>
          <TableHead className="w-[56px] pr-6" aria-label="Otvori" />
        </TableRow>
      </TableHeader>
      <TableBody>
        {isLoading ? (
          <TableSkeleton rows={8} columns={COLUMN_COUNT} />
        ) : (
          items.map((item) => {
            const subject = item.driver?.label ?? item.vehicle?.label ?? '—';

            return (
              <TableRow
                key={item.id}
                className="cursor-pointer"
                onClick={openRowOnClick(() => router.push(item.href))}
              >
                <TableCell className="pl-6">
                  <span className="font-heading block text-base font-semibold tabular-nums">
                    {daysLabel(item.daysUntil)}
                  </span>
                  <span className="text-muted-foreground block text-xs tabular-nums">
                    {formatDate(item.expiresAt)}
                  </span>
                </TableCell>
                <TableCell className="max-w-0">
                  <span className="block truncate font-medium">{item.title}</span>
                  <span className="text-muted-foreground block truncate text-xs">{subject}</span>
                </TableCell>
                <TableCell>
                  <AlarmUrgencyBadge urgency={item.urgency} />
                </TableCell>
                <TableCell className="pr-6 text-right">
                  <Link
                    href={item.href}
                    className="text-muted-foreground hover:text-foreground inline-flex size-8 items-center justify-center rounded-lg"
                    aria-label={`Otvori ${subject}`}
                  >
                    <ArrowUpRight className="size-4" aria-hidden />
                  </Link>
                </TableCell>
              </TableRow>
            );
          })
        )}
      </TableBody>
    </Table>
  );
}
