'use client';

import {
  TRANSACTION_CATEGORY_LABELS,
  TRANSACTION_SOURCE_TYPE_LABELS,
  isUnallocatableCategory,
  type TransactionDto,
} from '@rental-admin/shared';
import { Eye, Landmark, Link2, MoreHorizontal, Pencil, Printer, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';

import { EmptyState } from '@/components/common/empty-state';
import { TableSkeleton } from '@/components/common/table-skeleton';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { AdvanceStatusBadge } from '@/features/transactions/components/transaction-badges';
import { vehicleLabel } from '@/features/vehicles/lib/vehicle';
import { formatDate, formatEuro, formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';

const MONEY_EPSILON = 0.005;

/** The statement's own purpose text: the note's first part, before "Šifra / Poziv / Račun". */
export const statementPurpose = (transaction: TransactionDto): string | null =>
  transaction.note?.split(' · ')[0]?.trim() || null;

export type StatementLinkState = 'LINKED' | 'PARTIAL' | 'OPEN' | 'NOT_LINKABLE';

/** How much of the payment is linked to invoices, as one word for the list and the panel. */
export const statementLinkState = (transaction: TransactionDto): StatementLinkState => {
  if (isUnallocatableCategory(transaction.category) || transaction.isAdvance) {
    return 'NOT_LINKABLE';
  }

  if (transaction.unallocatedAmount <= MONEY_EPSILON) {
    return 'LINKED';
  }

  return transaction.allocatedAmount > MONEY_EPSILON ? 'PARTIAL' : 'OPEN';
};

export function StatementLinkBadge({ transaction }: { transaction: TransactionDto }) {
  const state = statementLinkState(transaction);
  const isForeign = transaction.currency !== 'RSD';
  const remaining = isForeign
    ? formatEuro(transaction.unallocatedCurrencyAmount)
    : formatMoney(transaction.unallocatedAmount);

  const styles: Record<StatementLinkState, { dot: string; text: string; label: string }> = {
    LINKED: {
      dot: 'bg-emerald-500',
      text: 'text-emerald-700 dark:text-emerald-400',
      label: 'Povezano',
    },
    PARTIAL: {
      dot: 'bg-amber-500',
      text: 'text-amber-700 dark:text-amber-400',
      label: `${remaining} nepovezano`,
    },
    OPEN: { dot: 'bg-red-500', text: 'text-red-700 dark:text-red-400', label: 'Nepovezano' },
    NOT_LINKABLE: {
      dot: 'bg-muted-foreground/50',
      text: 'text-muted-foreground',
      label: 'Bez računa',
    },
  };
  const style = styles[state];

  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs font-medium', style.text)}>
      <span className={cn('size-2 shrink-0 rounded-full', style.dot)} aria-hidden />
      {style.label}
    </span>
  );
}

interface StatementsTableProps {
  /** `statements`: bank rows only; `all`: every transaction (manual, cash, automatic). */
  variant?: 'statements' | 'all';
  transactions: TransactionDto[];
  isLoading: boolean;
  hasFilters: boolean;
  /** The row whose panel is open, highlighted in the list. */
  openId: string | null;
  onOpen: (transaction: TransactionDto) => void;
  onEdit: (transaction: TransactionDto) => void;
  onRequestDelete: (transaction: TransactionDto) => void;
  onViewDetails?: (transaction: TransactionDto) => void;
  onPrintCashReceipt?: (transaction: TransactionDto) => void;
  emptyAction?: ReactNode;
}

/** Whether the payment can be linked to invoices from the side panel. */
export const canLinkTransaction = (transaction: TransactionDto): boolean =>
  (transaction.sourceType === 'MANUAL' ||
    transaction.sourceType === 'BANK_STATEMENT' ||
    transaction.sourceType === 'OPENING_BALANCE') &&
  transaction.paymentMethod === 'ACCOUNT' &&
  !isUnallocatableCategory(transaction.category);

const canEditTransaction = (transaction: TransactionDto): boolean =>
  (transaction.sourceType === 'MANUAL' && transaction.status !== 'SETTLED') ||
  transaction.sourceType === 'BANK_STATEMENT';

const counterpartyOf = (transaction: TransactionDto): string | null =>
  (transaction.category === 'VAT' ? 'PDV — Poreska uprava' : null) ??
  (transaction.type === 'INCOME'
    ? (transaction.partner ?? transaction.supplier)
    : (transaction.supplier ?? transaction.partner)) ??
  (transaction.vehicle ? vehicleLabel(transaction.vehicle) : null) ??
  transaction.route;

function TransactionStatus({ transaction }: { transaction: TransactionDto }) {
  if (transaction.isAdvance) {
    return <AdvanceStatusBadge transaction={transaction} />;
  }

  if (transaction.paymentMethod === 'CASH') {
    return (
      <span className="text-muted-foreground inline-flex items-center gap-1.5 text-xs font-medium">
        <span className="bg-muted-foreground/50 size-2 rounded-full" aria-hidden />
        Keš
      </span>
    );
  }

  return <StatementLinkBadge transaction={transaction} />;
}

/** Bank statement rows: who, how much, and whether it is linked. A click opens the payment. */
export function StatementsTable({
  variant = 'statements',
  transactions,
  isLoading,
  hasFilters,
  openId,
  onOpen,
  onEdit,
  onRequestDelete,
  onViewDetails,
  onPrintCashReceipt,
  emptyAction,
}: StatementsTableProps) {
  const isStatements = variant === 'statements';
  if (!isLoading && transactions.length === 0) {
    return (
      <EmptyState
        icon={Landmark}
        title={
          hasFilters
            ? 'Nema stavki za izabrane filtere'
            : isStatements
              ? 'Još nema stavki izvoda'
              : 'Još nema transakcija'
        }
        description={
          hasFilters
            ? 'Promenite pretragu ili period.'
            : isStatements
              ? 'Uvezite XML izvod ili dodajte stavku ručno.'
              : 'Dodajte prvu transakciju.'
        }
        action={hasFilters ? undefined : emptyAction}
      />
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-[110px] pl-6">Datum</TableHead>
          <TableHead>Stranka / opis</TableHead>
          <TableHead className="w-[160px] text-right">Iznos</TableHead>
          <TableHead className="w-[200px]">Status</TableHead>
          <TableHead className="w-[56px] pr-6" aria-label="Akcije" />
        </TableRow>
      </TableHeader>
      <TableBody>
        {isLoading ? (
          <TableSkeleton rows={6} columns={5} />
        ) : (
          transactions.map((transaction) => {
            const isIncome = transaction.type === 'INCOME';
            const counterparty =
              counterpartyOf(transaction) ?? (isStatements ? 'Nepoznata stranka' : 'Bez stranke');
            const purpose = statementPurpose(transaction);
            const isOpen = transaction.id === openId;
            const canLink = canLinkTransaction(transaction);
            const canEdit = canEditTransaction(transaction);
            const open = () =>
              canLink
                ? onOpen(transaction)
                : canEdit
                  ? onEdit(transaction)
                  : onViewDetails?.(transaction);
            const description = [
              isStatements ? null : TRANSACTION_CATEGORY_LABELS[transaction.category],
              purpose,
              transaction.statementNumber
                ? `izvod ${transaction.statementNumber}`
                : isStatements
                  ? null
                  : TRANSACTION_SOURCE_TYPE_LABELS[transaction.sourceType],
            ]
              .filter(Boolean)
              .join(' · ');

            return (
              <TableRow
                key={transaction.id}
                onClick={open}
                className={cn('cursor-pointer', isOpen && 'bg-primary/10 hover:bg-primary/10')}
                aria-selected={isOpen}
              >
                <TableCell className="text-muted-foreground pl-6 whitespace-nowrap">
                  {formatDate(transaction.occurredAt)}
                </TableCell>
                <TableCell className="max-w-0">
                  <button
                    type="button"
                    className="block w-full truncate text-left font-medium hover:underline"
                    onClick={(event) => {
                      event.stopPropagation();
                      open();
                    }}
                  >
                    {counterparty}
                  </button>
                  <span className="text-muted-foreground block truncate text-xs">
                    {description || '—'}
                  </span>
                </TableCell>
                <TableCell
                  className={cn(
                    'text-right font-semibold whitespace-nowrap tabular-nums',
                    isIncome
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-700 dark:text-rose-400',
                  )}
                >
                  {isIncome ? '+' : '−'} {formatMoney(transaction.amount)}
                  {transaction.currency !== 'RSD' ? (
                    <span className="text-muted-foreground block text-xs font-normal">
                      {formatEuro(transaction.currencyAmount)}
                    </span>
                  ) : null}
                </TableCell>
                <TableCell>
                  <TransactionStatus transaction={transaction} />
                </TableCell>
                <TableCell className="pr-6 text-right" onClick={(event) => event.stopPropagation()}>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label="Akcije">
                        <MoreHorizontal className="size-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {onViewDetails ? (
                        <DropdownMenuItem onClick={() => onViewDetails(transaction)}>
                          <Eye className="size-4" />
                          Detalji
                        </DropdownMenuItem>
                      ) : null}
                      {canLink ? (
                        <DropdownMenuItem onClick={() => onOpen(transaction)}>
                          <Link2 className="size-4" />
                          Poveži sa računima
                        </DropdownMenuItem>
                      ) : null}
                      {transaction.paymentMethod === 'CASH' && onPrintCashReceipt ? (
                        <DropdownMenuItem onClick={() => onPrintCashReceipt(transaction)}>
                          <Printer className="size-4" />
                          Isplatnica
                        </DropdownMenuItem>
                      ) : null}
                      {canEdit ? (
                        <>
                          <DropdownMenuItem onClick={() => onEdit(transaction)}>
                            <Pencil className="size-4" />
                            Izmeni
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant="destructive"
                            onClick={() => onRequestDelete(transaction)}
                          >
                            <Trash2 className="size-4" />
                            Obriši
                          </DropdownMenuItem>
                        </>
                      ) : null}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            );
          })
        )}
      </TableBody>
    </Table>
  );
}
