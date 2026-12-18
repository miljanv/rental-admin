'use client';

import {
  COMPANY_EXPENSE_SCOPE_LABELS,
  SEF_PURCHASE_INVOICE_STATUS_LABELS,
  type CompanyExpenseDto,
  type SefPurchaseInvoiceStatus,
} from '@rental-admin/shared';
import { MoreHorizontal, Pencil, ReceiptText, Trash2 } from 'lucide-react';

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
import { vehicleLabel } from '@/features/vehicles/lib/vehicle';
import { formatDate, formatMoney, formatMonthYear, localTodayIso } from '@/lib/format';
import { cn } from '@/lib/utils';

interface CompanyExpensesTableProps {
  expenses: CompanyExpenseDto[];
  isLoading: boolean;
  showVehicle?: boolean;
  readOnly?: boolean;
  onEdit?: (expense: CompanyExpenseDto) => void;
  onRequestDelete?: (expense: CompanyExpenseDto) => void;
  /** Turns "Nedostaje" into a shortcut to the supply date of that expense. */
  onAddSupplyDate?: (expense: CompanyExpenseDto) => void;
  emptyAction?: React.ReactNode;
  /** Split the list into months of the supply date, each with its subtotal. */
  groupBySupplyMonth?: boolean;
}

export type ExpenseTableRow =
  | { type: 'expense'; expense: CompanyExpenseDto }
  | {
      type: 'group';
      key: string;
      label: string;
      count: number;
      withoutVat: number;
      vat: number;
      total: number;
    };

const roundMoney = (value: number): number => Math.round(value * 100) / 100;

/** Supply date, or the invoice date for older bills without one (same rule as VAT). */
const supplyMonthDate = (expense: CompanyExpenseDto): string =>
  expense.supplyDate ?? expense.issuedAt;

const plainRows = (expenses: CompanyExpenseDto[]): ExpenseTableRow[] =>
  expenses.map((expense) => ({ type: 'expense', expense }));

export const groupedBySupplyMonth = (expenses: CompanyExpenseDto[]): ExpenseTableRow[] => {
  const sorted = [...expenses].sort(
    (left, right) =>
      supplyMonthDate(right).localeCompare(supplyMonthDate(left)) ||
      right.issuedAt.localeCompare(left.issuedAt),
  );
  const rows: ExpenseTableRow[] = [];
  let group = null as Extract<ExpenseTableRow, { type: 'group' }> | null;

  for (const expense of sorted) {
    const key = supplyMonthDate(expense).slice(0, 7);

    if (group?.key !== key) {
      group = {
        type: 'group',
        key,
        label: formatMonthYear(Number(key.slice(0, 4)), Number(key.slice(5, 7))),
        count: 0,
        withoutVat: 0,
        vat: 0,
        total: 0,
      };
      rows.push(group);
    }

    group.count += 1;
    group.withoutVat = roundMoney(group.withoutVat + expense.amountWithoutVat);
    group.vat = roundMoney(group.vat + expense.vatAmount);
    group.total = roundMoney(group.total + expense.amountWithVat);
    rows.push({ type: 'expense', expense });
  }

  return rows;
};

/** SEF statuses after which the booked invoice no longer stands. */
const SEF_CLOSED_STATUSES: readonly SefPurchaseInvoiceStatus[] = [
  'REJECTED',
  'CANCELLED',
  'STORNO',
  'DELETED',
];

/** The warning for an expense whose SEF invoice was closed after it was booked, if any. */
export const sefExpenseWarning = (
  expense: Pick<CompanyExpenseDto, 'sefPurchaseStatus'>,
): string | null =>
  expense.sefPurchaseStatus && SEF_CLOSED_STATUSES.includes(expense.sefPurchaseStatus)
    ? `Na SEF-u: ${SEF_PURCHASE_INVOICE_STATUS_LABELS[expense.sefPurchaseStatus].toLowerCase()}. Proverite ovaj trošak.`
    : null;

/** Paid (cash bills are paid on the spot), late (past the due date), or still owed. */
function ExpensePaymentStatus({ expense }: { expense: CompanyExpenseDto }) {
  const isPaid = expense.paymentMethod === 'CASH' || expense.paidAt !== null;
  const isLate = !isPaid && expense.dueDate !== null && expense.dueDate < localTodayIso();
  const tone = isPaid
    ? { dot: 'bg-emerald-500', text: 'text-emerald-700 dark:text-emerald-400' }
    : isLate
      ? { dot: 'bg-red-500', text: 'text-red-700 dark:text-red-400' }
      : { dot: 'bg-amber-500', text: 'text-amber-700 dark:text-amber-400' };

  return (
    <span className={cn('inline-flex flex-col text-xs font-medium', tone.text)}>
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <span className={cn('size-2 shrink-0 rounded-full', tone.dot)} aria-hidden />
        {isPaid ? 'Plaćeno' : isLate ? 'Kasni' : 'Nije plaćeno'}
      </span>
      <span className="text-muted-foreground pl-3.5 font-normal">
        {expense.paymentMethod === 'CASH'
          ? 'keš'
          : expense.paidAt
            ? formatDate(expense.paidAt)
            : expense.dueDate
              ? `rok ${formatDate(expense.dueDate)}`
              : null}
      </span>
    </span>
  );
}

