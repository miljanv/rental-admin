'use client';

import {
  SETTLEMENT_TARGET_TYPE_LABELS,
  type DashboardOpenItemDto,
  type DashboardOpenItemsDto,
} from '@rental-admin/shared';
import { ArrowLeft, type LucideIcon } from 'lucide-react';
import Link from 'next/link';

import { Button } from '@/components/ui/button';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
  DashboardMoreButton,
  RankRow,
  ROW_INTERACTION,
  type DashboardTone,
} from '@/features/dashboard/components/dashboard-kit';
import { formatDate, formatMoney } from '@/lib/format';

export type FinanceTone = 'income' | 'expense';

const TONE: Record<FinanceTone, DashboardTone> = { income: 'primary', expense: 'destructive' };

/** Which counterparty's open items the dialog shows; `null` key is the list of all of them. */
export interface FinanceDialogState {
  open: boolean;
  selectedKey: string | null;
}

export const CLOSED_FINANCE_DIALOG: FinanceDialogState = { open: false, selectedKey: null };

function openItemLabel(count: number): string {
  const lastTwoDigits = count % 100;
  const lastDigit = count % 10;

  if (lastTwoDigits >= 11 && lastTwoDigits <= 14) return `${count} stavki`;
  if (lastDigit === 1) return `${count} stavka`;
  if (lastDigit >= 2 && lastDigit <= 4) return `${count} stavke`;

  return `${count} stavki`;
}

function openItemHref(item: DashboardOpenItemDto): string | null {
  return item.targetType === 'TRIP_INVOICE' ? `/trips/${item.targetId}` : null;
}

