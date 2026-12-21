'use client';

import {
  defaultFinanceReportRange,
  SUPPLIER_LEDGER_ENTRY_TYPE_LABELS,
  supplierLabel,
  type SupplierDto,
  type SupplierLedgerDto,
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
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useExportSupplierLedger } from '@/features/suppliers/hooks/use-export-supplier-ledger';
import { useSupplierLedger } from '@/features/suppliers/hooks/use-supplier-ledger';
import { formatDate, formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';

interface SupplierLedgerSheetProps {
  supplier: SupplierDto | null;
  onOpenChange: (open: boolean) => void;
}

export function SupplierLedgerSheet({ supplier, onOpenChange }: SupplierLedgerSheetProps) {
  return (
    <Sheet open={supplier !== null} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto data-[side=right]:sm:max-w-6xl">
        <SheetHeader>
          <SheetTitle>Kartica dobavljača</SheetTitle>
          <SheetDescription>
            {supplier ? supplierLabel(supplier) : 'Zaduženja i plaćanja dobavljača.'}
          </SheetDescription>
        </SheetHeader>
        {supplier ? (
          <div className="px-4 pb-4">
            <SupplierLedgerContent supplierId={supplier.id} />
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

export function SupplierLedgerContent({ supplierId }: { supplierId: string }) {
  const defaults = useMemo(() => defaultFinanceReportRange(), []);
  const [from, setFrom] = useState(defaults.from);
  const [to, setTo] = useState(defaults.to);
  const query = useSupplierLedger(supplierId, { from, to });
  const exportLedger = useExportSupplierLedger(supplierId);
  const ledger = query.data;
  const supplier = ledger?.supplier;

  if (query.isPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-80 w-full" />
      </div>
    );
  }

  if (query.isError || !ledger || !supplier) {
    return (
      <ErrorState
        error={query.error ?? new Error('Kartica dobavljača nije pronađena.')}
        title="Kartica dobavljača nije učitana"
        retryLabel="Pokušaj ponovo"
        retryingLabel="Učitavanje..."
        onRetry={() => void query.refetch()}
        isRetrying={query.isFetching}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold">{supplierLabel(supplier)}</h2>
          <p className="text-muted-foreground text-sm">
            {[supplier.address, supplier.city].filter(Boolean).join(', ') || 'Bez adrese'}
          </p>
          <div className="mt-1">
            <BankAccountsLine
              accounts={supplier.bankAccounts}
              emptyHint="nije upisan (dodaje se kroz Izmeni)"
            />
          </div>
        </div>
        <Button variant="outline" asChild>
          <Link href={`/suppliers/${supplier.id}/edit`}>
            <Edit className="size-4" aria-hidden />
            Izmeni
          </Link>
        </Button>
      </div>

      <OpeningBalancePanel party={{ partyType: 'SUPPLIER', partyId: supplierId }} />

      <Card className="shadow-none">
        <CardHeader>
          <CardTitle>Kartica dobavljača</CardTitle>
          <CardDescription>
            Računi i troškovi povećavaju dug, plaćanja preko izvoda ili keša ga smanjuju.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="space-y-1.5 sm:w-40">
              <Label htmlFor="supplier-ledger-from" className="text-xs">
                Od
              </Label>
              <DateField id="supplier-ledger-from" value={from} onChange={setFrom} />
            </div>
            <div className="space-y-1.5 sm:w-40">
              <Label htmlFor="supplier-ledger-to" className="text-xs">
                Do
              </Label>
              <DateField id="supplier-ledger-to" value={to} onChange={setTo} />
            </div>
            <Button
              variant="outline"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
              aria-label="Osveži karticu dobavljača"
            >
              <RefreshCw className={cn('size-4', query.isFetching && 'animate-spin')} aria-hidden />
              Osveži
            </Button>
          </div>

          <SupplierLedgerSummary ledger={ledger} />
        </CardContent>
      </Card>

      <Card className="shadow-none">
        <CardHeader>
          <CardTitle>Promet po dokumentima</CardTitle>
          <CardDescription>
            Saldo se računa redom: zaduženja povećavaju dug, plaćanja ga smanjuju.
          </CardDescription>
          <CardAction>
            <Button
              variant="outline"
              disabled={exportLedger.isPending}
              aria-label="Izvezi karticu dobavljača u PDF"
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
          <SupplierLedgerTable ledger={ledger} />
        </CardContent>
      </Card>
    </div>
  );
}

function SupplierLedgerSummary({ ledger }: { ledger: SupplierLedgerDto }) {
  const items = [
    { label: 'Početni saldo', value: ledger.summary.openingBalance },
    { label: 'Zaduženo u periodu', value: ledger.summary.periodDebit },
    { label: 'Plaćeno u periodu', value: ledger.summary.periodCredit },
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

/** Finance opens this payment with its links, where a wrong one can be undone. */
const paymentHref = (transactionId: string): string =>
  `/finance?payment=${encodeURIComponent(transactionId)}`;

function SupplierLedgerTable({ ledger }: { ledger: SupplierLedgerDto }) {
  const [paymentToDelete, setPaymentToDelete] = useState<Pick<
    TransactionDto,
    'id' | 'amount' | 'occurredAt'
  > | null>(null);

  if (ledger.entries.length === 0) {
    return (
      <p className="text-muted-foreground px-6 py-8 text-sm">
        Nema zaduženja ili plaćanja za izabrani period.
      </p>
    );
  }

  // Fuel and repairs booked "na račun" stand as debt on their own until a supplier invoice covers
  // them. When the supplier bills them on a monthly invoice, the same money is owed twice.
  const withoutInvoice = ledger.entries.filter(
    (entry) => entry.type === 'FUEL_LOG' || entry.type === 'MAINTENANCE',
  );
  const withoutInvoiceTotal = withoutInvoice.reduce((sum, entry) => sum + entry.debit, 0);

  return (
    <>
      {withoutInvoice.length > 0 ? (
        <div
          role="status"
          className="mx-6 mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100"
        >
          <p>
            <span className="font-semibold">
              {withoutInvoice.length}{' '}
              {withoutInvoice.length === 1
                ? 'stavka goriva ili servisa'
                : 'stavki goriva ili servisa'}{' '}
              na račun bez fakture ({formatMoney(withoutInvoiceTotal)})
            </span>{' '}
            {withoutInvoice.length === 1 ? 'ulazi' : 'ulaze'} u dug kao poseban račun.
          </p>
          <p className="mt-1 text-xs">
            Ako ih dobavljač već naplaćuje zbirnom fakturom, dug se broji dvaput. Tada u Gorivu ili
            Održavanju kod te stavke uklonite način plaćanja „Račun”.
          </p>
        </div>
      ) : null}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-[96px]">Datum</TableHead>
            <TableHead className="w-[130px]">Vrsta</TableHead>
            <TableHead className="min-w-[150px]">Dokument</TableHead>
            <TableHead className="min-w-[260px]">Opis</TableHead>
            <TableHead className="w-[120px] text-right">Duguje</TableHead>
            <TableHead className="w-[120px] text-right">Potražuje</TableHead>
            <TableHead className="w-[120px] text-right">Saldo</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {ledger.entries.map((entry) => (
            <TableRow key={entry.id}>
              <TableCell>{formatDate(entry.postedAt)}</TableCell>
              <TableCell>{SUPPLIER_LEDGER_ENTRY_TYPE_LABELS[entry.type]}</TableCell>
              <TableCell>{entry.documentNumber ?? '—'}</TableCell>
              <TableCell className="max-w-[360px]">
                <span className="line-clamp-2">{entry.description}</span>
                {entry.type === 'FUEL_LOG' || entry.type === 'MAINTENANCE' ? (
                  <span className="mt-1 block text-xs text-amber-700 dark:text-amber-300">
                    Na račun, bez fakture dobavljača
                  </span>
                ) : null}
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
                {entry.type === 'FINANCE_PAYMENT' ? (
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
                          id: entry.sourceId,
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
            </TableRow>
          ))}
        </TableBody>
      </Table>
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
