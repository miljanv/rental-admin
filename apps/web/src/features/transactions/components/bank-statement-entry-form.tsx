'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  TRANSACTION_CATEGORIES,
  TRANSACTION_CATEGORY_LABELS,
  type BankStatementEntryWriteRequest,
  type TransactionCategory,
  type TransactionDto,
  type TransactionType,
} from '@rental-admin/shared';
import { ArrowRight } from 'lucide-react';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { DateField } from '@/components/common/date-field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useAllDrivers } from '@/features/drivers/hooks/use-all-drivers';
import { useCreateBankStatementEntry } from '@/features/transactions/hooks/use-create-bank-statement-entry';
import { useUpdateBankStatementEntry } from '@/features/transactions/hooks/use-update-bank-statement-entry';
import {
  EMPTY_BANK_STATEMENT_ENTRY_FORM,
  bankStatementEntryFormSchema,
  type BankStatementEntryFormValues,
} from '@/features/transactions/schemas/bank-statement-entry-form-schema';
import { PartnerNameInput } from '@/features/partners/components/partner-name-input';
import { SupplierNameInput } from '@/features/transactions/components/supplier-name-input';
import { useAllVehicles } from '@/features/vehicles/hooks/use-all-vehicles';
import { vehicleLabel } from '@/features/vehicles/lib/vehicle';
import { sortAlphabetically } from '@/lib/sort-options';
import { cn } from '@/lib/utils';

interface BankStatementEntrySheetProps {
  /** Open with this row to edit it; `null` with `open` for a new row. */
  transaction: TransactionDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** "Sačuvaj i poveži": the saved row goes straight into the payment panel. */
  onSavedAndLink: (transaction: TransactionDto) => void;
}

interface FieldProps {
  id: string;
  label: string;
  error?: string;
  children: React.ReactNode;
}

function Field({ id, label, error, children }: FieldProps) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? <p className="text-destructive text-xs">{error}</p> : null}
    </div>
  );
}

const NONE = 'none';
const FORM_ID = 'bank-statement-entry-form';
/** The category a new row starts with for each direction; changed under "Više detalja". */
const DEFAULT_CATEGORY: Record<TransactionType, TransactionCategory> = {
  INCOME: 'CONTRACT',
  EXPENSE: 'OTHER',
};