function OpenItemsTable({ items }: { items: DashboardOpenItemDto[] }) {
  return (
    <Table>
      <TableHeader className="bg-popover sticky top-0 z-10">
        <TableRow>
          <TableHead>Dokument</TableHead>
          <TableHead>Datum</TableHead>
          <TableHead className="text-right">Ukupno</TableHead>
          <TableHead className="text-right">Plaćeno</TableHead>
          <TableHead className="text-right">Preostalo</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((item) => {
          const href = openItemHref(item);

          return (
            <TableRow key={`${item.targetType}:${item.targetId}`}>
              <TableCell className="max-w-72">
                {href ? (
                  <Link href={href} className="block truncate font-medium hover:underline">
                    {item.label}
                  </Link>
                ) : (
                  <p className="truncate font-medium">{item.label}</p>
                )}
                <p className="text-muted-foreground text-xs">
                  {SETTLEMENT_TARGET_TYPE_LABELS[item.targetType]}
                </p>
              </TableCell>
              <TableCell>{formatDate(item.issuedAt)}</TableCell>
              <TableCell className="text-right tabular-nums">
                {formatMoney(item.totalAmount)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatMoney(item.allocatedAmount)}
              </TableCell>
              <TableCell className="text-right font-semibold tabular-nums">
                {formatMoney(item.remainingAmount)}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

const counterpartyNoun = (tone: FinanceTone, count: number): string => {
  if (tone === 'expense') return count === 1 ? 'dobavljač' : 'dobavljača';

  return count === 1 ? 'kupac' : 'kupaca';
};

/** "4.826.300,00" and "RSD" apart, so the currency can be set smaller. */
const moneyParts = (value: number): { amount: string; currency: string } => {
  // The formatter separates the currency with a non-breaking space.
  const match = /^(.*)\s(\S+)$/.exec(formatMoney(value));

  return match
    ? { amount: match[1] ?? '', currency: match[2] ?? '' }
    : { amount: formatMoney(value), currency: '' };
};

interface DashboardFinanceKpiProps {
  title: string;
  data: DashboardOpenItemsDto;
  icon: LucideIcon;
  tone: FinanceTone;
  onOpen: () => void;
}

/** The total owed, as one big number. Opens the full list of counterparties. */
export function DashboardFinanceKpi({ title, data, icon, tone, onOpen }: DashboardFinanceKpiProps) {
  const { amount, currency } = moneyParts(data.total);

  return (
    <DashboardCard>
      <DashboardLabel
        icon={icon}
        action={
          <DashboardMoreButton onClick={onOpen} tone={TONE[tone]}>
            Sve stavke
          </DashboardMoreButton>
        }
      >
        {title}
      </DashboardLabel>
      <p
        className="font-heading mt-3 truncate text-3xl font-semibold tracking-[-0.04em] tabular-nums"
        title={formatMoney(data.total)}
      >
        {amount}{' '}
        <span className="text-muted-foreground font-sans text-[13px] font-medium tracking-normal">
          {currency}
        </span>
      </p>
      <p className="text-muted-foreground mt-1 text-[12.5px]">
        {openItemLabel(data.count)} · {data.counterpartyCount}{' '}
        {counterpartyNoun(tone, data.counterpartyCount)}
      </p>
    </DashboardCard>
  );
}

interface DashboardFinanceTopProps {
  title: string;
  moreLabel: string;
  data: DashboardOpenItemsDto;
  icon: LucideIcon;
  tone: FinanceTone;
  /** `null` opens the list of all counterparties. */
  onSelect: (counterpartyKey: string | null) => void;
}

/** The five counterparties with the most open, each with a bar against the largest. */
export function DashboardFinanceTop({
  title,
  moreLabel,
  data,
  icon,
  tone,
  onSelect,
}: DashboardFinanceTopProps) {
  const top = data.items.slice(0, 5);
  const largest = Math.max(...top.map((item) => item.remainingAmount), 0);

  return (
    <DashboardCard>
      <DashboardLabel
        icon={icon}
        action={
          <DashboardMoreButton onClick={() => onSelect(null)} tone={TONE[tone]}>
            {moreLabel}
          </DashboardMoreButton>
        }
      >
        {title}
      </DashboardLabel>
      {top.length === 0 ? (
        <p className="text-muted-foreground py-8 text-center text-sm">Nema otvorenih stavki.</p>
      ) : (
        <ol className="mt-3 space-y-[3px]">
          {top.map((item, index) => (
            <li key={item.counterpartyKey}>
              <button
                type="button"
                onClick={() => onSelect(item.counterpartyKey)}
                className={ROW_INTERACTION}
              >
                <RankRow
                  index={index}
                  share={largest > 0 ? item.remainingAmount / largest : 0}
                  tone={TONE[tone]}
                  value={formatMoney(item.remainingAmount)}
                >
                  {item.counterparty}
                  <span className="text-muted-foreground font-normal">
                    {' '}
                    · {openItemLabel(item.openItemCount)}
                  </span>
                </RankRow>
              </button>
            </li>
          ))}
        </ol>
      )}
    </DashboardCard>
  );
}

interface DashboardFinanceDialogProps {
  title: string;
  modalDescription: string;
  data: DashboardOpenItemsDto;
  tone: FinanceTone;
  state: FinanceDialogState;
  onChange: (state: FinanceDialogState) => void;
}

export function DashboardFinanceDialog({
  title,
  modalDescription,
  data,
  tone,
  state,
  onChange,
}: DashboardFinanceDialogProps) {
  const { open, selectedKey } = state;
  const setOpen = (next: boolean): void => onChange({ open: next, selectedKey });
  const setSelectedKey = (key: string | null): void => onChange({ open, selectedKey: key });
  const selected = selectedKey
    ? (data.items.find((item) => item.counterpartyKey === selectedKey) ?? null)
    : null;
  const counterpartyGenitive =
    tone === 'income' ? (data.counterpartyCount === 1 ? 'kupca' : 'kupaca') : 'dobavljača';

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogHeader>
          {selected ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="-ml-2 w-fit"
                onClick={() => setSelectedKey(null)}
              >
                <ArrowLeft aria-hidden />
                Svi {tone === 'income' ? 'kupci' : 'dobavljači'}
              </Button>
              <DialogTitle>{selected.counterparty}</DialogTitle>
              <DialogDescription>
                Preostalo {formatMoney(selected.remainingAmount)} kroz{' '}
                {openItemLabel(selected.openItemCount)}.
              </DialogDescription>
            </>
          ) : (
            <>
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription>
                {modalDescription} Ukupno {formatMoney(data.total)} kroz {openItemLabel(data.count)}{' '}
                kod {data.counterpartyCount} {counterpartyGenitive}. Kliknite na naziv za
                pojedinačne stavke.
              </DialogDescription>
            </>
          )}
        </DialogHeader>
        <div className="min-h-0 overflow-auto border-t px-4 pb-4">
          {selected ? (
            <OpenItemsTable items={selected.openItems} />
          ) : data.items.length === 0 ? (
            <p className="text-muted-foreground py-14 text-center text-sm">
              Nema otvorenih stavki.
            </p>
          ) : (
            <Table>
              <TableHeader className="bg-popover sticky top-0 z-10">
                <TableRow>
                  <TableHead>Partner / dobavljač</TableHead>
                  <TableHead className="text-right">Otvorene stavke</TableHead>
                  <TableHead>Poslednja faktura</TableHead>
                  <TableHead className="text-right">Ukupno</TableHead>
                  <TableHead className="text-right">Plaćeno</TableHead>
                  <TableHead className="text-right">Preostalo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((item) => (
                  <TableRow key={item.counterpartyKey}>
                    <TableCell className="max-w-48">
                      <button
                        type="button"
                        onClick={() => setSelectedKey(item.counterpartyKey)}
                        className="block max-w-full truncate text-left font-medium hover:underline focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                      >
                        {item.counterparty}
                      </button>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{item.openItemCount}</TableCell>
                    <TableCell>{formatDate(item.latestIssuedAt)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatMoney(item.totalAmount)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatMoney(item.allocatedAmount)}
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      {formatMoney(item.remainingAmount)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
