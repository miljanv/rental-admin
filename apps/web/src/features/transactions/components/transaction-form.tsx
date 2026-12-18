'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  CURRENCIES,
  CURRENCY_LABELS,
  TRANSACTION_CATEGORIES,
  TRANSACTION_CATEGORY_LABELS,
  toDinars,
  type PaymentMethod,
  type TransactionDto,
  type TransactionWriteRequest,
} from '@rental-admin/shared';
import { useEffect } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { DateField } from '@/components/common/date-field';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAllDrivers } from '@/features/drivers/hooks/use-all-drivers';
import { PartnerNameInput } from '@/features/partners/components/partner-name-input';
import { PaymentMethodSelect } from '@/features/transactions/components/payment-method-select';
import { SupplierNameInput } from '@/features/transactions/components/supplier-name-input';
import { useCreateTransaction } from '@/features/transactions/hooks/use-create-transaction';
import { useUpdateTransaction } from '@/features/transactions/hooks/use-update-transaction';
import {
  EMPTY_TRANSACTION_FORM,
  transactionFormSchema,
  type TransactionFormValues,
} from '@/features/transactions/schemas/transaction-form-schema';
import { useAllVehicles } from '@/features/vehicles/hooks/use-all-vehicles';
import { vehicleLabel } from '@/features/vehicles/lib/vehicle';
import { formatMoney } from '@/lib/format';
import { sortAlphabetically } from '@/lib/sort-options';
import { cn } from '@/lib/utils';

interface TransactionFormProps {
  transaction?: TransactionDto;
  onDone: () => void;
  fixedPaymentMethod?: PaymentMethod;
}

const FORM_ID = 'transaction-form';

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

const positiveNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;