/** A bank statement row typed by hand, in the same side panel as a payment. */
export function BankStatementEntrySheet({
  transaction,
  open,
  onOpenChange,
  onSavedAndLink,
}: BankStatementEntrySheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
      >
        <SheetHeader className="border-b px-6 py-4 pr-12">
          <SheetTitle>{transaction ? 'Izmena stavke izvoda' : 'Nova stavka izvoda'}</SheetTitle>
          <SheetDescription>
            Prepišite stavku sa izvoda, pa je povežite sa računom.
          </SheetDescription>
        </SheetHeader>
        {open ? (
          <BankStatementEntryForm
            key={transaction?.id ?? 'new'}
            transaction={transaction}
            onCancel={() => onOpenChange(false)}
            onSaved={(saved, link) => (link ? onSavedAndLink(saved) : onOpenChange(false))}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function BankStatementEntryForm({
  transaction,
  onCancel,
  onSaved,
}: {
  transaction: TransactionDto | null;
  onCancel: () => void;
  onSaved: (transaction: TransactionDto, link: boolean) => void;
}) {
  const createMutation = useCreateBankStatementEntry();
  const updateMutation = useUpdateBankStatementEntry();
  const isPending = createMutation.isPending || updateMutation.isPending;

  const vehiclesQuery = useAllVehicles();
  const driversQuery = useAllDrivers();
  const vehicles = sortAlphabetically(vehiclesQuery.data?.vehicles ?? [], vehicleLabel);
  const drivers = sortAlphabetically(
    driversQuery.data?.drivers ?? [],
    (driver) => `${driver.firstName} ${driver.lastName}`,
  );

  const form = useForm<BankStatementEntryFormValues, unknown, BankStatementEntryWriteRequest>({
    resolver: zodResolver(bankStatementEntryFormSchema),
    defaultValues: transaction
      ? {
          type: transaction.type,
          category: transaction.category,
          amount: transaction.amount,
          occurredAt: transaction.occurredAt,
          statementNumber: transaction.statementNumber ?? '',
          bankReference: transaction.bankReference ?? '',
          note: transaction.note ?? '',
          supplier: transaction.supplier ?? '',
          partner: transaction.partner ?? '',
          partnerId: transaction.partnerId ?? '',
          route: transaction.route ?? '',
          vehicleId: transaction.vehicle?.id ?? '',
          driverId: transaction.driver?.id ?? '',
          contractId: transaction.contractId ?? '',
        }
      : EMPTY_BANK_STATEMENT_ENTRY_FORM,
  });

  const errors = form.formState.errors;
  const type = useWatch({ control: form.control, name: 'type' });
  const isIncome = type === 'INCOME';
  const hasDetails = Boolean(
    transaction?.route || transaction?.vehicle || transaction?.driver || transaction?.contractId,
  );

  const setType = (next: TransactionType) => {
    if (next === type) return;
    const category = form.getValues('category');
    form.setValue('type', next, { shouldDirty: true });
    // Keep a category the user picked; replace only the other direction's default.
    if (category === DEFAULT_CATEGORY[type]) {
      form.setValue('category', DEFAULT_CATEGORY[next], { shouldDirty: true });
    }
    // Only one counterparty applies: a customer for receipts, a supplier for payments.
    form.setValue(next === 'INCOME' ? 'supplier' : 'partner', '', { shouldDirty: true });
    if (next === 'EXPENSE') form.setValue('partnerId', '', { shouldDirty: true });
  };

  const save = (link: boolean) =>
    form.handleSubmit(async (values) => {
      try {
        const saved = transaction
          ? await updateMutation.mutateAsync({ id: transaction.id, body: values })
          : await createMutation.mutateAsync(values);
        onSaved(saved, link);
      } catch {
        // The mutation reports the failure as a toast.
      }
    });

  return (
    <>
      <form
        id={FORM_ID}
        onSubmit={(event) => void save(false)(event)}
        noValidate
        className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-6"
      >
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Smer">
          {(
            [
              ['INCOME', '+ Uplata', 'Novac je stigao'],
              ['EXPENSE', '− Isplata', 'Novac je otišao'],
            ] as const
          ).map(([value, label, hint]) => (
            <button
              key={value}
              type="button"
              aria-pressed={type === value}
              disabled={isPending}
              onClick={() => setType(value)}
              className={cn(
                'rounded-lg border-2 px-4 py-3 text-left transition-colors',
                type === value
                  ? value === 'INCOME'
                    ? 'border-emerald-500 bg-emerald-500/10'
                    : 'border-rose-500 bg-rose-500/10'
                  : 'border-border hover:bg-muted/60',
              )}
            >
              <span
                className={cn(
                  'block text-base font-semibold',
                  value === 'INCOME'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400',
                )}
              >
                {label}
              </span>
              <span className="text-muted-foreground text-xs">{hint}</span>
            </button>
          ))}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="statement-amount" label="Iznos (RSD)" error={errors.amount?.message}>
            <Input
              id="statement-amount"
              type="number"
              step="0.01"
              inputMode="decimal"
              disabled={isPending}
              aria-invalid={Boolean(errors.amount)}
              className="text-base font-semibold tabular-nums"
              {...form.register('amount', { valueAsNumber: true })}
            />
          </Field>

          <Field id="statement-date" label="Datum izvoda" error={errors.occurredAt?.message}>
            <Controller
              control={form.control}
              name="occurredAt"
              render={({ field }) => (
                <DateField
                  id="statement-date"
                  value={field.value}
                  onChange={field.onChange}
                  disabled={isPending}
                  aria-invalid={Boolean(errors.occurredAt)}
                />
              )}
            />
          </Field>
        </div>

        {isIncome ? (
          <Controller
            control={form.control}
            name="partner"
            render={({ field }) => (
              <Field id="partner" label="Kupac" error={errors.partner?.message}>
                <PartnerNameInput
                  id="partner"
                  value={field.value ?? ''}
                  onChange={field.onChange}
                  onPartnerIdChange={(partnerId) =>
                    form.setValue('partnerId', partnerId, { shouldDirty: true })
                  }
                  onBlur={field.onBlur}
                  placeholder="Ko je uplatio"
                  disabled={isPending}
                  ariaInvalid={Boolean(errors.partner)}
                />
              </Field>
            )}
          />
        ) : (
          <Controller
            control={form.control}
            name="supplier"
            render={({ field }) => (
              <Field id="supplier" label="Dobavljač" error={errors.supplier?.message}>
                <SupplierNameInput
                  id="supplier"
                  value={field.value ?? ''}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  placeholder="Kome je plaćeno"
                  disabled={isPending}
                  ariaInvalid={Boolean(errors.supplier)}
                />
              </Field>
            )}
          />
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="statement-number" label="Broj izvoda" error={errors.statementNumber?.message}>
            <Input
              id="statement-number"
              placeholder="npr. 175"
              disabled={isPending}
              aria-invalid={Boolean(errors.statementNumber)}
              {...form.register('statementNumber')}
            />
          </Field>

          <Field id="bank-reference" label="Poziv na broj" error={errors.bankReference?.message}>
            <Input
              id="bank-reference"
              placeholder="npr. SRV-1001"
              disabled={isPending}
              aria-invalid={Boolean(errors.bankReference)}
              {...form.register('bankReference')}
            />
          </Field>
        </div>

        <Field id="note" label="Svrha / opis sa izvoda" error={errors.note?.message}>
          <Input
            id="note"
            placeholder="npr. Plaćanje servisa"
            disabled={isPending}
            aria-invalid={Boolean(errors.note)}
            {...form.register('note')}
          />
        </Field>

        <details className="group rounded-lg border" open={hasDetails}>
          <summary className="cursor-pointer list-none px-3 py-2.5 text-sm font-medium">
            <span className="text-muted-foreground mr-1 inline-block transition-transform group-open:rotate-90">
              ›
            </span>
            Više detalja{' '}
            <span className="text-muted-foreground font-normal">
              (kategorija, vozilo, vozač, relacija, ugovor)
            </span>
          </summary>
          <div className="grid gap-4 border-t p-3 sm:grid-cols-2">
            <Controller
              control={form.control}
              name="category"
              render={({ field }) => (
                <Field id="statement-category" label="Kategorija" error={errors.category?.message}>
                  <Select value={field.value} onValueChange={field.onChange} disabled={isPending}>
                    <SelectTrigger id="statement-category" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TRANSACTION_CATEGORIES.map((value) => (
                        <SelectItem key={value} value={value}>
                          {TRANSACTION_CATEGORY_LABELS[value]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
            />

            <Field id="route" label="Relacija / opis posla" error={errors.route?.message}>
              <Input
                id="route"
                disabled={isPending}
                aria-invalid={Boolean(errors.route)}
                {...form.register('route')}
              />
            </Field>

            <Controller
              control={form.control}
              name="vehicleId"
              render={({ field }) => (
                <Field id="vehicleId" label="Vozilo" error={errors.vehicleId?.message}>
                  <Select
                    value={field.value || NONE}
                    onValueChange={(value) => field.onChange(value === NONE ? '' : value)}
                    disabled={isPending || vehiclesQuery.isPending}
                  >
                    <SelectTrigger id="vehicleId" className="w-full">
                      <SelectValue placeholder="Nije vezano" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Nije vezano</SelectItem>
                      {vehicles.map((vehicle) => (
                        <SelectItem key={vehicle.id} value={vehicle.id}>
                          {vehicleLabel(vehicle)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
            />

            <Controller
              control={form.control}
              name="driverId"
              render={({ field }) => (
                <Field id="driverId" label="Vozač" error={errors.driverId?.message}>
                  <Select
                    value={field.value || NONE}
                    onValueChange={(value) => field.onChange(value === NONE ? '' : value)}
                    disabled={isPending || driversQuery.isPending}
                  >
                    <SelectTrigger id="driverId" className="w-full">
                      <SelectValue placeholder="Nije vezano" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Nije vezano</SelectItem>
                      {drivers.map((driver) => (
                        <SelectItem key={driver.id} value={driver.id}>
                          {driver.firstName} {driver.lastName}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
            />

            <Field id="contractId" label="Ugovor / veza" error={errors.contractId?.message}>
              <Input
                id="contractId"
                disabled={isPending}
                aria-invalid={Boolean(errors.contractId)}
                {...form.register('contractId')}
              />
            </Field>
          </div>
        </details>
      </form>

      <SheetFooter className="flex-row justify-end gap-2 border-t px-6 py-3">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={isPending}>
          Otkaži
        </Button>
        <Button type="submit" form={FORM_ID} variant="outline" disabled={isPending}>
          Sačuvaj
        </Button>
        <Button type="button" disabled={isPending} onClick={() => void save(true)()}>
          {isPending ? 'Čuvanje…' : 'Sačuvaj i poveži'}
          <ArrowRight className="size-4" aria-hidden />
        </Button>
      </SheetFooter>
    </>
  );
}
