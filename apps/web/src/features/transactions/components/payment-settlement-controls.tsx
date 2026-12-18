'use client';
import { useRef, useState } from 'react';
import {
  FINANCE_AUDIT_ACTION_LABELS,
  isSharedTreasuryAccountNumber,
  partnerSelectLabel,
  type TransactionDto,
} from '@rental-admin/shared';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { ErrorState } from '@/components/common/error-state';
import { SearchSpinner } from '@/components/common/search-status';
import { InfoHint } from '@/components/common/info-hint';
import { usePartners } from '@/features/partners/hooks/use-partners';
import { useSuppliers } from '@/features/suppliers/hooks/use-suppliers';
import {
  useAllocationPlan,
  useConfirmAllocationPlan,
  useLinkCounterparty,
  usePaymentAllocations,
  useReverseAllocation,
  useReverseAllocations,
  useRoundPaymentToInvoice,
} from '../hooks/use-payment-settlement';
import { formatDate, formatEuro, formatMoney } from '@/lib/format';

export type PaymentSettlementSection = 'counterparty' | 'links' | 'auto';

/**
 * One part of a payment's settlement: its counterparty, its existing links (with undo and
 * history), or the automatic plan by age. The payment panel shows each under its own step.
 */
export function PaymentSettlementControls({
  transaction,
  onUpdated,
  section,
}: {
  transaction: TransactionDto;
  onUpdated: (transaction: TransactionDto) => void;
  section: PaymentSettlementSection;
}) {
  const [isChangingParty, setIsChangingParty] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(
    transaction.type === 'INCOME' ? (transaction.partnerId ?? '') : (transaction.supplierId ?? ''),
  );
  const [remember, setRemember] = useState(false);
  const [ignoreReference, setIgnoreReference] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonMissing, setReasonMissing] = useState(false);
  const reasonRef = useRef<HTMLInputElement>(null);
  /** Undo needs a reason; without one, point at the field instead of a silently grey button. */
  const withReason = (work: () => void) => {
    if (reason.trim().length < 3) {
      setReasonMissing(true);
      reasonRef.current?.focus();
      return;
    }

    setReasonMissing(false);
    work();
  };
  const partners = usePartners({
    page: 1,
    limit: 100,
    sortBy: 'type',
    sortOrder: 'asc',
    ...(search ? { search } : {}),
  });
  const suppliers = useSuppliers({
    page: 1,
    limit: 100,
    sortBy: 'name',
    sortOrder: 'asc',
    ...(search ? { search } : {}),
  });
  const link = useLinkCounterparty();
  const preview = useAllocationPlan();
  const confirm = useConfirmAllocationPlan();
  const reverse = useReverseAllocation();
  const reverseMany = useReverseAllocations();
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const roundToInvoice = useRoundPaymentToInvoice();
  const history = usePaymentAllocations(transaction.id);
  const isIncome = transaction.type === 'INCOME';
  // VAT payments have no customer or supplier; they are linked to a VAT return below.
  const isVat = transaction.category === 'VAT';
  const linkedId = isIncome ? transaction.partnerId : transaction.supplierId;
  const statementAccount = transaction.note?.match(/(?:^| · )Račun ([^·]+)/)?.[1]?.trim() ?? null;
  const canRememberAccount =
    statementAccount !== null && !isSharedTreasuryAccountNumber(statementAccount);
  const busy =
    link.isPending ||
    preview.isPending ||
    confirm.isPending ||
    reverse.isPending ||
    reverseMany.isPending ||
    roundToInvoice.isPending;
  const options = isIncome
    ? (partners.data?.partners ?? []).map((row) => ({ id: row.id, name: partnerSelectLabel(row) }))
    : (suppliers.data?.suppliers ?? []).map((row) => ({ id: row.id, name: row.name }));
  const optionsQuery = isIncome ? partners : suppliers;
  const plan = preview.data;
  // Only ticks of links that still exist count (a link undone elsewhere drops out).
  const selectedRows = (history.data?.allocations ?? []).filter((row) =>
    checkedIds.includes(row.id),
  );
  const change = async (work: () => Promise<TransactionDto>) => {
    try {
      const updated = await work();
      preview.reset();
      onUpdated(updated);
    } catch {
      /* Mutation renders error. */
    }
  };
  return (
    <div className="space-y-3">
      {section === 'counterparty' && (transaction.sourceType === 'OPENING_BALANCE' || isVat) ? (
        <p className="text-muted-foreground text-sm">
          {isVat ? 'PDV uplata nema kupca ni dobavljača.' : 'Stranka je data početnim stanjem.'}
        </p>
      ) : null}
      {section === 'counterparty' &&
      transaction.sourceType !== 'OPENING_BALANCE' &&
      !isVat &&
      linkedId &&
      !isChangingParty ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate font-medium">
              {isIncome ? transaction.partner : transaction.supplier}
            </p>
            <p className="text-muted-foreground text-xs">
              {isIncome ? 'Kupac' : 'Dobavljač'} ove {isIncome ? 'uplate' : 'isplate'}
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="border-primary/40 bg-primary/10 text-primary hover:bg-primary/20 hover:text-primary"
            disabled={busy || transaction.allocationCount > 0}
            title={
              transaction.allocationCount > 0
                ? 'Stranka se menja tek kad se ponište povezani računi.'
                : undefined
            }
            onClick={() => setIsChangingParty(true)}
          >
            Promeni
          </Button>
        </div>
      ) : null}
      {section === 'counterparty' &&
      transaction.sourceType !== 'OPENING_BALANCE' &&
      !isVat &&
      (!linkedId || isChangingParty) ? (
        <div className="space-y-3">
          <p className="text-muted-foreground text-xs">
            {linkedId
              ? 'Izaberite drugu stranku.'
              : `${isIncome ? 'Kupac' : 'Dobavljač'} nije prepoznat. Izaberite ga da bi se videli njegovi računi.`}
          </p>
          <div className="relative">
            <Input
              aria-label="Pretraga stranke"
              className="pr-9"
              placeholder={isIncome ? 'Pretraži kupce' : 'Pretraži dobavljače'}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              disabled={busy}
            />
            <SearchSpinner active={optionsQuery.isFetching} />
          </div>
          {optionsQuery.isError ? (
            <ErrorState
              error={optionsQuery.error}
              title="Stranke nisu učitane"
              onRetry={() => void optionsQuery.refetch()}
            />
          ) : (
            <select
              aria-label="Stranka uplate"
              className="border-input h-9 w-full rounded-md border bg-background px-2 text-sm"
              value={selectedId}
              onChange={(event) => setSelectedId(event.target.value)}
              disabled={busy || optionsQuery.isPending}
            >
              <option value="">
                {optionsQuery.isPending ? 'Učitavanje…' : 'Izaberite stranku'}
              </option>
              {linkedId && !options.some((row) => row.id === linkedId) ? (
                <option value={linkedId}>
                  {isIncome ? transaction.partner : transaction.supplier}
                </option>
              ) : null}
              {options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
          )}
          {!optionsQuery.isFetching && !optionsQuery.isError && !options.length ? (
            <p className="text-sm text-muted-foreground">Nema rezultata pretrage.</p>
          ) : null}
          {canRememberAccount ? (
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={remember}
                  onCheckedChange={(value) => setRemember(value === true)}
                  disabled={busy}
                />
                Zapamti bankovni račun za sledeći izvod
              </label>
              <InfoHint label="Šta znači zapamti bankovni račun">
                <p className="font-medium">Sledeći put se stranka prepoznaje sama.</p>
                <p>
                  Broj računa sa ove stavke izvoda čuva se na kartici izabrane stranke. Kada naredni
                  izvod ima isti račun, stranka se prepoznaje po računu (ne po nazivu), stavka je
                  odmah „Spremno“ i predlažu se njeni otvoreni računi.
                </p>
                <p className="text-muted-foreground">
                  Čekirajte samo kada ste sigurni da je stranka tačna. Jedan račun pripada samo
                  jednoj stranci; zajednički račun Trezora se ne pamti.
                </p>
              </InfoHint>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={
                !selectedId || busy || (transaction.allocationCount > 0 && selectedId !== linkedId)
              }
              onClick={() =>
                void change(async () => {
                  const updated = await link.mutateAsync({
                    id: transaction.id,
                    body: {
                      partyType: isIncome ? 'PARTNER' : 'SUPPLIER',
                      partyId: selectedId,
                      rememberAccount: remember,
                    },
                  });
                  setIsChangingParty(false);
                  return updated;
                })
              }
            >
              Sačuvaj stranku
            </Button>
            {isChangingParty ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => setIsChangingParty(false)}
              >
                Odustani
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
      {section !== 'auto' ? null : isVat ? (
        <p className="text-muted-foreground text-sm">
          PDV uplata se povezuje sa PDV prijavom za mesec: uplata sa prijavom „za uplatu“, povraćaj
          sa prijavom „za povraćaj“.
        </p>
      ) : transaction.currency !== 'RSD' ? (
        <p className="text-sm text-muted-foreground">
          Uplata u EUR se povezuje ručno sa fakturom u EUR; automatski raspored važi samo za dinare.
        </p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {linkedId ? (
              <>
                Do {formatMoney(transaction.unallocatedAmount)} na najstarije otvorene račune
                stranke <strong>{isIncome ? transaction.partner : transaction.supplier}</strong>.
                Višak ostaje za kasnije.
              </>
            ) : (
              <>Prvo izaberite stranku u koraku 1.</>
            )}
          </p>
          {transaction.note?.includes('Poziv ') ? (
            <label className="flex items-start gap-2 text-sm">
              <Checkbox
                checked={ignoreReference}
                disabled={busy}
                onCheckedChange={(value) => {
                  setIgnoreReference(value === true);
                  preview.reset();
                }}
              />
              Potvrđujem raspoređivanje po starosti bez obzira na poziv na broj
            </label>
          ) : null}
          <Button
            variant="outline"
            disabled={!linkedId || transaction.unallocatedAmount <= 0.005 || busy}
            onClick={() => {
              preview.reset();
              preview.mutate({ id: transaction.id, body: { ignoreReference } });
            }}
          >
            {preview.isPending
              ? 'Priprema…'
              : linkedId
                ? 'Predloži raspored'
                : 'Prvo povežite stranku'}
          </Button>
          {plan ? (
            <div className="space-y-3 rounded-md bg-muted p-3">
              {plan.allocations.length ? (
                plan.allocations.map((row) => (
                  <div
                    key={`${row.targetType}:${row.targetId}`}
                    className="flex justify-between gap-3 text-sm"
                  >
                    <span>
                      {row.label} · {formatDate(row.issuedAt)}
                      <span className="block text-muted-foreground">
                        Ostaje na računu:{' '}
                        {formatMoney(Math.max(0, row.remainingAmount - row.amount))}
                      </span>
                    </span>
                    <strong>{formatMoney(row.amount)}</strong>
                  </div>
                ))
              ) : (
                <p className="text-sm">
                  Nema odgovarajućih dugovanja.{' '}
                  {plan.reference && !plan.ignoreReference
                    ? 'Proverite poziv na broj ili izričito odobrite raspored po starosti.'
                    : 'Iznos ostaje neraspoređen.'}
                </p>
              )}
              <p className="text-sm">
                Ukupno za raspoređivanje: {formatMoney(plan.allocatedAmount)} · Neraspoređeno:{' '}
                {formatMoney(plan.remainingAmount)}
              </p>
              <Button
                disabled={busy || !plan.allocations.length}
                onClick={() =>
                  void change(() =>
                    confirm.mutateAsync({
                      id: transaction.id,
                      body: { ignoreReference: plan.ignoreReference, token: plan.token },
                    }),
                  )
                }
              >
                {confirm.isPending ? 'Čuvanje…' : 'Potvrdi ovaj raspored'}
              </Button>
            </div>
          ) : null}
        </div>
      )}
      {section === 'links' ? (
        <div className="space-y-3">
          {history.isPending ? (
            <p className="text-sm">Učitavanje…</p>
          ) : history.isError ? (
            <ErrorState
              error={history.error}
              title="Povezivanja nisu učitana"
              onRetry={() => void history.refetch()}
            />
          ) : (
            <>
              {!history.data.allocations.length ? (
                <p className="text-muted-foreground text-sm">
                  Još nije povezana ni sa jednim računom.
                </p>
              ) : (
                <>
                  <div className="space-y-1">
                    <Input
                      ref={reasonRef}
                      id={`allocation-reason-${transaction.id}`}
                      aria-label="Razlog poništavanja povezivanja"
                      aria-invalid={reasonMissing}
                      value={reason}
                      onChange={(event) => {
                        setReason(event.target.value);
                        if (event.target.value.trim().length >= 3) setReasonMissing(false);
                      }}
                      disabled={busy}
                      placeholder="Razlog poništavanja, npr. pogrešan račun"
                    />
                    {reasonMissing ? (
                      <p className="text-destructive text-xs">
                        Upišite razlog (najmanje 3 slova), pa ponovo kliknite „Poništi“.
                      </p>
                    ) : null}
                  </div>
                  {history.data.allocations.length > 1 ? (
                    <div className="bg-muted/40 flex flex-wrap items-center justify-between gap-3 rounded-md px-3 py-2 text-sm">
                      <label className="flex items-center gap-2">
                        <Checkbox
                          checked={
                            selectedRows.length === history.data.allocations.length
                              ? true
                              : selectedRows.length > 0
                                ? 'indeterminate'
                                : false
                          }
                          disabled={busy}
                          onCheckedChange={(checked) =>
                            setCheckedIds(
                              checked === true ? history.data.allocations.map((row) => row.id) : [],
                            )
                          }
                        />
                        Izaberi sve ({history.data.allocations.length})
                      </label>
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={busy || selectedRows.length === 0}
                        onClick={() =>
                          withReason(
                            () =>
                              void change(async () => {
                                const updated = await reverseMany.mutateAsync({
                                  id: transaction.id,
                                  allocationIds: selectedRows.map((row) => row.id),
                                  reason,
                                });
                                setCheckedIds([]);
                                return updated;
                              }),
                          )
                        }
                      >
                        {reverseMany.isPending
                          ? 'Poništavam…'
                          : `Poništi izabrana (${selectedRows.length})`}
                      </Button>
                    </div>
                  ) : null}
                  {history.data.allocations.map((row) => (
                    <div
                      key={row.id}
                      className="bg-muted/30 flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm"
                    >
                      {history.data.allocations.length > 1 ? (
                        <Checkbox
                          aria-label={`Izaberi povezivanje ${row.label}`}
                          checked={checkedIds.includes(row.id)}
                          disabled={busy}
                          onCheckedChange={(checked) =>
                            setCheckedIds((current) =>
                              checked === true
                                ? [...current, row.id]
                                : current.filter((id) => id !== row.id),
                            )
                          }
                        />
                      ) : null}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{row.label}</span>
                        <span className="text-muted-foreground tabular-nums">
                          {formatMoney(row.amount)}
                        </span>
                        {row.currencyAmount != null ? ` (${formatEuro(row.currencyAmount)})` : ''}
                        {row.exchangeDifference ? (
                          <span className="text-muted-foreground block text-xs">
                            Kursna razlika: {formatMoney(row.exchangeDifference)}
                          </span>
                        ) : null}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        className="border-destructive/40 bg-destructive/10 text-destructive hover:bg-destructive/20 hover:text-destructive"
                        disabled={busy}
                        onClick={() =>
                          withReason(
                            () =>
                              void change(() =>
                                reverse.mutateAsync({
                                  id: transaction.id,
                                  allocationId: row.id,
                                  reason,
                                }),
                              ),
                          )
                        }
                      >
                        Poništi
                      </Button>
                    </div>
                  ))}
                </>
              )}
              {history.data.rounding ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-muted p-3 text-sm">
                  <span>
                    Ostalo je {formatMoney(history.data.rounding.amount)} zbog zaokruživanja. Dodaj
                    razliku na fakturu {history.data.rounding.label} da bude zatvorena u celosti.
                  </span>
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() => void change(() => roundToInvoice.mutateAsync(transaction.id))}
                  >
                    {roundToInvoice.isPending ? 'Čuvanje…' : 'Zaokruži'}
                  </Button>
                </div>
              ) : null}
              {history.data.history.length ? (
                <details className="text-sm">
                  <summary className="cursor-pointer">Istorija promena</summary>
                  <ul className="mt-2 space-y-2">
                    {history.data.history.map((event) => (
                      <li key={event.id}>
                        {FINANCE_AUDIT_ACTION_LABELS[event.action] ?? event.action} ·{' '}
                        {event.actor ?? 'Sistem'} ·{' '}
                        {new Date(event.createdAt).toLocaleString('sr-RS')}
                        {event.reason ? ` · ${event.reason}` : ''}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