function TransactionForm({ transaction, onDone, fixedPaymentMethod }: TransactionFormProps) {
  const isEdit = Boolean(transaction);
  const createMutation = useCreateTransaction();
  const updateMutation = useUpdateTransaction();
  const isPending = createMutation.isPending || updateMutation.isPending;

  const vehiclesQuery = useAllVehicles();
  const driversQuery = useAllDrivers();
  const vehicles = sortAlphabetically(vehiclesQuery.data?.vehicles ?? [], vehicleLabel);
  const drivers = sortAlphabetically(
    driversQuery.data?.drivers ?? [],
    (driver) => `${driver.firstName} ${driver.lastName}`,
  );

  const form = useForm<TransactionFormValues, unknown, TransactionWriteRequest>({
    resolver: zodResolver(transactionFormSchema),
    defaultValues: transaction
      ? {
          type: transaction.type,
          category: transaction.category,
          amount: transaction.amount,
          occurredAt: transaction.occurredAt,
          paymentMethod: fixedPaymentMethod ?? transaction.paymentMethod,
          note: transaction.note ?? '',
          supplier: transaction.supplier ?? '',
          partner: transaction.partner ?? '',
          partnerId: transaction.partnerId ?? '',
          route: transaction.route ?? '',
          vehicleId: transaction.vehicle?.id ?? '',
          driverId: transaction.driver?.id ?? '',
          contractId: transaction.contractId ?? '',
          isAdvance: transaction.isAdvance,
          currency: transaction.currency,
          currencyAmount: transaction.currencyAmount ?? '',
          exchangeRate: transaction.exchangeRate ?? '',
        }
      : {
          ...EMPTY_TRANSACTION_FORM,
          paymentMethod: fixedPaymentMethod ?? EMPTY_TRANSACTION_FORM.paymentMethod,
        },
  });

  const isAdvance = useWatch({ control: form.control, name: 'isAdvance' });
  const currency = useWatch({ control: form.control, name: 'currency' }) ?? 'RSD';
  const currencyAmount = positiveNumber(
    useWatch({ control: form.control, name: 'currencyAmount' }),
  );
  const exchangeRate = positiveNumber(useWatch({ control: form.control, name: 'exchangeRate' }));
  const isForeign = currency !== 'RSD';
  const canUseForeign = !isAdvance && fixedPaymentMethod !== 'CASH';
  const dinarValue =
    isForeign && currencyAmount && exchangeRate ? toDinars(currencyAmount, exchangeRate) : null;
  const errors = form.formState.errors;

  // EUR payments: the dinar amount always follows the EUR amount and the payment-day rate.
  useEffect(() => {
    if (dinarValue != null) {
      form.setValue('amount', dinarValue, { shouldValidate: form.formState.isSubmitted });
    }
  }, [dinarValue, form]);

  // Advances and cash stay in dinars.
  useEffect(() => {
    if (!canUseForeign && isForeign) {
      form.setValue('currency', 'RSD');
    }
  }, [canUseForeign, isForeign, form]);

  const onSubmit = form.handleSubmit(async (values) => {
    const inCurrency = canUseForeign ? values : { ...values, currency: 'RSD' as const };
    const withPaymentMethod = fixedPaymentMethod
      ? { ...inCurrency, paymentMethod: fixedPaymentMethod }
      : inCurrency;
    const payload: TransactionWriteRequest = isAdvance
      ? { ...withPaymentMethod, type: 'EXPENSE' }
      : withPaymentMethod;

    try {
      if (transaction) {
        await updateMutation.mutateAsync({ id: transaction.id, body: payload });
      } else {
        await createMutation.mutateAsync(payload);
      }

      onDone();
    } catch {
      // The mutation reports the failure as a toast.
    }
  });

  const type = useWatch({ control: form.control, name: 'type' });
  const kind: 'INCOME' | 'EXPENSE' | 'ADVANCE' = isAdvance ? 'ADVANCE' : type;
  const otherPartyFilled = Boolean(
    kind === 'INCOME' ? transaction?.supplier : transaction?.partner,
  );
  const hasDetails = Boolean(
    otherPartyFilled || transaction?.route || transaction?.vehicle || transaction?.driver,
  );

  const setKind = (next: typeof kind) => {
    form.setValue('isAdvance', next === 'ADVANCE', { shouldDirty: true });
    form.setValue('type', next === 'INCOME' ? 'INCOME' : 'EXPENSE', { shouldDirty: true });
  };

  const supplierField = (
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
            placeholder={kind === 'ADVANCE' ? 'NIS, OMV…' : 'Kome je plaćeno'}
            disabled={isPending}
            ariaInvalid={Boolean(errors.supplier)}
          />
        </Field>
      )}
    />
  );
  const partnerField = (
    <Controller
      control={form.control}
      name="partner"
      render={({ field }) => (
        <Field
          id="partner"
          label={kind === 'INCOME' ? 'Kupac' : 'Kupac / partner'}
          error={errors.partner?.message}
        >
          <PartnerNameInput
            id="partner"
            value={field.value ?? ''}
            onChange={field.onChange}
            onPartnerIdChange={(partnerId) =>
              form.setValue('partnerId', partnerId, { shouldDirty: true })
            }
            onBlur={field.onBlur}
            placeholder={kind === 'INCOME' ? 'Ko je platio' : 'Agencija, naručilac…'}
            disabled={isPending}
            ariaInvalid={Boolean(errors.partner)}
          />
        </Field>
      )}
    />
  );

  return (
    <>
      <form
        id={FORM_ID}
        onSubmit={onSubmit}
        noValidate
        className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-6"
      >
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="Vrsta">
          {(
            [
              ['INCOME', '+ Prihod', 'Novac je stigao', 'emerald'],
              ['EXPENSE', '− Rashod', 'Novac je otišao', 'rose'],
              ['ADVANCE', 'Avans', 'Dobavljaču goriva', 'amber'],
            ] as const
          ).map(([value, label, hint, tone]) => (
            <button
              key={value}
              type="button"
              aria-pressed={kind === value}
              disabled={isPending}
              onClick={() => setKind(value)}
              className={cn(
                'rounded-lg border-2 px-3 py-2.5 text-left transition-colors',
                kind !== value && 'border-border hover:bg-muted/60',
                kind === value && tone === 'emerald' && 'border-emerald-500 bg-emerald-500/10',
                kind === value && tone === 'rose' && 'border-rose-500 bg-rose-500/10',
                kind === value && tone === 'amber' && 'border-amber-500 bg-amber-500/10',
              )}
            >
              <span
                className={cn(
                  'block text-sm font-semibold',
                  tone === 'emerald' && 'text-emerald-700 dark:text-emerald-400',
                  tone === 'rose' && 'text-rose-700 dark:text-rose-400',
                  tone === 'amber' && 'text-amber-700 dark:text-amber-400',
                )}
              >
                {label}
              </span>
              <span className="text-muted-foreground text-xs">{hint}</span>
            </button>
          ))}
        </div>
        {kind === 'ADVANCE' ? (
          <p className="text-muted-foreground -mt-2 text-xs">
            Uplata dobavljaču unapred (npr. NIS, OMV). Razdužuje se kad stigne konačna faktura.
          </p>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          {isForeign && canUseForeign ? (
            <>
              <Field
                id="currencyAmount"
                label="Iznos (EUR)"
                error={errors.currencyAmount?.message ?? errors.amount?.message}
              >
                <Input
                  id="currencyAmount"
                  type="number"
                  step="0.01"
                  inputMode="decimal"
                  disabled={isPending}
                  aria-invalid={Boolean(errors.currencyAmount)}
                  className="text-base font-semibold tabular-nums"
                  {...form.register('currencyAmount', { valueAsNumber: true })}
                />
              </Field>
              <Field
                id="exchangeRate"
                label="Kurs na dan uplate"
                error={errors.exchangeRate?.message}
              >
                <Input
                  id="exchangeRate"
                  type="number"
                  step="0.0001"
                  inputMode="decimal"
                  placeholder="npr. 117,2000"
                  disabled={isPending}
                  aria-invalid={Boolean(errors.exchangeRate)}
                  {...form.register('exchangeRate', { valueAsNumber: true })}
                />
                <p className="text-muted-foreground text-xs">
                  U dinarima: {dinarValue != null ? formatMoney(dinarValue) : '—'}. Evri ostaju na
                  deviznom računu.
                </p>
              </Field>
            </>
          ) : (
            <Field id="amount" label="Iznos (RSD)" error={errors.amount?.message}>
              <Input
                id="amount"
                type="number"
                step="0.01"
                inputMode="decimal"
                disabled={isPending}
                aria-invalid={Boolean(errors.amount)}
                className="text-base font-semibold tabular-nums"
                {...form.register('amount', { valueAsNumber: true })}
              />
            </Field>
          )}

          <Field id="occurredAt" label="Datum" error={errors.occurredAt?.message}>
            <Controller
              control={form.control}
              name="occurredAt"
              render={({ field }) => (
                <DateField
                  id="occurredAt"
                  value={field.value}
                  onChange={field.onChange}
                  disabled={isPending}
                  aria-invalid={Boolean(errors.occurredAt)}
                />
              )}
            />
          </Field>

          {fixedPaymentMethod ? null : (
            <Controller
              control={form.control}
              name="paymentMethod"
              render={({ field }) => (
                <Field
                  id="paymentMethod"
                  label="Način plaćanja"
                  error={errors.paymentMethod?.message}
                >
                  <PaymentMethodSelect
                    id="paymentMethod"
                    value={field.value}
                    onChange={field.onChange}
                    disabled={isPending}
                  />
                </Field>
              )}
            />
          )}

          {canUseForeign ? (
            <Controller
              control={form.control}
              name="currency"
              render={({ field }) => (
                <Field id="currency" label="Valuta" error={errors.currency?.message}>
                  <Select
                    value={field.value ?? 'RSD'}
                    onValueChange={(value) => {
                      field.onChange(value);
                      if (value !== 'RSD') {
                        form.setValue('paymentMethod', 'ACCOUNT');
                      }
                    }}
                    disabled={isPending}
                  >
                    <SelectTrigger id="currency" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CURRENCIES.map((value) => (
                        <SelectItem key={value} value={value}>
                          {CURRENCY_LABELS[value]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
            />
          ) : null}
        </div>

        {kind === 'INCOME' ? partnerField : supplierField}

        <Field id="note" label="Opis" error={errors.note?.message}>
          <Input
            id="note"
            placeholder="Za šta je plaćeno"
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
              (kategorija, {kind === 'INCOME' ? 'dobavljač' : 'kupac'}, relacija, vozilo, vozač)
            </span>
          </summary>
          <div className="grid gap-4 border-t p-3 sm:grid-cols-2">
            <Controller
              control={form.control}
              name="category"
              render={({ field }) => (
                <Field id="category" label="Kategorija" error={errors.category?.message}>
                  <Select value={field.value} onValueChange={field.onChange} disabled={isPending}>
                    <SelectTrigger id="category" className="w-full">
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

            {kind === 'INCOME' ? supplierField : partnerField}

            <Field id="route" label="Relacija" error={errors.route?.message}>
              <Input
                id="route"
                placeholder="NS–BG, lokalni prevoz…"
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
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Bez vozila</SelectItem>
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
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Bez vozača</SelectItem>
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
          </div>
        </details>
      </form>

      <SheetFooter className="flex-row justify-end gap-2 border-t px-6 py-3">
        <Button type="button" variant="ghost" onClick={onDone} disabled={isPending}>
          Otkaži
        </Button>
        <Button type="submit" form={FORM_ID} disabled={isPending}>
          {isPending ? 'Čuvanje…' : isEdit ? 'Sačuvaj izmene' : 'Sačuvaj'}
        </Button>
      </SheetFooter>
    </>
  );
}

/** A manual (or cash) transaction, typed in the side panel like a statement row. */
export function TransactionSheet({
  open,
  transaction,
  onOpenChange,
  fixedPaymentMethod,
  title,
  description,
}: {
  open: boolean;
  transaction?: TransactionDto;
  onOpenChange: (open: boolean) => void;
  fixedPaymentMethod?: PaymentMethod;
  title?: string;
  description?: string;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
      >
        <SheetHeader className="border-b px-6 py-4 pr-12">
          <SheetTitle>
            {title ?? (transaction ? 'Izmena transakcije' : 'Nova transakcija')}
          </SheetTitle>
          <SheetDescription>
            {description ?? 'Ručni unos van izvoda i automatskih knjiženja.'}
          </SheetDescription>
        </SheetHeader>
        {open ? (
          <TransactionForm
            key={transaction?.id ?? 'new'}
            transaction={transaction}
            fixedPaymentMethod={fixedPaymentMethod}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
