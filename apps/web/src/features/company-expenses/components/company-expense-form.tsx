'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  COMPANY_EXPENSE_VAT_RATE_LABELS,
  COMPANY_EXPENSE_VAT_RATES,
  COMPANY_EXPENSE_SCOPE_LABELS,
  splitCompanyExpenseAmount,
  type CompanyExpenseDto,
  type CompanyExpenseScope,
  type CompanyExpenseVatRate,
  companyExpenseVatRateFor,
} from '@rental-admin/shared';
import { useEffect } from 'react';
import { Controller, useForm, useWatch, type Resolver } from 'react-hook-form';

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
import { Textarea } from '@/components/ui/textarea';
import { useCreateCompanyExpense } from '@/features/company-expenses/hooks/use-create-company-expense';
import { useUpdateCompanyExpense } from '@/features/company-expenses/hooks/use-update-company-expense';
import {
  companyExpenseFormSchema,
  EMPTY_COMPANY_EXPENSE_FORM,
  toCompanyExpenseFormValues,
  toCompanyExpenseWriteRequest,
  type CompanyExpenseFormValues,
} from '@/features/company-expenses/schemas/company-expense-form-schema';
import { PaymentMethodSelect } from '@/features/transactions/components/payment-method-select';
import { SupplierNameInput } from '@/features/suppliers/components/supplier-name-input';
import { useAllVehicles } from '@/features/vehicles/hooks/use-all-vehicles';
import { vehicleLabel } from '@/features/vehicles/lib/vehicle';
import { formatMoney } from '@/lib/format';
import { sortAlphabetically } from '@/lib/sort-options';
import { cn } from '@/lib/utils';

interface CompanyExpenseFormProps {
  expense?: CompanyExpenseDto;
  defaultVehicleId?: string;
  /** Bumped to scroll to and focus the supply date, e.g. from "Nedostaje" in the table. */
  supplyDateFocusRequest?: number;
  onDone: () => void;
}

interface FieldProps {
  id: string;
  label: string;
  error?: string;
  children: React.ReactNode;
}

const EXPENSE_SCOPE_OPTIONS: Array<{
  value: CompanyExpenseScope;
  description: string;
}> = [
  { value: 'COMMON', description: 'Opšti trošak firme' },
  { value: 'VEHICLE', description: 'Trošak vozila i kilometraža' },
  { value: 'SUBCONTRACTOR', description: 'Prevoz je izvršio drugi prevoznik' },
  { value: 'BANK', description: 'Naknade, kamate i održavanje računa' },
];

const FORM_ID = 'company-expense-form';

function Field({ id, label, error, children }: FieldProps) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? <p className="text-destructive text-xs">{error}</p> : null}
    </div>
  );
}

