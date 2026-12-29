'use client';

import {
  SETTLEMENT_TARGET_TYPE_LABELS,
  TRANSACTION_CATEGORY_LABELS,
  TRANSACTION_TYPE_LABELS,
  isSharedTreasuryAccountNumber,
  type BankStatementPreviewResult,
  type BankStatementPreviewStatus,
  type BankStatementXmlImportRequest,
} from '@rental-admin/shared';
import { ArrowRight } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { InfoHint } from '@/components/common/info-hint';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { formatDate, formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';
import { BankStatementCounterpartyField } from './bank-statement-counterparty-field';

type ImportDecision = BankStatementXmlImportRequest['decisions'][number];

const statusLabels: Record<BankStatementPreviewStatus, string> = {
  READY: 'Spremno',
  REVIEW: 'Proveriti naziv',
  PARTIAL: 'Delimično',
  UNALLOCATED: 'Neraspoređeno',
  DUPLICATE: 'Duplikat',
  INVALID: 'Neispravno',
};

const statusVariant = (
  status: BankStatementPreviewStatus,
): 'default' | 'secondary' | 'destructive' | 'outline' => {
  if (status === 'INVALID' || status === 'UNALLOCATED') return 'destructive';
  if (status === 'DUPLICATE') return 'secondary';
  return 'outline';
};

interface BankStatementPreviewSheetProps {
  fileName: string | null;
  preview: BankStatementPreviewResult | null;
  isImporting: boolean;
  decisions: ImportDecision[];
  onOpenChange: (open: boolean) => void;
  onDecisionChange: (decision: ImportDecision) => void;
  onConfirm: () => void;
}

export function BankStatementPreviewSheet({
  fileName,
  preview,
  isImporting,
  decisions,
  onOpenChange,
  onDecisionChange,
  onConfirm,
}: BankStatementPreviewSheetProps) {
  const decisionByRow = new Map(decisions.map((decision) => [decision.rowId, decision]));
  const importable =
    preview?.rows.filter(
      (row) =>
        row.status !== 'DUPLICATE' &&
        row.status !== 'INVALID' &&
        decisionByRow.get(row.id)?.action !== 'SKIP',
    ).length ?? 0;

  const updateDecision = (rowId: string, update: Partial<Omit<ImportDecision, 'rowId'>>): void => {
    const existing = decisionByRow.get(rowId);
    onDecisionChange({
      rowId,
      action: existing?.action ?? 'IMPORT',
      counterpartyId: existing?.counterpartyId,
      rememberAccount: existing?.rememberAccount ?? false,
      allocate: existing?.allocate ?? true,
      ...update,
    });
  };

  return (
    <Sheet open={preview !== null} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="h-[92dvh] max-h-[92dvh] gap-0 data-[side=bottom]:h-[92dvh] sm:max-w-none"
        showCloseButton={!isImporting}
      >
        <SheetHeader className="border-b px-6 py-4">
          <SheetTitle>Pregled izvoda pre uvoza</SheetTitle>
          <SheetDescription>
            {fileName ?? 'Izvod'}
            {preview?.statementNumber ? ` · izvod ${preview.statementNumber}` : ''}.{' '}
            {isImporting
              ? 'Uvoz i knjiženje su u toku. Sačekajte potvrdu; veći izvodi mogu potrajati nekoliko minuta.'
              : 'Pregled prepoznatih stavki i predloženog knjiženja.'}
          </SheetDescription>
        </SheetHeader>

        {preview ? (
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-6">
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {[
                ['Ukupno', preview.summary.total],
                ['Spremno', preview.summary.ready],
                ['Za proveru', preview.summary.review],
                ['Delimično', preview.summary.partial],
                ['Neraspoređeno', preview.summary.unallocated],
                ['Preskače se', preview.summary.duplicates + preview.summary.invalid],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg border bg-card p-3">
                  <p className="text-muted-foreground text-xs">{label}</p>
                  <p className="mt-1 text-xl font-semibold">{value}</p>
                </div>
              ))}
            </div>

            <div className="space-y-3">
              {preview.rows.map((row, index) => {
                const decision = decisionByRow.get(row.id);
                const editable = row.status !== 'DUPLICATE' && row.status !== 'INVALID';
                const included = editable && decision?.action !== 'SKIP';
                const allocate = decision?.allocate !== false;
                const selectedId =
                  decision?.counterpartyId !== undefined
                    ? (decision.counterpartyId ?? '')
                    : (row.counterpartyId ?? '');
                const counterpartyChanged =
                  decision?.counterpartyId !== undefined &&
                  decision.counterpartyId !== row.counterpartyId;
                const canRememberAccount =
                  included &&
                  selectedId.length > 0 &&
                  row.accountNumber !== null &&
                  row.matchMethod !== 'BANK_ACCOUNT' &&
                  !isSharedTreasuryAccountNumber(row.accountNumber);

                return (
                  <section
                    key={`${row.id}:${index}`}
                    aria-label={`Stavka ${index + 1}`}
                    className={cn(
                      'bg-card rounded-lg border',
                      !included && 'opacity-60',
                      row.status === 'UNALLOCATED' && included && 'border-destructive/50',
                    )}
                  >
                    <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3">
                      <label className="flex items-center gap-2 text-sm font-medium">
                        <Checkbox
                          aria-label={`Uvezi stavku ${index + 1}`}
                          checked={included}
                          disabled={!editable || isImporting}
                          onCheckedChange={(checked) =>
                            updateDecision(row.id, {
                              action: checked === true ? 'IMPORT' : 'SKIP',
                            })
                          }
                        />
                        {index + 1}.
                      </label>
                      <Badge variant={statusVariant(row.status)}>{statusLabels[row.status]}</Badge>
                      <span className="text-sm">
                        {row.occurredAt ? formatDate(row.occurredAt) : '—'}
                      </span>
                      <span className="text-muted-foreground text-sm">
                        {TRANSACTION_TYPE_LABELS[row.type]} ·{' '}
                        {TRANSACTION_CATEGORY_LABELS[row.category]}
                      </span>
                      <span
                        className={cn(
                          'ml-auto text-base font-semibold tabular-nums',
                          row.type === 'INCOME'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-700 dark:text-rose-400',
                        )}
                      >
                        {formatMoney(row.amount)}
                      </span>
                    </header>

                    <div className="grid gap-4 p-4 lg:grid-cols-3">
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-muted-foreground text-xs font-medium uppercase">
                          Iz izvoda
                        </p>
                        <p className="font-medium wrap-break-word">
                          {row.payeeName ?? 'Bez naziva'}
                        </p>
                        <p className="text-muted-foreground text-xs">
                          Račun: {row.accountNumber ?? 'nije naveden'}
                        </p>
                        <p className="text-muted-foreground text-xs wrap-break-word">
                          Poziv: {row.reference ?? 'nije naveden'}
                        </p>
                        {row.purpose ? (
                          <p className="text-muted-foreground text-xs wrap-break-word">
                            {row.purpose}
                          </p>
                        ) : null}
                      </div>

                      <div className="min-w-0 space-y-1">
                        <p className="text-muted-foreground flex items-center gap-1 text-xs font-medium uppercase">
                          <ArrowRight className="size-3" aria-hidden />
                          Spaja se sa strankom
                        </p>
                        {editable ? (
                          <BankStatementCounterpartyField
                            row={row}
                            value={selectedId}
                            disabled={!included || isImporting}
                            onChange={(counterpartyId) =>
                              updateDecision(row.id, {
                                counterpartyId: counterpartyId || null,
                                rememberAccount: false,
                              })
                            }
                          />
                        ) : (
                          <p className="font-medium">{row.counterpartyName ?? 'Nije prepoznato'}</p>
                        )}
                        <p className="text-muted-foreground text-xs">{row.matchReason}</p>
                        {canRememberAccount ? (
                          <div className="flex items-center gap-2 pt-1">
                            <label className="flex items-start gap-2 text-xs">
                              <Checkbox
                                checked={decision?.rememberAccount ?? false}
                                disabled={isImporting}
                                onCheckedChange={(checked) =>
                                  updateDecision(row.id, {
                                    counterpartyId: selectedId,
                                    rememberAccount: checked === true,
                                  })
                                }
                              />
                              Zapamti račun za izabranu stranku
                            </label>
                            <InfoHint label="Šta znači zapamti bankovni račun">
                              <p className="font-medium">Sledeći put se stranka prepoznaje sama.</p>
                              <p>
                                Broj računa sa ove stavke izvoda čuva se na kartici izabrane
                                stranke. Kada naredni izvod ima isti račun, stranka se prepoznaje po
                                računu (ne po nazivu), stavka je odmah „Spremno“ i predlažu se njeni
                                otvoreni računi.
                              </p>
                              <p className="text-muted-foreground">
                                Čekirajte samo kada ste sigurni da je stranka tačna. Jedan račun
                                pripada samo jednoj stranci; zajednički račun Trezora se ne pamti.
                              </p>
                            </InfoHint>
                          </div>
                        ) : null}
                      </div>

                      <div className="min-w-0 space-y-1">
                        <p className="text-muted-foreground flex items-center gap-1 text-xs font-medium uppercase">
                          <ArrowRight className="size-3" aria-hidden />
                          Zatvara račune
                        </p>
                        {counterpartyChanged ? (
                          <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
                            Stranka je ručno promenjena. Računi koje zatvara biće ponovo izračunati
                            pri uvozu.
                          </p>
                        ) : row.allocations.length > 0 ? (
                          <ul
                            className={cn(
                              'space-y-1.5',
                              !allocate && 'text-muted-foreground line-through',
                            )}
                          >
                            {row.allocations.map((allocation) => (
                              <li
                                key={`${allocation.targetType}:${allocation.targetId}`}
                                className="bg-muted/40 flex items-start justify-between gap-3 rounded-md px-2 py-1.5 text-xs"
                              >
                                <span className="min-w-0">
                                  <span className="block font-medium wrap-break-word">
                                    {SETTLEMENT_TARGET_TYPE_LABELS[allocation.targetType]} ·{' '}
                                    {allocation.label}
                                  </span>
                                  <span className="text-muted-foreground block">
                                    {allocation.counterparty}
                                  </span>
                                </span>
                                <span className="shrink-0 font-medium tabular-nums">
                                  {formatMoney(allocation.amount)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-muted-foreground text-xs">
                            {row.category === 'TRANSFER'
                              ? 'Prenos se ne povezuje sa računima.'
                              : 'Nema pronađenog otvorenog računa.'}
                          </p>
                        )}
                        {allocate && row.unallocatedAmount > 0.005 ? (
                          <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
                            Ostaje neraspoređeno: {formatMoney(row.unallocatedAmount)}
                          </p>
                        ) : null}
                        {included && row.allocations.length > 0 && !counterpartyChanged ? (
                          <label className="flex items-start gap-2 pt-1 text-xs">
                            <Checkbox
                              checked={!allocate}
                              disabled={isImporting}
                              onCheckedChange={(checked) =>
                                updateDecision(row.id, { allocate: checked !== true })
                              }
                            />
                            Ne zatvaraj ove račune — uvezi kao neraspoređeno, povezaću ručno
                          </label>
                        ) : null}
                      </div>
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        ) : null}

        <SheetFooter className="flex-row justify-end border-t px-6 py-4">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isImporting}>
            Otkaži
          </Button>
          <Button onClick={onConfirm} disabled={isImporting || importable === 0}>
            {isImporting ? 'Uvoz i knjiženje…' : `Nastavi i uvezi (${importable})`}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
