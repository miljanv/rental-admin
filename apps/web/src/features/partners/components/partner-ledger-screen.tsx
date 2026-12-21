'use client';

import {
  defaultFinanceReportRange,
  PARTNER_LEDGER_ENTRY_TYPE_LABELS,
  partnerFullAddress,
  partnerSelectLabel,
  type PartnerLedgerDto,
  type TransactionDto,
} from '@rental-admin/shared';
import { Edit, FileDown, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';

import { DeleteTransactionDialog } from '@/features/transactions/components/delete-transaction-dialog';
import { OpeningBalancePanel } from '@/features/transactions/components/opening-balance-panel';
import { BankAccountsLine } from '@/components/common/bank-accounts-line';
import { DateField } from '@/components/common/date-field';
import { ErrorState } from '@/components/common/error-state';
import { PageHeader } from '@/components/common/page-header';
import { TruncatedList, splitCommaList } from '@/components/common/truncated-list';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { TooltipProvider } from '@/components/ui/tooltip';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useExportPartnerLedger } from '@/features/partners/hooks/use-export-partner-ledger';
import { usePartnerLedger } from '@/features/partners/hooks/use-partner-ledger';
import { formatDate, formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';

interface PartnerLedgerScreenProps {
  partnerId: string;
}

export function PartnerLedgerScreen({ partnerId }: PartnerLedgerScreenProps) {
  return <PartnerLedgerContent partnerId={partnerId} />;
}

interface PartnerLedgerContentProps {
  partnerId: string;
  embedded?: boolean;
}

export function PartnerLedgerContent({ partnerId, embedded = false }: PartnerLedgerContentProps) {
  const defaults = useMemo(() => defaultFinanceReportRange(), []);
  const [from, setFrom] = useState(defaults.from);
  const [to, setTo] = useState(defaults.to);
  const query = usePartnerLedger(partnerId, { from, to });
  const exportLedger = useExportPartnerLedger(partnerId);
  const ledger = query.data;
  const partner = ledger?.partner;

  if (query.isPending) {
    return (
      <div className="space-y-6">
        <div className="space-y-2">
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-4 w-96" />
        </div>
        <Skeleton className="h-36 w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  if (query.isError || !ledger || !partner) {
    return (
      <ErrorState
        error={query.error ?? new Error('Kartica partnera nije pronađena.')}
        title="Kartica partnera nije učitana"
        retryLabel="Pokušaj ponovo"
        retryingLabel="Učitavanje..."
        onRetry={() => void query.refetch()}
        isRetrying={query.isFetching}
      />
    );
  }

  return (
    <div className="space-y-6">
      {embedded ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-xl font-semibold">{partnerSelectLabel(partner)}</h2>
            <p className="text-muted-foreground text-sm">{partnerFullAddress(partner)}</p>
          </div>
          <Button variant="outline" asChild>
            <Link href={`/partners/${partner.id}/edit`}>
              <Edit className="size-4" aria-hidden />
              Izmeni
            </Link>
          </Button>
        </div>
      ) : (
        <PageHeader
          title={partnerSelectLabel(partner)}
          description={partnerFullAddress(partner)}
          actions={
            <Button variant="outline" asChild>
              <Link href={`/partners/${partner.id}/edit`}>
                <Edit className="size-4" aria-hidden />
                Izmeni
              </Link>
            </Button>
          }
        />
      )}

      <BankAccountsLine
        accounts={partner.bankAccounts}
        emptyHint="nije upisan (dodaje se kroz Izmeni)"
      />

      <OpeningBalancePanel party={{ partyType: 'PARTNER', partyId: partnerId }} />

      <Card className="shadow-none">
        <CardHeader>
          <CardTitle>Kartica kupca</CardTitle>
          <CardDescription>
            Zaduženja iz faktura i razduženja iz uplata, izvoda i keša.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="space-y-1.5 sm:w-40">
              <Label htmlFor="ledger-from" className="text-xs">
                Od
              </Label>
              <DateField id="ledger-from" value={from} onChange={setFrom} />
            </div>
            <div className="space-y-1.5 sm:w-40">
              <Label htmlFor="ledger-to" className="text-xs">
                Do
              </Label>
              <DateField id="ledger-to" value={to} onChange={setTo} />
            </div>
            <Button
              variant="outline"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
              aria-label="Osveži karticu kupca"
            >
              <RefreshCw className={cn('size-4', query.isFetching && 'animate-spin')} aria-hidden />
              Osveži
            </Button>
          </div>

          <LedgerSummary ledger={ledger} />
        </CardContent>
      </Card>

      <Card className="shadow-none">
        <CardHeader>
          <CardTitle>Promet po dokumentima</CardTitle>
          <CardDescription>
            Saldo se računa redom: fakture povećavaju dug kupca, uplate ga smanjuju.
          </CardDescription>
          <CardAction>
            <Button
              variant="outline"
              disabled={exportLedger.isPending}
              aria-label="Izvezi karticu kupca u PDF"
              onClick={() =>
                exportLedger.mutate({ ...(from ? { from } : {}), ...(to ? { to } : {}) })
              }
            >
              <FileDown className="size-4" aria-hidden />
              {exportLedger.isPending ? 'Izvoz…' : 'Izvezi PDF'}
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="px-0">
          <PartnerLedgerTable ledger={ledger} />
        </CardContent>
      </Card>
    </div>
  );
}

function LedgerSummary({ ledger }: { ledger: PartnerLedgerDto }) {
  const items = [
    { label: 'Početni saldo', value: ledger.summary.openingBalance },
    { label: 'Duguje u periodu', value: ledger.summary.periodDebit },
    { label: 'Potražuje u periodu', value: ledger.summary.periodCredit },
    { label: 'Saldo na kraju', value: ledger.summary.endingBalance, emphasize: true },
  ];

  return (
    <div className="grid gap-3 md:grid-cols-4">
      {items.map((item) => (
        <div key={item.label} className="rounded-lg border px-4 py-3">
          <p className="text-muted-foreground text-sm">{item.label}</p>
          <p
            className={cn(
              'mt-1 text-xl font-semibold',
              item.emphasize &&
                (item.value > 0
                  ? 'text-rose-700 dark:text-rose-300'
                  : 'text-emerald-700 dark:text-emerald-300'),
            )}
          >
            {formatMoney(item.value)}
          </p>
        </div>
      ))}
    </div>
  );
}

/** What is still owed on one invoice, said in words where the bare amount would repeat Duguje. */
function OpenAmount({ entry }: { entry: PartnerLedgerDto['entries'][number] }) {
  if (entry.remainingAmount === null) {
    return <span className="text-muted-foreground">—</span>;
  }

  if (entry.remainingAmount <= 0.005) {
    return (
      <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">plaćeno</span>
    );
  }

  const nothingPaid = entry.remainingAmount >= entry.debit - 0.005;

  return (
    <>
      <span className="block font-medium text-rose-700 dark:text-rose-300">
        {formatMoney(entry.remainingAmount)}
      </span>
      <span className="text-muted-foreground block text-xs">
        {nothingPaid ? 'ništa uplaćeno' : `od ${formatMoney(entry.debit)}`}
      </span>
    </>
  );
}

/** Finance opens this payment with its links, where a wrong one can be undone. */
const paymentHref = (transactionId: string): string =>
  `/finance?payment=${encodeURIComponent(transactionId)}`;

function PartnerLedgerTable({ ledger }: { ledger: PartnerLedgerDto }) {
  const [paymentToDelete, setPaymentToDelete] = useState<Pick<
    TransactionDto,
    'id' | 'amount' | 'occurredAt'
  > | null>(null);

  if (ledger.entries.length === 0) {
    return (
      <p className="text-muted-foreground px-6 py-8 text-sm">
        Nema zaduženja ili uplata za izabrani period.
      </p>
    );
  }

  return (
    <>
      <TooltipProvider delayDuration={250}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-[96px]">Datum</TableHead>
              <TableHead className="w-[130px]">Vrsta</TableHead>
              <TableHead className="min-w-[140px]">Broj dokumenta</TableHead>
              <TableHead className="min-w-[220px]">Opis</TableHead>
              <TableHead className="w-[110px]">Dospeće</TableHead>
              <TableHead className="w-[120px] text-right">Duguje</TableHead>
              <TableHead className="w-[120px] text-right">Potražuje</TableHead>
              <TableHead className="w-[120px] text-right">Saldo</TableHead>
              {/* Last and apart from Duguje: next to it, an unpaid invoice read as one amount booked
                  twice. */}
              <TableHead className="w-[130px] text-right">Otvoreno</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {ledger.entries.map((entry) => (
              <TableRow key={entry.id}>
                <TableCell>{formatDate(entry.postedAt)}</TableCell>
                <TableCell>{PARTNER_LEDGER_ENTRY_TYPE_LABELS[entry.type]}</TableCell>
                <TableCell>
                  <span className="block font-medium">{entry.documentNumber ?? '—'}</span>
                  {entry.externalDocumentNumber ? (
                    // A payment's reference can list a dozen invoice numbers: the first one, the rest
                    // on hover, or the column grows wide enough to push the amounts off screen.
                    <TruncatedList
                      items={splitCommaList(entry.externalDocumentNumber)}
                      className="text-muted-foreground text-xs"
                    />
                  ) : null}
                </TableCell>
                <TableCell className="max-w-[320px]">
                  <span className="line-clamp-2">{entry.description}</span>
                  {entry.settledBy?.length ? (
                    <span className="text-muted-foreground mt-1 block text-xs">
                      Zatvoreno uplatom:{' '}
                      {entry.settledBy.map((settlement, index) => (
                        <span key={`${settlement.transactionId}:${index}`}>
                          {index > 0 ? ', ' : null}
                          <Link
                            href={paymentHref(settlement.transactionId)}
                            className="text-primary underline-offset-2 hover:underline"
                          >
                            {formatDate(settlement.occurredAt)} · {formatMoney(settlement.amount)}
                          </Link>
                          {settlement.automatic ? (
                            <span title="Povezano automatski pri uvozu izvoda"> · automatski</span>
                          ) : null}
                        </span>
                      ))}
                    </span>
                  ) : null}
                  {entry.type === 'PAYMENT' && entry.sourceId ? (
                    <span className="mt-1 flex flex-wrap gap-x-3 text-xs">
                      <Link
                        href={paymentHref(entry.sourceId)}
                        className="text-primary underline-offset-2 hover:underline"
                      >
                        Otvori uplatu i povezivanja
                      </Link>
                      <button
                        type="button"
                        className="text-destructive underline-offset-2 hover:underline"
                        onClick={() =>
                          setPaymentToDelete({
                            id: entry.sourceId ?? '',
                            amount: entry.credit || entry.debit,
                            occurredAt: entry.postedAt,
                          })
                        }
                      >
                        Obriši (greška)
                      </button>
                    </span>
                  ) : null}
                </TableCell>
                <TableCell>
                  {formatDate(entry.dueDate)}
                  {entry.daysOverdue ? (
                    <span className="text-destructive block text-xs">
                      kasni {entry.daysOverdue} {entry.daysOverdue === 1 ? 'dan' : 'dana'}
                    </span>
                  ) : null}
                </TableCell>
                <TableCell className="text-right">
                  {entry.debit ? formatMoney(entry.debit) : '—'}
                </TableCell>
                <TableCell className="text-right">
                  {entry.credit ? formatMoney(entry.credit) : '—'}
                </TableCell>
                <TableCell
                  className={cn(
                    'text-right font-medium',
                    entry.balance > 0
                      ? 'text-rose-700 dark:text-rose-300'
                      : 'text-emerald-700 dark:text-emerald-300',
                  )}
                >
                  {formatMoney(entry.balance)}
                </TableCell>
                <TableCell className="text-right">
                  <OpenAmount entry={entry} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TooltipProvider>
      <DeleteTransactionDialog
        transaction={paymentToDelete}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            setPaymentToDelete(null);
          }
        }}
      />
    </>
  );
}
