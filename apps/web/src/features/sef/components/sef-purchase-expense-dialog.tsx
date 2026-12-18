'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  COMPANY_EXPENSE_SCOPE_LABELS,
  COMPANY_EXPENSE_SCOPES,
  sefPurchaseInvoiceExpenseSchema,
  type CompanyExpenseScope,
  type SefPurchaseInvoiceDto,
  type SefPurchaseInvoiceExpenseInput,
  type SefPurchaseInvoiceExpenseRequest,
} from '@rental-admin/shared';
import { useEffect } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { ErrorState } from '@/components/common/error-state';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import {
  useCreateExpenseFromSefPurchaseInvoice,
  useSefPurchaseExpenseDraft,
} from '@/features/sef/hooks/use-sef-purchase-invoices';
import { PaymentMethodSelect } from '@/features/transactions/components/payment-method-select';
import { useAllVehicles } from '@/features/vehicles/hooks/use-all-vehicles';
import { vehicleLabel } from '@/features/vehicles/lib/vehicle';
import { formatDate, formatMoney } from '@/lib/format';
import { sortAlphabetically } from '@/lib/sort-options';

const EMPTY: SefPurchaseInvoiceExpenseInput = {
  description: '',
  paymentMethod: 'ACCOUNT',
  scope: 'COMMON',
  vehicleId: '',
  odometerKm: null,
  allVehicles: false,
};

/** Picker value for a bill that covers the whole fleet. */
const ALL_VEHICLES = '__all__';

interface SefPurchaseExpenseDialogProps {
  invoice: SefPurchaseInvoiceDto | null;
  onClose: () => void;
}

