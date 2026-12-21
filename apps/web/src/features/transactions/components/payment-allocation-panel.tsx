'use client';

import {
  SETTLEMENT_TARGET_TYPE_LABELS,
  toDinars,
  type PaymentAllocationWriteRequest,
  type SettlementTargetDto,
  type TransactionDto,
} from '@rental-admin/shared';
import { Check, Link2 } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState } from '@/components/common/error-state';
import { SearchSpinner } from '@/components/common/search-status';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PaymentSettlementControls } from './payment-settlement-controls';
import { StatementLinkBadge } from './statements-table';
import { useCreatePaymentAllocation } from '@/features/transactions/hooks/use-create-payment-allocation';
import { useSettlementTargets } from '@/features/transactions/hooks/use-settlement-targets';
import { formatDate, formatEuro, formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';

interface PaymentAllocationPanelProps {
  transaction: TransactionDto;
  onDone: () => void;
  /** `sheet`: inside the payment side panel; `card` (default): inline on a page. */
  variant?: 'card' | 'sheet';
  /** Called with the payment after every change, so the list behind can follow. */
  onUpdated?: (transaction: TransactionDto) => void;
}

const SEARCH_DEBOUNCE_MS = 250;
const AMOUNT_SEARCH = /^\d[\d.,\s]*(rsd|din\.?)?$/iu;

const normalizeSearchText = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('sr-Latn');

export function PaymentAllocationPanel({
  transaction: initialTransaction,
  onDone,
  variant = 'card',
  onUpdated,
}: PaymentAllocationPanelProps) {
  const [transaction, setTransaction] = useState(initialTransaction);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedTarget, setSelectedTarget] = useState<SettlementTargetDto | null>(null);
  const [amountOverride, setAmount] = useState<string | null>(null);
  const [note, setNote] = useState('');

  useEffect(() => {
    const timeout = setTimeout(() => setDebouncedSearch(search.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timeout);
  }, [search]);

  const targetsQuery = useSettlementTargets(
    {
      transactionId: transaction.id,
      ...(debouncedSearch ? { search: debouncedSearch } : {}),
      limit: 40,
    },
    Boolean(transaction.id),
  );
  const mutation = useCreatePaymentAllocation();
  const isSearchDebouncing = search.trim() !== debouncedSearch;
  const visibleTargets = useMemo(() => {
    const targets = targetsQuery.data?.targets ?? [];
    const normalizedSearch = normalizeSearchText(search.trim());
    // An amount ("12.000,00") is matched by the API against the invoice totals.
    if (!normalizedSearch || AMOUNT_SEARCH.test(search.trim())) return targets;

    return targets.filter((target) =>
      normalizeSearchText(`${target.counterparty} ${target.label}`).includes(normalizedSearch),
    );
  }, [search, targetsQuery.data?.targets]);
  const counterpartyName =
    transaction.type === 'EXPENSE'
      ? transaction.supplierId
        ? transaction.supplier
        : null
      : transaction.partnerId
        ? transaction.partner
        : null;
  const isForeign = transaction.currency !== 'RSD';
  const freeCurrency = transaction.unallocatedCurrencyAmount ?? 0;
  const suggested = selectedTarget
    ? isForeign
      ? Math.min(freeCurrency, selectedTarget.currencyRemainingAmount ?? 0)
      : Math.min(transaction.unallocatedAmount, selectedTarget.remainingAmount)
    : 0;
  const amount =
    amountOverride ??
    (selectedTarget ? String(Math.max(0, Math.round(suggested * 100) / 100)) : '');
  const typedAmount = Number(amount);

  // Mirrors the API: the invoice closes at its own rate, the payment counts at its rate.
  const foreignPreview =
    isForeign && selectedTarget && typedAmount > 0
      ? (() => {
          const coversInvoice =
            Math.abs(typedAmount - (selectedTarget.currencyRemainingAmount ?? 0)) < 0.005;
          const usesPayment = Math.abs(typedAmount - freeCurrency) < 0.005;
          const invoiceSide = coversInvoice
            ? selectedTarget.remainingAmount
            : toDinars(typedAmount, selectedTarget.exchangeRate ?? 0);
          const paymentSide = usesPayment
            ? transaction.unallocatedAmount
            : toDinars(typedAmount, transaction.exchangeRate ?? 0);

          return {
            invoiceSide,
            paymentSide,
            difference: Math.round((paymentSide - invoiceSide) * 100) / 100,
          };
        })()
      : null;

  const canSubmit = Boolean(selectedTarget) && typedAmount > 0 && !mutation.isPending;

  const submit = async () => {
    if (!selectedTarget) {
      return;
    }

    const body: PaymentAllocationWriteRequest = foreignPreview
      ? {
          targetType: selectedTarget.targetType,
          targetId: selectedTarget.targetId,
          amount: foreignPreview.invoiceSide,
          currencyAmount: typedAmount,
          note,
        }
      : {
          targetType: selectedTarget.targetType,
          targetId: selectedTarget.targetId,
          amount: typedAmount,
          note,
        };

    try {
      const result = await mutation.mutateAsync({ transactionId: transaction.id, body });
      refresh(result.transaction);
    } catch {
      // Toast is handled by the mutation.
    }
  };

  const isIncome = transaction.type === 'INCOME';
  const total = isForeign ? (transaction.currencyAmount ?? 0) : transaction.amount;
  const linked = isForeign
    ? total - freeCurrency
    : transaction.amount - transaction.unallocatedAmount;
  const progress = total > 0 ? Math.min(100, Math.max(0, (linked / total) * 100)) : 0;
  const hasRemainder = isForeign ? freeCurrency > 0.005 : transaction.unallocatedAmount > 0.005;
  const money = (value: number | null | undefined) =>
    isForeign ? formatEuro(value ?? 0) : formatMoney(value ?? 0);
  const refresh = (updated: TransactionDto) => {
    setTransaction(updated);
    setSelectedTarget(null);
    setAmount(null);
    onUpdated?.(updated);
  };

  const content = (
    <div className="space-y-5">
      <div className="space-y-3 rounded-xl border p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p
              className={cn(
                'text-2xl font-semibold tabular-nums',
                isIncome
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-rose-700 dark:text-rose-400',
              )}
            >
              {isIncome ? '+' : '−'} {money(total)}
            </p>
            <p className="text-muted-foreground text-sm">
              {isIncome ? 'Uplata' : 'Isplata'} · {formatDate(transaction.occurredAt)}
              {transaction.statementNumber ? ` · izvod ${transaction.statementNumber}` : ''}
              {isForeign
                ? ` · ${formatMoney(transaction.amount)} po kursu ${transaction.exchangeRate}`
                : ''}
            </p>
          </div>
          <StatementLinkBadge transaction={transaction} />
        </div>
        {transaction.note ? (
          <p className="text-muted-foreground text-xs wrap-break-word">{transaction.note}</p>
        ) : null}
        <div className="space-y-1">
          <div className="bg-muted h-2 overflow-hidden rounded-full">
            <div
              className={cn(
                'h-full rounded-full transition-all',
                progress >= 99.99 ? 'bg-emerald-500' : 'bg-amber-500',
              )}
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="text-muted-foreground flex justify-between text-xs tabular-nums">
            <span>Povezano {money(linked)}</span>
            <span>
              {hasRemainder
                ? `Ostalo ${money(isForeign ? freeCurrency : transaction.unallocatedAmount)}`
                : 'Sve povezano'}
            </span>
          </p>
        </div>
      </div>

      <PanelStep number={1} title={isIncome ? 'Kupac' : 'Dobavljač'}>
        <PaymentSettlementControls
          transaction={transaction}
          section="counterparty"
          onUpdated={refresh}
        />
      </PanelStep>

      <PanelStep number={2} title="Povezani računi">
        <PaymentSettlementControls transaction={transaction} section="links" onUpdated={refresh} />
      </PanelStep>

      {hasRemainder ? (
        <PanelStep number={3} title="Poveži sa računom">
          <div className="space-y-3">
            <div className="relative">
              <Input
                id="settlement-search"
                aria-label="Pretraga otvorenih računa"
                value={search}
                className="pr-9"
                onChange={(event) => {
                  setSearch(event.target.value);
                  setSelectedTarget(null);
                  setAmount(null);
                }}
                placeholder={
                  transaction.type === 'EXPENSE'
                    ? 'Pretraži: dobavljač, broj računa, opis ili iznos'
                    : 'Pretraži: kupac, RN, relacija ili iznos'
                }
              />
              <SearchSpinner active={targetsQuery.isFetching || isSearchDebouncing} />
            </div>

            {targetsQuery.isError ? (
              <ErrorState
                error={targetsQuery.error}
                title="Računi nisu učitani"
                onRetry={() => void targetsQuery.refetch()}
              />
            ) : (
              <div className="max-h-72 space-y-1.5 overflow-y-auto">
                {visibleTargets.map((target) => {
                  const targetKey = `${target.targetType}:${target.targetId}`;
                  const isSelected =
                    selectedTarget !== null &&
                    targetKey === `${selectedTarget.targetType}:${selectedTarget.targetId}`;

                  return (
                    <button
                      key={targetKey}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => {
                        setSelectedTarget(target);
                        setAmount(null);
                      }}
                      className={cn(
                        'focus-visible:ring-ring/50 flex w-full items-center gap-3 rounded-lg border p-3 text-left transition-colors outline-none focus-visible:ring-3',
                        isSelected ? 'border-primary bg-primary/5' : 'hover:bg-muted/60',
                      )}
                    >
                      <span
                        className={cn(
                          'flex size-5 shrink-0 items-center justify-center rounded-full border',
                          isSelected
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-muted-foreground/40',
                        )}
                      >
                        {isSelected ? <Check className="size-3.5" aria-hidden /> : null}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                          <span className="truncate">{target.label}</span>
                          {target.recommended ? <Badge variant="secondary">Predlog</Badge> : null}
                        </span>
                        <span className="text-muted-foreground block truncate text-xs">
                          {SETTLEMENT_TARGET_TYPE_LABELS[target.targetType]} · {target.counterparty}{' '}
                          · {formatDate(target.issuedAt)}
                        </span>
                      </span>
                      <span className="shrink-0 text-right text-sm font-semibold tabular-nums">
                        {target.currency !== 'RSD'
                          ? formatEuro(target.currencyRemainingAmount)
                          : formatMoney(target.remainingAmount)}
                        <span className="text-muted-foreground block text-[11px] font-normal">
                          otvoreno
                        </span>
                      </span>
                    </button>
                  );
                })}
                {targetsQuery.isPending ? (
                  <p className="text-muted-foreground p-3 text-sm">Učitavanje otvorenih računa…</p>
                ) : visibleTargets.length === 0 &&
                  !isSearchDebouncing &&
                  !targetsQuery.isFetching ? (
                  <div className="text-muted-foreground space-y-1 rounded-lg border border-dashed p-4 text-center text-sm">
                    <p>Nema otvorenih računa{search ? ' za ovu pretragu' : ''}.</p>
                    {/* Only this party's invoices are listed, so a search for another name finds
                        nothing until the party in step 1 is changed. */}
                    {counterpartyName ? (
                      <p className="text-xs">
                        Prikazuju se samo računi{' '}
                        {transaction.type === 'EXPENSE' ? 'dobavljača' : 'kupca'}{' '}
                        <span className="text-foreground font-medium">{counterpartyName}</span>. Ako
                        je račun kod drugog, kliknite „Promeni” u koraku 1.
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            )}

            {selectedTarget ? (
              <div className="bg-muted/40 space-y-3 rounded-lg border p-3">
                <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
                  <div className="space-y-1.5">
                    <Label htmlFor="settlement-note" className="text-xs">
                      Napomena (opciono)
                    </Label>
                    <Input
                      id="settlement-note"
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="settlement-amount" className="text-xs">
                      {isForeign ? 'Iznos (EUR)' : 'Iznos'}
                    </Label>
                    <Input
                      id="settlement-amount"
                      type="number"
                      step="0.01"
                      inputMode="decimal"
                      value={amount}
                      onChange={(event) => setAmount(event.target.value)}
                    />
                  </div>
                </div>
                {foreignPreview ? (
                  <p className="text-muted-foreground text-xs">
                    Faktura se zatvara za {formatMoney(foreignPreview.invoiceSide)} (kurs fakture),
                    uplata vredi {formatMoney(foreignPreview.paymentSide)} (kurs uplate).{' '}
                    <span
                      className={cn(
                        'font-medium',
                        foreignPreview.difference < 0 && 'text-rose-700 dark:text-rose-300',
                        foreignPreview.difference > 0 && 'text-emerald-700 dark:text-emerald-300',
                      )}
                    >
                      {foreignPreview.difference === 0
                        ? 'Nema kursne razlike.'
                        : `${foreignPreview.difference > 0 ? 'Pozitivna' : 'Negativna'} kursna razlika: ${formatMoney(foreignPreview.difference)}.`}
                    </span>
                  </p>
                ) : null}
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={mutation.isPending}
                    onClick={() => {
                      setSelectedTarget(null);
                      setAmount(null);
                    }}
                  >
                    Odustani
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void submit()}
                    disabled={!canSubmit}
                  >
                    <Link2 className="size-4" aria-hidden />
                    {mutation.isPending ? 'Čuvanje…' : `Poveži ${money(typedAmount)}`}
                  </Button>
                </div>
              </div>
            ) : null}

            <details className="group rounded-lg border">
              <summary className="cursor-pointer list-none px-3 py-2 text-sm font-medium">
                <span className="text-muted-foreground mr-1 inline-block transition-transform group-open:rotate-90">
                  ›
                </span>
                Ili rasporedi automatski po najstarijim računima
              </summary>
              <div className="border-t p-3">
                <PaymentSettlementControls
                  transaction={transaction}
                  section="auto"
                  onUpdated={refresh}
                />
              </div>
            </details>
          </div>
        </PanelStep>
      ) : null}
    </div>
  );

  if (variant === 'sheet') {
    return content;
  }

  return (
    <Card className="mb-6 shadow-none">
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle className="flex items-center gap-2">
          <Link2 className="size-4" aria-hidden />
          Povezivanje uplate
        </CardTitle>
        <Button type="button" variant="outline" size="sm" onClick={onDone}>
          Zatvori
        </Button>
      </CardHeader>
      <CardContent>{content}</CardContent>
    </Card>
  );
}

/** A numbered part of the payment panel. */
function PanelStep({
  number,
  title,
  children,
}: {
  number: number;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <span className="bg-primary text-primary-foreground flex size-6 items-center justify-center rounded-full text-xs">
          {number}
        </span>
        {title}
      </h3>
      <div className="pl-8">{children}</div>
    </section>
  );
}
