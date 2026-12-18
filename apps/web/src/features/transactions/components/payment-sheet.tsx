'use client';

import type { TransactionDto } from '@rental-admin/shared';
import { ChevronLeft, ChevronRight } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { PaymentAllocationPanel } from '@/features/transactions/components/payment-allocation-panel';

interface PaymentSheetProps {
  transaction: TransactionDto | null;
  onOpenChange: (open: boolean) => void;
  /** Neighbours in the list behind, so a run of payments is worked through without closing. */
  previous: TransactionDto | null;
  next: TransactionDto | null;
  onNavigate: (transaction: TransactionDto) => void;
  positionLabel: string | null;
}

/** One payment from the list, opened at the side: who, which invoices, and what is left. */
export function PaymentSheet({
  transaction,
  onOpenChange,
  previous,
  next,
  onNavigate,
  positionLabel,
}: PaymentSheetProps) {
  const isIncome = transaction?.type === 'INCOME';
  const counterparty = transaction
    ? ((isIncome ? transaction.partner : transaction.supplier) ?? 'Nepoznata stranka')
    : '';

  return (
    <Sheet open={transaction !== null} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-2xl"
      >
        <SheetHeader className="border-b px-6 py-4 pr-12">
          <SheetTitle className="truncate">{counterparty}</SheetTitle>
          <SheetDescription>
            {isIncome ? 'Uplata' : 'Isplata'} — poveži je sa računima u tri koraka.
          </SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-6">
          {transaction ? (
            <PaymentAllocationPanel
              key={transaction.id}
              transaction={transaction}
              variant="sheet"
              onDone={() => onOpenChange(false)}
            />
          ) : null}
        </div>

        <SheetFooter className="flex-row items-center justify-between border-t px-6 py-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!previous}
            onClick={() => previous && onNavigate(previous)}
          >
            <ChevronLeft className="size-4" aria-hidden />
            Prethodna
          </Button>
          {positionLabel ? (
            <span className="text-muted-foreground text-xs tabular-nums">{positionLabel}</span>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!next}
            onClick={() => next && onNavigate(next)}
          >
            Sledeća
            <ChevronRight className="size-4" aria-hidden />
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
