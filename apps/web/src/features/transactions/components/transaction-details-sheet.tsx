'use client';

import {
  PAYMENT_METHOD_LABELS,
  TRANSACTION_CATEGORY_LABELS,
  TRANSACTION_SOURCE_TYPE_LABELS,
  type TransactionDto,
} from '@rental-admin/shared';

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  AdvanceStatusBadge,
  TransactionTypeBadge,
} from '@/features/transactions/components/transaction-badges';
import { vehicleLabel } from '@/features/vehicles/lib/vehicle';
import { formatDate, formatMoney } from '@/lib/format';

const counterpartyLabel = (transaction: TransactionDto): string =>
  transaction.supplier ??
  transaction.partner ??
  (transaction.vehicle ? vehicleLabel(transaction.vehicle) : '—');

interface DetailItemProps {
  label: string;
  value: React.ReactNode;
}

function DetailItem({ label, value }: DetailItemProps) {
  return (
    <div className="space-y-1">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="break-words text-sm font-medium">{value || '—'}</dd>
    </div>
  );
}

export function TransactionDetailsSheet({
  transaction,
  onOpenChange,
}: {
  transaction: TransactionDto | null;
  onOpenChange: (isOpen: boolean) => void;
}) {
  const statementLabel = transaction
    ? [transaction.statementNumber, transaction.bankReference].filter(Boolean).join(' · ')
    : '';

  return (
    <Sheet open={Boolean(transaction)} onOpenChange={onOpenChange}>
      <SheetContent className="sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>Detalji transakcije</SheetTitle>
          <SheetDescription>
            {transaction
              ? `${formatDate(transaction.occurredAt)} · ${formatMoney(transaction.amount)}`
              : ''}
          </SheetDescription>
        </SheetHeader>
        {transaction ? (
          <dl className="grid gap-4 overflow-y-auto px-4 pb-4 sm:grid-cols-2">
            <DetailItem label="Datum" value={formatDate(transaction.occurredAt)} />
            <DetailItem label="Iznos" value={formatMoney(transaction.amount)} />
            <DetailItem label="Tip" value={<TransactionTypeBadge type={transaction.type} />} />
            <DetailItem
              label="Kategorija"
              value={TRANSACTION_CATEGORY_LABELS[transaction.category]}
            />
            <DetailItem label="Plaćanje" value={PAYMENT_METHOD_LABELS[transaction.paymentMethod]} />
            <DetailItem label="Partner / dobavljač" value={counterpartyLabel(transaction)} />
            <DetailItem label="Partner ID" value={transaction.partnerId} />
            <DetailItem label="Dobavljač" value={transaction.supplier} />
            <DetailItem label="Partner" value={transaction.partner} />
            <DetailItem label="Relacija" value={transaction.route} />
            <DetailItem
              label="Vozilo"
              value={transaction.vehicle ? vehicleLabel(transaction.vehicle) : null}
            />
            <DetailItem
              label="Vozač"
              value={
                transaction.driver
                  ? `${transaction.driver.firstName} ${transaction.driver.lastName}`
                  : null
              }
            />
            <DetailItem label="Broj izvoda / referenca" value={statementLabel} />
            <DetailItem label="Broj izvoda" value={transaction.statementNumber} />
            <DetailItem label="Bankarska referenca" value={transaction.bankReference} />
            <DetailItem
              label="Izvor"
              value={TRANSACTION_SOURCE_TYPE_LABELS[transaction.sourceType]}
            />
            <DetailItem
              label="Status avansa"
              value={<AdvanceStatusBadge transaction={transaction} />}
            />
            <DetailItem label="Povezano sa računima" value={formatMoney(transaction.allocatedAmount)} />
            <DetailItem label="Nepovezano" value={formatMoney(transaction.unallocatedAmount)} />
            <DetailItem label="Broj povezanih računa" value={String(transaction.allocationCount)} />
            <DetailItem label="Ugovor" value={transaction.contractId} />
            <DetailItem label="Interni ID" value={transaction.id} />
            <DetailItem label="Opis" value={transaction.note} />
          </dl>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
