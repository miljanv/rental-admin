'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  FUEL_LOG_FUEL_TYPE_LABELS,
  FUEL_LOG_FUEL_TYPES,
  TRIP_EXPENSE_PAYMENT_METHOD_LABELS,
  driverFuelEntryOfficeEditSchema,
  suspiciousFuelUnitPrice,
  type DriverFuelEntryDto,
  type DriverFuelEntryOfficeEditInput,
  type DriverFuelEntryOfficeEditRequest,
} from '@rental-admin/shared';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { DateTimeField } from '@/components/common/date-time-field';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ScanPreview } from '@/features/driver-workplace/components/scan-preview';
import { EntryEditField } from '@/features/driver-workplace/components/entry-edit-field';
import {
  useEditDriverFuelEntry,
  useReviewDriverFuelEntry,
} from '@/features/driver-workplace/hooks/use-driver-workplace';
import { useEntryPickers } from '@/features/driver-workplace/hooks/use-entry-pickers';
import { usePaymentCards } from '@/features/payment-cards/hooks/use-payment-cards';
import { ScanUploadField } from '@/features/vehicles/components/scan-upload-field';
import { useScanSelection } from '@/features/vehicles/hooks/use-scan-selection';
import { useUploadVehicleScan } from '@/features/vehicles/hooks/use-upload-vehicle-scan';
import { formatMoney } from '@/lib/format';

const NO_CARD = 'none';

