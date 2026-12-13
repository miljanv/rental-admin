'use client';

import {
  RECEIVABLE_AGING_BUCKET_LABELS,
  RECEIVABLE_AGING_BUCKETS,
  type ReceivableAgingBucket,
} from '@rental-admin/shared';
import { CalendarClock } from 'lucide-react';
import Link from 'next/link';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useReceivablesAging } from '@/features/transactions/hooks/use-receivables-aging';
import { formatDate, formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';

const OVERDUE_BUCKETS = new Set<ReceivableAgingBucket>([
  'DAYS_1_30',
  'DAYS_31_60',
  'DAYS_61_90',
  'OVER_90',
]);

const amountCell = (bucket: ReceivableAgingBucket, amount: number) => (
  <TableCell
    key={bucket}
    className={cn(
      'text-right tabular-nums',
      amount === 0 && 'text-muted-foreground',
      amount > 0 && OVERDUE_BUCKETS.has(bucket) && 'text-destructive',
    )}
  >
    {amount === 0 ? '—' : formatMoney(amount)}
  </TableCell>
);

/** 1 faktura, 2–4 fakture, 5 faktura; 12–14 take „faktura”. */
const invoiceWord = (count: number): string => {
  const lastTwo = count % 100;
  const last = count % 10;

  return last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14) ? 'fakture' : 'faktura';
};

export function ReceivablesAgingCard() {
  const query = useReceivablesAging();
  const aging = query.data;

  return (
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CalendarClock className="size-5" aria-hidden />
          Dospela potraživanja
        </CardTitle>
        <CardDescription>
          Otvorene fakture kupaca po broju dana posle roka plaćanja
          {aging ? `, na dan ${formatDate(aging.asOf)}` : ''}. Uplata zatvara fakturu tek kada se
          rasknjiži na nju. Početna stanja nemaju rok.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {query.isPending ? (
          <p className="text-muted-foreground text-sm">Učitavanje potraživanja…</p>
        ) : query.isError ? (
          <p className="text-destructive text-sm">Pregled potraživanja trenutno nije dostupan.</p>
        ) : !aging || aging.rows.length === 0 ? (
          <p className="text-muted-foreground text-sm">Nema otvorenih faktura kupaca.</p>
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Kupac</TableHead>
                  {RECEIVABLE_AGING_BUCKETS.map((bucket) => (
                    <TableHead key={bucket} className="text-right whitespace-nowrap">
                      {RECEIVABLE_AGING_BUCKET_LABELS[bucket]}
                    </TableHead>
                  ))}
                  <TableHead className="text-right">Ukupno</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {aging.rows.map((row) => (
                  <TableRow key={row.counterpartyKey}>
                    <TableCell className="max-w-[240px]">
                      {row.counterpartyId ? (
                        <Link
                          href={`/partners/${row.counterpartyId}`}
                          className="font-medium hover:underline"
                        >
                          {row.counterparty}
                        </Link>
                      ) : (
                        <span className="font-medium">{row.counterparty}</span>
                      )}
                      <span className="text-muted-foreground block text-xs">
                        {row.openItemCount} {invoiceWord(row.openItemCount)}
                        {row.maxDaysOverdue > 0
                          ? ` · najstarija kasni ${row.maxDaysOverdue} ${row.maxDaysOverdue === 1 ? 'dan' : 'dana'}`
                          : ''}
                      </span>
                    </TableCell>
                    {RECEIVABLE_AGING_BUCKETS.map((bucket) =>
                      amountCell(bucket, row.amounts[bucket]),
                    )}
                    <TableCell className="text-right font-medium tabular-nums">
                      {formatMoney(row.total)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell className="font-medium">Ukupno</TableCell>
                  {RECEIVABLE_AGING_BUCKETS.map((bucket) =>
                    amountCell(bucket, aging.totals[bucket]),
                  )}
                  <TableCell className="text-right font-semibold tabular-nums">
                    {formatMoney(aging.total)}
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