function CompanyExpenseForm({
  expense,
  defaultVehicleId,
  supplyDateFocusRequest = 0,
  onDone,
}: CompanyExpenseFormProps) {
  const isEdit = Boolean(expense);
  const createMutation = useCreateCompanyExpense();
  const updateMutation = useUpdateCompanyExpense();
  const isPending = createMutation.isPending || updateMutation.isPending;

  useEffect(() => {
    if (supplyDateFocusRequest === 0) {
      return;
    }

    const input = document.getElementById('supplyDate');
    input?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    input?.focus({ preventScroll: true });
  }, [supplyDateFocusRequest]);

  const vehiclesQuery = useAllVehicles();
  const vehicles = sortAlphabetically(vehiclesQuery.data?.vehicles ?? [], vehicleLabel);

  const form = useForm<CompanyExpenseFormValues>({
    resolver: zodResolver(companyExpenseFormSchema) as Resolver<CompanyExpenseFormValues>,
    defaultValues: expense
      ? toCompanyExpenseFormValues(expense)
      : {
          ...EMPTY_COMPANY_EXPENSE_FORM,
          scope: defaultVehicleId ? 'VEHICLE' : 'COMMON',
          vehicleId: defaultVehicleId ?? '',
        },
  });
  const errors = form.formState.errors;
  const vehicleId = useWatch({ control: form.control, name: 'vehicleId' });
  const scope = useWatch({ control: form.control, name: 'scope' });
  const supplier = useWatch({ control: form.control, name: 'supplier' });
  const amount = useWatch({ control: form.control, name: 'amount' });
  const paymentMethod = useWatch({ control: form.control, name: 'paymentMethod' });
  const isCash = paymentMethod === 'CASH';
  // Cash is booked without VAT; the chosen rate is kept so switching back to "Račun" restores it.
  const vatRate = companyExpenseVatRateFor(
    paymentMethod,
    useWatch({ control: form.control, name: 'vatRate' }),
  );
  const isVehicleExpense = scope === 'VEHICLE';
  const selectedVehicle = vehicles.find((vehicle) => vehicle.id === vehicleId) ?? null;
  const knownMileage = selectedVehicle?.currentMileage ?? null;

  // A new expense opened from a vehicle starts with that vehicle's known odometer.
  useEffect(() => {
    if (!isEdit && knownMileage !== null && form.getValues('odometerKm') === null) {
      form.setValue('odometerKm', knownMileage);
    }
  }, [form, isEdit, knownMileage]);
  const splitPreview =
    typeof amount === 'number' && Number.isFinite(amount) && amount > 0
      ? splitCompanyExpenseAmount(amount, vatRate)
      : null;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const body = toCompanyExpenseWriteRequest(values);

      if (expense) {
        await updateMutation.mutateAsync({ expenseId: expense.id, body });
      } else {
        await createMutation.mutateAsync(body);
      }

      onDone();
    } catch {
      // The mutation reports the failure as a toast.
    }
  });

  return (
    <>
      <form
        id={FORM_ID}
        onSubmit={onSubmit}
        noValidate
        className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain p-6"
      >
        <FormSection title="Račun">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field id="supplier" label="Dobavljač" error={errors.supplier?.message}>
                <SupplierNameInput
                  id="supplier"
                  disabled={isPending}
                  ariaInvalid={Boolean(errors.supplier)}
                  value={supplier}
                  onChange={(value) => form.setValue('supplier', value, { shouldValidate: true })}
                  onBlur={() => form.trigger('supplier')}
                />
              </Field>
            </div>
            <Field id="invoiceNumber" label="Broj računa" error={errors.invoiceNumber?.message}>
              <Input
                id="invoiceNumber"
                disabled={isPending}
                aria-invalid={Boolean(errors.invoiceNumber)}
                {...form.register('invoiceNumber')}
              />
            </Field>
            <Field
              id="dueDate"
              label="Rok plaćanja (nije obavezno)"
              error={errors.dueDate?.message}
            >
              <Controller
                control={form.control}
                name="dueDate"
                render={({ field }) => (
                  <DateField
                    id="dueDate"
                    value={field.value}
                    onChange={field.onChange}
                    disabled={isPending}
                    aria-invalid={Boolean(errors.dueDate)}
                  />
                )}
              />
            </Field>
            <Field id="issuedAt" label="Datum izdavanja računa" error={errors.issuedAt?.message}>
              <Controller
                control={form.control}
                name="issuedAt"
                render={({ field }) => (
                  <DateField
                    id="issuedAt"
                    value={field.value}
                    onChange={(value) => {
                      field.onChange(value);

                      if (!form.getValues('supplyDate')) {
                        form.setValue('supplyDate', value, {
                          shouldDirty: true,
                          shouldValidate: true,
                        });
                      }
                    }}
                    disabled={isPending}
                    aria-invalid={Boolean(errors.issuedAt)}
                  />
                )}
              />
            </Field>
            <Field id="supplyDate" label="Datum prometa" error={errors.supplyDate?.message}>
              <Controller
                control={form.control}
                name="supplyDate"
                render={({ field }) => (
                  <DateField
                    id="supplyDate"
                    value={field.value}
                    onChange={field.onChange}
                    disabled={isPending}
                    aria-invalid={Boolean(errors.supplyDate)}
                  />
                )}
              />
            </Field>
          </div>
        </FormSection>

        <FormSection title="Iznos i plaćanje">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="amount" label="Iznos sa PDV-om (RSD)" error={errors.amount?.message}>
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
            <Controller
              control={form.control}
              name="vatRate"
              render={({ field }) => (
                <Field id="vatRate" label="PDV" error={errors.vatRate?.message}>
                  <Select
                    value={String(isCash ? 0 : field.value)}
                    onValueChange={(value) =>
                      field.onChange(Number(value) as CompanyExpenseVatRate)
                    }
                    disabled={isPending || isCash}
                  >
                    <SelectTrigger id="vatRate" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {COMPANY_EXPENSE_VAT_RATES.map((rate) => (
                        <SelectItem key={rate} value={String(rate)}>
                          {COMPANY_EXPENSE_VAT_RATE_LABELS[rate]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {isCash ? (
                    <p className="text-muted-foreground text-xs">Keš trošak se vodi bez PDV-a.</p>
                  ) : null}
                </Field>
              )}
            />
            {splitPreview ? (
              <p className="text-muted-foreground sm:col-span-2 text-sm">
                Bez PDV-a {formatMoney(splitPreview.amountWithoutVat)} · PDV{' '}
                {formatMoney(splitPreview.vatAmount)}
              </p>
            ) : null}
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
          </div>
        </FormSection>

        <FormSection title="Na šta se odnosi">
          <div className="grid gap-4 sm:grid-cols-2">
            <Controller
              control={form.control}
              name="scope"
              render={({ field }) => (
                <div className="space-y-1.5 sm:col-span-2">
                  <Label id="expense-scope-label">Vrsta troška</Label>
                  <div
                    role="radiogroup"
                    aria-labelledby="expense-scope-label"
                    className="grid grid-cols-2 gap-2"
                  >
                    {EXPENSE_SCOPE_OPTIONS.map((option) => {
                      const isSelected = field.value === option.value;

                      return (
                        <button
                          key={option.value}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          disabled={isPending}
                          onClick={() => {
                            field.onChange(option.value);

                            if (option.value !== 'VEHICLE') {
                              form.setValue('vehicleId', '', { shouldValidate: true });
                              form.setValue('odometerKm', null, { shouldValidate: true });
                            }
                          }}
                          className={cn(
                            'hover:bg-muted/70 focus-visible:border-ring focus-visible:ring-ring/50 rounded-lg border p-3 text-left outline-none transition-colors focus-visible:ring-3 disabled:pointer-events-none disabled:opacity-50',
                            isSelected ? 'border-primary bg-primary/5' : 'border-border',
                          )}
                        >
                          <span className="block text-sm font-medium">
                            {COMPANY_EXPENSE_SCOPE_LABELS[option.value]}
                          </span>
                          <span className="text-muted-foreground mt-1 block text-xs">
                            {option.description}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {errors.scope?.message ? (
                    <p className="text-destructive text-xs">{errors.scope.message}</p>
                  ) : null}
                </div>
              )}
            />
            {isVehicleExpense ? (
              <Field id="expenseVehicle" label="Vozilo" error={errors.vehicleId?.message}>
                <Select
                  value={vehicleId}
                  onValueChange={(value) => {
                    form.setValue('vehicleId', value, { shouldValidate: true });
                    const picked = vehicles.find((vehicle) => vehicle.id === value);

                    // Suggest the odometer we already know; the user corrects it if needed.
                    if (picked) {
                      form.setValue('odometerKm', picked.currentMileage, {
                        shouldValidate: form.formState.isSubmitted,
                      });
                    }
                  }}
                  disabled={isPending || vehiclesQuery.isPending}
                >
                  <SelectTrigger id="expenseVehicle" className="w-full">
                    <SelectValue placeholder="Izaberi vozilo" />
                  </SelectTrigger>
                  <SelectContent>
                    {vehicles.map((vehicle) => (
                      <SelectItem key={vehicle.id} value={vehicle.id}>
                        {vehicleLabel(vehicle)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : null}
            {isVehicleExpense ? (
              <Field id="odometerKm" label="Kilometraža vozila" error={errors.odometerKm?.message}>
                <Input
                  id="odometerKm"
                  type="number"
                  inputMode="numeric"
                  disabled={isPending}
                  aria-invalid={Boolean(errors.odometerKm)}
                  {...form.register('odometerKm', { valueAsNumber: true })}
                />
                {knownMileage !== null && !errors.odometerKm ? (
                  <p className="text-muted-foreground text-xs">
                    Trenutno stanje iz evidencije: {knownMileage.toLocaleString('sr-RS')} km
                  </p>
                ) : null}
              </Field>
            ) : null}
          </div>
          <Field id="description" label="Opis troška" error={errors.description?.message}>
            <Textarea
              id="description"
              disabled={isPending}
              rows={3}
              aria-invalid={Boolean(errors.description)}
              {...form.register('description')}
            />
          </Field>
        </FormSection>
      </form>

      <SheetFooter className="flex-row justify-end gap-2 border-t px-6 py-3">
        <Button type="button" variant="ghost" onClick={onDone} disabled={isPending}>
          Otkaži
        </Button>
        <Button type="submit" form={FORM_ID} disabled={isPending}>
          {isPending ? 'Čuvanje…' : isEdit ? 'Sačuvaj izmene' : 'Dodaj trošak'}
        </Button>
      </SheetFooter>
    </>
  );
}

function FormSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
        {title}
      </h3>
      {children}
    </section>
  );
}

/** New or edited expense in the side panel; the list stays visible behind it. */
export function CompanyExpenseSheet({
  open,
  expense,
  defaultVehicleId,
  supplyDateFocusRequest,
  onOpenChange,
}: {
  open: boolean;
  expense?: CompanyExpenseDto;
  defaultVehicleId?: string;
  supplyDateFocusRequest?: number;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
      >
        <SheetHeader className="border-b px-6 py-4 pr-12">
          <SheetTitle>{expense ? 'Izmena troška' : 'Novi trošak'}</SheetTitle>
          <SheetDescription>
            {expense ? expense.supplier : 'Račun dobavljača ili keš trošak.'}
          </SheetDescription>
        </SheetHeader>
        {open ? (
          <CompanyExpenseForm
            key={expense?.id ?? 'new'}
            expense={expense}
            defaultVehicleId={defaultVehicleId}
            supplyDateFocusRequest={supplyDateFocusRequest}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
