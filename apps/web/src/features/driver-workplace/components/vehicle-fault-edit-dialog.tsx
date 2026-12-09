'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  vehicleFaultOfficeEditSchema,
  type VehicleFaultDto,
  type VehicleFaultOfficeEditInput,
  type VehicleFaultOfficeEditRequest,
} from '@rental-admin/shared';
import { Controller, useForm } from 'react-hook-form';

import { DateField } from '@/components/common/date-field';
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
import { useEditVehicleFault } from '@/features/driver-workplace/hooks/use-driver-workplace';
import { useEntryPickers } from '@/features/driver-workplace/hooks/use-entry-pickers';
import { ScanUploadField } from '@/features/vehicles/components/scan-upload-field';
import { useScanSelection } from '@/features/vehicles/hooks/use-scan-selection';
import { useUploadVehicleScan } from '@/features/vehicles/hooks/use-upload-vehicle-scan';

const NO_DRIVER = 'none';

interface VehicleFaultEditDialogProps {
  fault: VehicleFaultDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** The office corrects what the driver reported: vehicle, driver, date, km, text and photo. */
export function VehicleFaultEditDialog({ fault, open, onOpenChange }: VehicleFaultEditDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Izmena prijave kvara</DialogTitle>
          <DialogDescription>
            Ispravite ono što je vozač pogrešno uneo. Njegova prvobitna prijava ostaje zabeležena.
          </DialogDescription>
        </DialogHeader>
        {open ? <EditForm fault={fault} onDone={() => onOpenChange(false)} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function EditForm({ fault, onDone }: { fault: VehicleFaultDto; onDone: () => void }) {
  const mutation = useEditVehicleFault();
  const scanUpload = useUploadVehicleScan();
  const { selectedFile, fileError, selectFile, clearFile } = useScanSelection();
  const pickers = useEntryPickers({ vehicle: fault.vehicle, driver: fault.driver });
  const isPending = mutation.isPending || scanUpload.isUploading;

  const form = useForm<VehicleFaultOfficeEditInput, unknown, VehicleFaultOfficeEditRequest>({
    resolver: zodResolver(vehicleFaultOfficeEditSchema),
    defaultValues: {
      vehicleId: fault.vehicle.id,
      driverId: fault.driver?.id ?? '',
      reportedAt: fault.reportedAt,
      odometerKm: fault.odometerKm,
      description: fault.description,
      fileId: fault.file?.id ?? '',
    },
  });
  const errors = form.formState.errors;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      let fileId = values.fileId;

      if (selectedFile) {
        fileId = (await scanUpload.upload(selectedFile)).id;
      }

      await mutation.mutateAsync({ id: fault.id, input: { ...values, fileId } });
      onDone();
    } catch {
      // Upload and save errors are already toasted.
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4 px-6 pb-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <Controller
          control={form.control}
          name="driverId"
          render={({ field }) => (
            <EntryEditField id="fault-edit-driver" label="Vozač" error={errors.driverId?.message}>
              <Select
                value={field.value || NO_DRIVER}
                onValueChange={(value) => field.onChange(value === NO_DRIVER ? '' : value)}
                disabled={isPending}
              >
                <SelectTrigger id="fault-edit-driver" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_DRIVER}>Nepoznat vozač</SelectItem>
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
            <EntryEditField
              id="fault-edit-vehicle"
              label="Vozilo"
              error={errors.vehicleId?.message}
            >
              <Select
                value={field.value}
                onValueChange={field.onChange}
                disabled={isPending || fault.workOrder !== null}
              >
                <SelectTrigger id="fault-edit-vehicle" className="w-full">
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
              {fault.workOrder ? (
                <p className="text-muted-foreground text-xs">
                  Otvoren je radni nalog #{fault.workOrder.number}, pa vozilo ne može da se menja.
                </p>
              ) : null}
            </EntryEditField>
          )}
        />
        <Controller
          control={form.control}
          name="reportedAt"
          render={({ field }) => (
            <EntryEditField
              id="fault-edit-date"
              label="Datum kvara"
              error={errors.reportedAt?.message}
            >
              <DateField
                id="fault-edit-date"
                value={field.value}
                onChange={field.onChange}
                disabled={isPending}
                aria-invalid={Boolean(errors.reportedAt)}
              />
            </EntryEditField>
          )}
        />
        <EntryEditField
          id="fault-edit-km"
          label="Stanje km sata"
          error={errors.odometerKm?.message}
        >
          <Input
            id="fault-edit-km"
            type="number"
            inputMode="numeric"
            disabled={isPending}
            {...form.register('odometerKm', { valueAsNumber: true })}
          />
        </EntryEditField>
        <div className="sm:col-span-2">
          <EntryEditField
            id="fault-edit-description"
            label="Opis kvara"
            error={errors.description?.message}
          >
            <Textarea
              id="fault-edit-description"
              rows={4}
              disabled={isPending}
              {...form.register('description')}
            />
          </EntryEditField>
        </div>
        <div className="space-y-2 sm:col-span-2">
          <ScanPreview file={fault.file} selectedFile={selectedFile} />
          <ScanUploadField
            id="fault-edit-photo"
            label={fault.file ? 'Zameni sliku kvara (opciono)' : 'Dodaj sliku kvara (opciono)'}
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
        <Button type="submit" disabled={isPending}>
          {isPending ? 'Čuvanje…' : 'Sačuvaj izmenu'}
        </Button>
      </div>
    </form>
  );
}