/** Books an incoming SEF invoice as an expense with SEF's own number, dates and amounts. */
export function SefPurchaseExpenseDialog({ invoice, onClose }: SefPurchaseExpenseDialogProps) {
  const draft = useSefPurchaseExpenseDraft(invoice?.id ?? null);
  const create = useCreateExpenseFromSefPurchaseInvoice();
  const vehiclesQuery = useAllVehicles();
  const vehicles = sortAlphabetically(vehiclesQuery.data?.vehicles ?? [], vehicleLabel);
  const form = useForm<SefPurchaseInvoiceExpenseInput, unknown, SefPurchaseInvoiceExpenseRequest>({
    resolver: zodResolver(sefPurchaseInvoiceExpenseSchema),
    defaultValues: EMPTY,
  });
  const { errors } = form.formState;
  const scope = useWatch({ control: form.control, name: 'scope' });
  const vehicleId = useWatch({ control: form.control, name: 'vehicleId' });
  const allVehicles = useWatch({ control: form.control, name: 'allVehicles' });
  const selectedVehicle = vehicles.find((vehicle) => vehicle.id === vehicleId) ?? null;

  useEffect(() => {
    if (draft.data) {
      form.reset({ ...EMPTY, description: draft.data.description });
    }
  }, [draft.data, form]);

  const onSubmit = form.handleSubmit((body) => {
    if (!invoice) {
      return;
    }

    create.mutate({ invoiceId: invoice.id, body }, { onSuccess: onClose });
  });

  return (
    <Dialog
      open={invoice !== null}
      onOpenChange={(open) => !open && !create.isPending && onClose()}
    >
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Prebaci u troškove</DialogTitle>
          <DialogDescription>
            Dobavljač, broj, datumi i iznosi preuzimaju se sa SEF-a. Izaberite vrstu troška i način
            plaćanja.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 overflow-y-auto px-6 pb-6">
          {draft.isError ? (
            <ErrorState
              error={draft.error}
              title="Račun nije učitan sa SEF-a"
              retryLabel="Pokušaj ponovo"
              retryingLabel="Učitavanje…"
              onRetry={() => void draft.refetch()}
              isRetrying={draft.isFetching}
            />
          ) : !draft.data ? (
            <div className="space-y-3">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          ) : (
            <form id="sef-expense-form" onSubmit={onSubmit} noValidate className="space-y-5">
              <dl className="bg-muted/40 grid gap-x-4 gap-y-2 rounded-lg border p-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-muted-foreground text-xs">Dobavljač</dt>
                  <dd className="font-medium">{draft.data.supplierName}</dd>
                  {draft.data.supplierExists ? null : (
                    <dd className="text-muted-foreground text-xs">
                      Novi dobavljač: biće dodat u šifarnik sa podacima sa računa (PIB, matični
                      broj, adresa, e-mejl).
                    </dd>
                  )}
                  {draft.data.supplierBankAccount ? (
                    <dd className="text-muted-foreground text-xs">
                      Tekući račun {draft.data.supplierBankAccount}
                      {draft.data.supplierBankAccountKnown
                        ? ' (već upisan)'
                        : ': biće upisan kod dobavljača.'}
                    </dd>
                  ) : null}
                </div>
                <div>
                  <dt className="text-muted-foreground text-xs">Broj računa</dt>
                  <dd className="font-medium">{draft.data.invoiceNumber}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground text-xs">Datum izdavanja / prometa</dt>
                  <dd>
                    {formatDate(draft.data.issuedAt)} / {formatDate(draft.data.supplyDate)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground text-xs">Iznos</dt>
                  <dd className="font-medium">{formatMoney(draft.data.grossAmount)}</dd>
                  <dd className="text-muted-foreground text-xs">
                    Bez PDV-a {formatMoney(draft.data.netAmount)} · PDV{' '}
                    {formatMoney(draft.data.vatAmount)}
                  </dd>
                </div>
              </dl>

              <div className="grid gap-4 sm:grid-cols-2">
                <Controller
                  control={form.control}
                  name="scope"
                  render={({ field }) => (
                    <div className="space-y-1.5">
                      <Label htmlFor="sef-expense-scope">Vrsta troška</Label>
                      <Select
                        value={field.value}
                        onValueChange={(value) => {
                          field.onChange(value as CompanyExpenseScope);

                          if (value !== 'VEHICLE') {
                            form.setValue('vehicleId', '');
                            form.setValue('odometerKm', null);
                            form.setValue('allVehicles', false);
                          }
                        }}
                        disabled={create.isPending}
                      >
                        <SelectTrigger id="sef-expense-scope" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {COMPANY_EXPENSE_SCOPES.map((value) => (
                            <SelectItem key={value} value={value}>
                              {COMPANY_EXPENSE_SCOPE_LABELS[value]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                />

                <Controller
                  control={form.control}
                  name="paymentMethod"
                  render={({ field }) => (
                    <div className="space-y-1.5">
                      <Label htmlFor="sef-expense-payment">Način plaćanja</Label>
                      <PaymentMethodSelect
                        id="sef-expense-payment"
                        value={field.value ?? ''}
                        onChange={field.onChange}
                        disabled={create.isPending}
                      />
                      {errors.paymentMethod ? (
                        <p className="text-destructive text-xs">{errors.paymentMethod.message}</p>
                      ) : null}
                    </div>
                  )}
                />

                {scope === 'VEHICLE' ? (
                  <>
                    <Controller
                      control={form.control}
                      name="vehicleId"
                      render={({ field }) => (
                        <div className="space-y-1.5">
                          <Label htmlFor="sef-expense-vehicle">Vozilo</Label>
                          <Select
                            value={allVehicles ? ALL_VEHICLES : (field.value ?? '')}
                            onValueChange={(value) => {
                              if (value === ALL_VEHICLES) {
                                field.onChange('');
                                form.setValue('allVehicles', true);
                                form.setValue('odometerKm', null);
                                return;
                              }

                              form.setValue('allVehicles', false);
                              field.onChange(value);
                              const picked = vehicles.find((vehicle) => vehicle.id === value);

                              // Suggest the odometer we already know; the user corrects it if needed.
                              if (picked) {
                                form.setValue('odometerKm', picked.currentMileage, {
                                  shouldValidate: form.formState.isSubmitted,
                                });
                              }
                            }}
                            disabled={create.isPending || vehiclesQuery.isPending}
                          >
                            <SelectTrigger id="sef-expense-vehicle" className="w-full">
                              <SelectValue placeholder="Izaberi vozilo" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value={ALL_VEHICLES}>Sva vozila</SelectItem>
                              {vehicles.map((vehicle) => (
                                <SelectItem key={vehicle.id} value={vehicle.id}>
                                  {vehicleLabel(vehicle)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          {errors.vehicleId ? (
                            <p className="text-destructive text-xs">{errors.vehicleId.message}</p>
                          ) : allVehicles ? (
                            <p className="text-muted-foreground text-xs">
                              Iznos se u troškovima po vozilu deli ravnomerno na sva vozila.
                            </p>
                          ) : null}
                        </div>
                      )}
                    />
                    {allVehicles ? null : (
                      <div className="space-y-1.5">
                        <Label htmlFor="sef-expense-km">Kilometraža vozila</Label>
                        <Input
                          id="sef-expense-km"
                          type="number"
                          inputMode="numeric"
                          disabled={create.isPending}
                          aria-invalid={Boolean(errors.odometerKm)}
                          {...form.register('odometerKm', { valueAsNumber: true })}
                        />
                        {errors.odometerKm ? (
                          <p className="text-destructive text-xs">{errors.odometerKm.message}</p>
                        ) : selectedVehicle ? (
                          <p className="text-muted-foreground text-xs">
                            Predloženo trenutno stanje iz evidencije:{' '}
                            {selectedVehicle.currentMileage.toLocaleString('sr-RS')} km
                          </p>
                        ) : null}
                      </div>
                    )}
                  </>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sef-expense-description">Opis troška</Label>
                <Textarea
                  id="sef-expense-description"
                  rows={3}
                  disabled={create.isPending}
                  aria-invalid={Boolean(errors.description)}
                  {...form.register('description')}
                />
                {errors.description ? (
                  <p className="text-destructive text-xs">{errors.description.message}</p>
                ) : (
                  <p className="text-muted-foreground text-xs">Popunjeno stavkama sa računa.</p>
                )}
              </div>
            </form>
          )}

          <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" disabled={create.isPending} onClick={onClose}>
              Odustani
            </Button>
            <Button
              type="submit"
              form="sef-expense-form"
              disabled={!draft.data || create.isPending}
            >
              {create.isPending ? 'Čuvanje…' : 'Dodaj u troškove'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