interface DriverFuelEntryEditDialogProps {
  entry: DriverFuelEntryDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** The office corrects a pending diesel entry for the driver: every field can be changed. */
export function DriverFuelEntryEditDialog({
  entry,
  open,
  onOpenChange,
}: DriverFuelEntryEditDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Izmena unosa dizela</DialogTitle>
          <DialogDescription>
            Ispravite ono što je vozač pogrešno uneo. Njegov prvobitni unos ostaje zabeležen, a
            vozač u portalu vidi ispravljene podatke.
          </DialogDescription>
        </DialogHeader>
        {open ? <EditForm entry={entry} onDone={() => onOpenChange(false)} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function EditForm({ entry, onDone }: { entry: DriverFuelEntryDto; onDone: () => void }) {
  const editMutation = useEditDriverFuelEntry();
  const reviewMutation = useReviewDriverFuelEntry();
  const scanUpload = useUploadVehicleScan();
  const { selectedFile, fileError, selectFile, clearFile } = useScanSelection();
  const pickers = useEntryPickers({ vehicle: entry.vehicle, driver: entry.driver });
  const cardsQuery = usePaymentCards();
  // Active cards, plus the one the entry already has even if it was switched off since.
  const cards = (cardsQuery.data ?? []).filter(
    (card) => card.isActive || card.id === entry.paymentCard?.id,
  );
  const isPending = editMutation.isPending || reviewMutation.isPending || scanUpload.isUploading;

  const form = useForm<DriverFuelEntryOfficeEditInput, unknown, DriverFuelEntryOfficeEditRequest>({
    resolver: zodResolver(driverFuelEntryOfficeEditSchema),
    defaultValues: {
      driverId: entry.driver.id,
      vehicleId: entry.vehicle.id,
      fueledAt: entry.fueledAt,
      odometerKm: entry.odometerKm,
      liters: entry.liters,
      amount: entry.amount,
      fuelType: entry.fuelType,
      paymentMethod: entry.paymentMethod,
      paymentCardId: entry.paymentCard?.id ?? '',
      fileId: entry.file?.id ?? '',
      note: entry.note ?? '',
    },
  });
  const errors = form.formState.errors;
  const paymentMethod = useWatch({ control: form.control, name: 'paymentMethod' });
  const liters = useWatch({ control: form.control, name: 'liters' });
  const amount = useWatch({ control: form.control, name: 'amount' });
  const oddUnitPrice = suspiciousFuelUnitPrice(liters, amount);

  const save = (accept: boolean) =>
    form.handleSubmit(async (values) => {
      try {
        let fileId = values.fileId;

        if (selectedFile) {
          fileId = (await scanUpload.upload(selectedFile)).id;
        }

        await editMutation.mutateAsync({
          id: entry.id,
          input: { ...values, fileId },
          quiet: accept,
        });

        if (accept) {
          await reviewMutation.mutateAsync({
            id: entry.id,
            input: { action: 'ACCEPT', rejectionReason: null },
          });
        }

        onDone();
      } catch {
        // Upload and save errors are already toasted.
      }
    });

  return (
    <form onSubmit={save(false)} noValidate className="space-y-4 px-6 pb-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <Controller
          control={form.control}
          name="driverId"
          render={({ field }) => (
            <EntryEditField id="fuel-edit-driver" label="Vozač" error={errors.driverId?.message}>
              <Select value={field.value} onValueChange={field.onChange} disabled={isPending}>
                <SelectTrigger id="fuel-edit-driver" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {pickers.drivers.map((driver) => (
                    <SelectItem key={driver.id} value={driver.id}>
                      {driver.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </EntryEditField>
          )}
        />
        <Controller
          control={form.control}
          name="vehicleId"
          render={({ field }) => (
            <EntryEditField id="fuel-edit-vehicle" label="Vozilo" error={errors.vehicleId?.message}>
              <Select value={field.value} onValueChange={field.onChange} disabled={isPending}>
                <SelectTrigger id="fuel-edit-vehicle" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {pickers.vehicles.map((vehicle) => (
                    <SelectItem key={vehicle.id} value={vehicle.id}>
                      {vehicle.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </EntryEditField>
          )}
        />
        <Controller
          control={form.control}
          name="fueledAt"
          render={({ field }) => (
            <EntryEditField
              id="fuel-edit-at"
              label="Datum i vreme sipanja"
              error={errors.fueledAt?.message}
            >
              <DateTimeField
                id="fuel-edit-at"
                value={field.value}
                onChange={field.onChange}
                disabled={isPending}
                aria-invalid={Boolean(errors.fueledAt)}
              />
            </EntryEditField>
          )}
        />
        <EntryEditField id="fuel-edit-km" label="Stanje km sata" error={errors.odometerKm?.message}>
          <Input
            id="fuel-edit-km"
            type="number"
            inputMode="numeric"
            disabled={isPending}
            {...form.register('odometerKm', { valueAsNumber: true })}
          />
        </EntryEditField>
        <EntryEditField id="fuel-edit-liters" label="Litara" error={errors.liters?.message}>
          <Input
            id="fuel-edit-liters"
            type="number"
            inputMode="decimal"
            step="0.01"
            disabled={isPending}
            {...form.register('liters', { valueAsNumber: true })}
          />
        </EntryEditField>
        <EntryEditField id="fuel-edit-amount" label="Iznos (RSD)" error={errors.amount?.message}>
          <Input
            id="fuel-edit-amount"
            type="number"
            inputMode="decimal"
            step="0.01"
            disabled={isPending}
            {...form.register('amount', { valueAsNumber: true })}
          />
        </EntryEditField>
        {oddUnitPrice !== null ? (
          <p className="text-sm text-amber-700 sm:col-span-2 dark:text-amber-400">
            Cena po litru izlazi {formatMoney(oddUnitPrice)}. Proverite litre i iznos.
          </p>
        ) : null}
        <Controller
          control={form.control}
          name="fuelType"
          render={({ field }) => (
            <EntryEditField id="fuel-edit-type" label="Gorivo" error={errors.fuelType?.message}>
              <Select value={field.value} onValueChange={field.onChange} disabled={isPending}>
                <SelectTrigger id="fuel-edit-type" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FUEL_LOG_FUEL_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {FUEL_LOG_FUEL_TYPE_LABELS[type]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </EntryEditField>
          )}
        />
        <Controller
          control={form.control}
          name="paymentMethod"
          render={({ field }) => (
            <EntryEditField
              id="fuel-edit-payment"
              label="Način plaćanja"
              error={errors.paymentMethod?.message}
            >
              <Select value={field.value} onValueChange={field.onChange} disabled={isPending}>
                <SelectTrigger id="fuel-edit-payment" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="CASH">{TRIP_EXPENSE_PAYMENT_METHOD_LABELS.CASH}</SelectItem>
                  <SelectItem value="COMPANY_CARD">
                    {TRIP_EXPENSE_PAYMENT_METHOD_LABELS.COMPANY_CARD}
                  </SelectItem>
                </SelectContent>
              </Select>
            </EntryEditField>
          )}
        />
        {paymentMethod === 'COMPANY_CARD' && cards.length > 0 ? (
          <Controller
            control={form.control}
            name="paymentCardId"
            render={({ field }) => (
              <EntryEditField
                id="fuel-edit-card"
                label="Kartica"
                error={errors.paymentCardId?.message}
              >
                <Select
                  value={field.value || NO_CARD}
                  onValueChange={(value) => field.onChange(value === NO_CARD ? '' : value)}
                  disabled={isPending}
                >
                  <SelectTrigger id="fuel-edit-card" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_CARD}>Nije navedeno</SelectItem>
                    {cards.map((card) => (
                      <SelectItem key={card.id} value={card.id}>
                        {card.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </EntryEditField>
            )}
          />
        ) : null}
        <div className="sm:col-span-2">
          <EntryEditField id="fuel-edit-note" label="Napomena" error={errors.note?.message}>
            <Textarea
              id="fuel-edit-note"
              rows={2}
              disabled={isPending}
              {...form.register('note')}
            />
          </EntryEditField>
        </div>
        <div className="space-y-2 sm:col-span-2">
          <ScanPreview file={entry.file} selectedFile={selectedFile} />
          <ScanUploadField
            id="fuel-edit-receipt"
            label={entry.file ? 'Zameni sliku računa (opciono)' : 'Dodaj sliku računa (opciono)'}
            selectedFile={selectedFile}
            onSelectFile={selectFile}
            onRemoveFile={clearFile}
            error={fileError}
            disabled={isPending}
            isUploading={scanUpload.isUploading}
            uploadProgress={scanUpload.progress}
          />
        </div>
      </div>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onDone} disabled={isPending}>
          Otkaži
        </Button>
        <Button type="submit" variant="outline" disabled={isPending}>
          {editMutation.isPending && !reviewMutation.isPending ? 'Čuvanje…' : 'Sačuvaj izmenu'}
        </Button>
        <Button
          type="button"
          className="bg-emerald-600 text-white hover:bg-emerald-700"
          disabled={isPending}
          onClick={() => void save(true)()}
        >
          Sačuvaj i prihvati
        </Button>
      </div>
    </form>
  );
}