/** Where the cost belongs: a vehicle, the whole fleet, or a scope such as "Zajednički". */
const costCenter = (expense: CompanyExpenseDto): string =>
  expense.vehicle
    ? vehicleLabel(expense.vehicle)
    : expense.allVehicles
      ? 'Sva vozila'
      : COMPANY_EXPENSE_SCOPE_LABELS[expense.scope];

export function CompanyExpensesTable({
  expenses,
  isLoading,
  showVehicle = false,
  readOnly = false,
  onEdit,
  onRequestDelete,
  onAddSupplyDate,
  emptyAction,
  groupBySupplyMonth = false,
}: CompanyExpensesTableProps) {
  const canEdit = !readOnly && Boolean(onEdit) && Boolean(onRequestDelete);
  const columnCount = canEdit ? 5 : 4;
  const rows = groupBySupplyMonth ? groupedBySupplyMonth(expenses) : plainRows(expenses);

  const renderExpense = (expense: CompanyExpenseDto) => {
    const warning = sefExpenseWarning(expense);
    const details = [
      expense.invoiceNumber ? `račun ${expense.invoiceNumber}` : null,
      showVehicle ? costCenter(expense) : null,
      expense.odometerKm !== null ? `${expense.odometerKm.toLocaleString('sr-RS')} km` : null,
    ].filter(Boolean);

    return (
      <TableRow
        key={expense.id}
        className={cn(canEdit && 'cursor-pointer')}
        onClick={canEdit ? () => onEdit?.(expense) : undefined}
      >
        <TableCell className="pl-6 align-top whitespace-nowrap">
          {expense.supplyDate ? (
            formatDate(expense.supplyDate)
          ) : onAddSupplyDate && !readOnly ? (
            <button
              type="button"
              className="text-xs font-medium text-amber-700 underline decoration-dotted underline-offset-2 hover:decoration-solid dark:text-amber-400"
              aria-label={`Unesi datum prometa za račun ${expense.supplier}`}
              onClick={(event) => {
                event.stopPropagation();
                onAddSupplyDate(expense);
              }}
            >
              Nedostaje promet
            </button>
          ) : (
            <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
              Nedostaje promet
            </span>
          )}
          <span className="text-muted-foreground block text-xs">
            račun {formatDate(expense.issuedAt)}
          </span>
        </TableCell>
        <TableCell className="max-w-0 align-top">
          <span className="block truncate font-medium">{expense.supplier}</span>
          <span className="text-muted-foreground block truncate text-xs">
            {[expense.description, ...details].filter(Boolean).join(' · ')}
          </span>
          {warning ? (
            <span className="block text-xs font-medium text-rose-700 dark:text-rose-400">
              {warning}
            </span>
          ) : null}
        </TableCell>
        <TableCell className="text-right align-top whitespace-nowrap tabular-nums">
          <span className="font-semibold">{formatMoney(expense.amountWithVat)}</span>
          <span className="text-muted-foreground block text-xs">
            PDV {formatMoney(expense.vatAmount)}
          </span>
        </TableCell>
        <TableCell className="align-top">
          <ExpensePaymentStatus expense={expense} />
        </TableCell>
        {canEdit ? (
          <TableCell
            className="pr-6 text-right align-top"
            onClick={(event) => event.stopPropagation()}
          >
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Akcije za trošak ${expense.supplier}`}
                >
                  <MoreHorizontal className="size-4" aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-40">
                <DropdownMenuItem className="gap-2" onClick={() => onEdit?.(expense)}>
                  <Pencil className="size-4" aria-hidden />
                  Izmeni
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  className="gap-2"
                  onClick={() => onRequestDelete?.(expense)}
                >
                  <Trash2 className="size-4" aria-hidden />
                  Obriši
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </TableCell>
        ) : null}
      </TableRow>
    );
  };

  if (!isLoading && expenses.length === 0) {
    return (
      <EmptyState
        icon={ReceiptText}
        title="Još nema evidentiranih troškova"
        description="Dodajte račune i keš troškove koji ulaze u troškove firme."
        action={emptyAction}
      />
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-[130px] pl-6">Datum prometa</TableHead>
          <TableHead>Dobavljač / opis</TableHead>
          <TableHead className="w-[170px] text-right">Iznos</TableHead>
          <TableHead className="w-[150px]">Plaćanje</TableHead>
          {canEdit ? <TableHead className="w-[56px] pr-6" aria-label="Akcije" /> : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {isLoading ? (
          <TableSkeleton rows={5} columns={columnCount} />
        ) : (
          rows.map((row) =>
            row.type === 'group' ? (
              <TableRow key={`group-${row.key}`} className="bg-muted/50 hover:bg-muted/50">
                <TableCell colSpan={2} className="pl-6 font-medium capitalize">
                  {row.label}
                  <span className="text-muted-foreground ml-2 text-xs font-normal normal-case">
                    {row.count} {row.count === 1 ? 'račun' : 'računa'}
                  </span>
                </TableCell>
                <TableCell className="text-right font-semibold whitespace-nowrap tabular-nums">
                  {formatMoney(row.total)}
                  <span className="text-muted-foreground block text-xs font-normal">
                    PDV {formatMoney(row.vat)}
                  </span>
                </TableCell>
                <TableCell colSpan={canEdit ? 2 : 1} />
              </TableRow>
            ) : (
              renderExpense(row.expense)
            ),
          )
        )}
      </TableBody>
    </Table>
  );
}
