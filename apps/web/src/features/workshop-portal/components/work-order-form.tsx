'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  VEHICLE_STATUSES,
  VEHICLE_WORK_ORDER_STATUS_LABELS,
  VEHICLE_WORK_ORDER_STATUSES,
  WORKSHOP_VEHICLE_STATUS_LABELS,
  workOrderWriteSchema,
  type VehicleWorkOrderDto,
  type VehicleWorkOrderStatus,
  type WorkOrderWriteInput,
  type WorkOrderWriteRequest,
  type WorkshopVehicleDto,
  type WorkshopWorkOrderDetailDto,
} from '@rental-admin/shared';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { DateField } from '@/components/common/date-field';
import { DateTimeField } from '@/components/common/date-time-field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  PortalCard,
  PortalChoice,
  PortalFieldLabel,
  portalInputClass,
} from '@/features/driver-portal/components/portal-ui';
import { ReceiptField } from '@/features/driver-portal/components/receipt-field';
import { useSaveWorkOrder } from '@/features/workshop-portal/hooks/use-workshop';
import { localNowDateTime } from '@/features/workshop-portal/lib/workshop';
import { localTodayIso } from '@/lib/format';
import { cn } from '@/lib/utils';

const VEHICLE_STATUS_HINTS = {
  ACTIVE: 'Vozilo je ispravno i može na raspored.',
  IN_SERVICE: 'Sme samo do radionice. Kancelarija vidi upozorenje za već dodeljene vožnje.',
  OUT_OF_SERVICE: 'Vozilo se ne vozi. Kancelarija vidi upozorenje za već dodeljene vožnje.',
} as const;

const STATUS_NOTES: Record<VehicleWorkOrderStatus, string> = {
  DIAGNOSIS: 'Vozač u svojoj prijavi vidi „U popravci“ dok se ne utvrdi uzrok.',
  IN_REPAIR: 'Vozač u svojoj prijavi vidi „U popravci“.',
  WAITING_PART: 'Vozač i kancelarija vide da se čeka deo i kada se očekuje.',
  DONE: 'Vozač vidi da je kvar rešen, a popravka ostaje u istoriji vozila.',
};

type FileSlot = 'receiptFileId' | 'beforePhotoFileId' | 'afterPhotoFileId';

const numberOrNaN = (value: number | null): number => value ?? Number.NaN;

const defaultsFor = ({
  vehicle,
  faultId,
  workOrder,
  initialStatus,
  driverNote,
}: WorkOrderFormProps): WorkOrderWriteInput => ({
  vehicleId: vehicle.id,
  faultId: faultId ?? '',
  status: workOrder?.status ?? initialStatus,
  vehicleStatus: vehicle.status,
  startedAt: workOrder ? (workOrder.startedAt ?? '') : localNowDateTime(),
  odometerKm: numberOrNaN(workOrder?.odometerKm ?? null),
  workDone: workOrder?.workDone ?? '',
  partsUsed: workOrder?.partsUsed ?? '',
  laborHours: numberOrNaN(workOrder?.laborHours ?? null),
  externalService: workOrder?.externalService ?? false,
  externalServiceName: workOrder?.externalServiceName ?? '',
  externalAmount: numberOrNaN(workOrder?.externalAmount ?? null),
  receiptFileId: workOrder?.receiptFile?.id ?? '',
  beforePhotoFileId: workOrder?.beforePhoto?.id ?? '',
  afterPhotoFileId: workOrder?.afterPhoto?.id ?? '',
  waitingPart: workOrder?.waitingPart ?? '',
  partExpectedAt: workOrder?.partExpectedAt ?? '',
  driverNote: driverNote ?? '',
});

function Step({
  number,
  title,
  hint,
  children,
}: {
  number: number;
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <PortalCard className="flex flex-col gap-4 p-[18px]">
      <div>
        <h2 className="text-[17px] font-bold">
          {number} · {title}
        </h2>
        {hint ? <p className="text-muted-foreground mt-1 text-[13px]">{hint}</p> : null}
      </div>
      {children}
    </PortalCard>
  );
}

function FieldError({ message }: { message?: string }) {
  return message ? <p className="text-destructive mt-1 text-xs">{message}</p> : null;
}

interface WorkOrderFormProps {
  token: string;
  vehicle: WorkshopVehicleDto;
  /** The driver's report the order answers; only used when the order is created. */
  faultId?: string | null;
  workOrder?: VehicleWorkOrderDto | null;
  /** Status a new order starts in: "U popravci", or "Dijagnostika" when the cause is unknown. */
  initialStatus: VehicleWorkOrderStatus;
  /** The note the driver already sees on the fault. */
  driverNote?: string | null;
  /** Numbering of the first card, after any cards the screen draws above the form. */
  firstStep?: number;
  onSaved?: (result: WorkshopWorkOrderDetailDto) => void;
}

/** A work order: may the vehicle be driven, what was done, and how far along it is. */
export function WorkOrderForm(props: WorkOrderFormProps) {
  const { token, workOrder, faultId, firstStep = 1, onSaved } = props;
  const mutation = useSaveWorkOrder(token, workOrder?.id ?? null);
  const [busy, setBusy] = useState<Record<FileSlot, boolean>>({
    receiptFileId: false,
    beforePhotoFileId: false,
    afterPhotoFileId: false,
  });
  const [fileNames, setFileNames] = useState<Record<FileSlot, string | null>>({
    receiptFileId: workOrder?.receiptFile?.originalName ?? null,
    beforePhotoFileId: workOrder?.beforePhoto?.originalName ?? null,
    afterPhotoFileId: workOrder?.afterPhoto?.originalName ?? null,
  });
  const form = useForm<WorkOrderWriteInput, unknown, WorkOrderWriteRequest>({
    resolver: zodResolver(workOrderWriteSchema),
    defaultValues: defaultsFor(props),
  });
  const errors = form.formState.errors;
  const status = useWatch({ control: form.control, name: 'status' });
  const vehicleStatus = useWatch({ control: form.control, name: 'vehicleStatus' });
  const external = useWatch({ control: form.control, name: 'externalService' });
  const isPending = mutation.isPending;
  const uploading = Object.values(busy).some(Boolean);
  const hasFault = Boolean(faultId ?? workOrder?.faultId);

  const fileField = (slot: FileSlot, id: string, label: string) => (
    <ReceiptField
      token={token}
      id={id}
      label={label}
      fileName={fileNames[slot]}
      disabled={isPending}
      onUploaded={(file) => {
        setFileNames((current) => ({ ...current, [slot]: file.originalName }));
        form.setValue(slot, file.id, { shouldDirty: true });
      }}
      onRemove={() => {
        setFileNames((current) => ({ ...current, [slot]: null }));
        form.setValue(slot, '', { shouldDirty: true });
      }}
      // Called after every render (the callback is new each time), so keep the same object when
      // nothing changed; a fresh one would re-render and loop.
      onBusyChange={(next) =>
        setBusy((current) => (current[slot] === next ? current : { ...current, [slot]: next }))
      }
    />
  );

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const result = await mutation.mutateAsync(values);
      onSaved?.(result);
    } catch {
      // Shown as a toast by the mutation.
    }
  });

  const done = status === 'DONE';

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <Step
        number={firstStep}
        title="Da li vozilo sme u vožnju?"
        hint="Kancelarija vidi ovo pri rasporedu vožnji."
      >
        <div
          role="radiogroup"
          aria-label="Da li vozilo sme u vožnju"
          className="grid grid-cols-3 gap-1.5"
        >
          {VEHICLE_STATUSES.map((value) => (
            <PortalChoice
              key={value}
              role="radio"
              selected={vehicleStatus === value}
              disabled={isPending}
              onClick={() => form.setValue('vehicleStatus', value, { shouldDirty: true })}
              className="min-h-12 px-1 text-[13px] leading-tight"
            >
              {WORKSHOP_VEHICLE_STATUS_LABELS[value]}
            </PortalChoice>
          ))}
        </div>
        <p className="text-muted-foreground -mt-1 text-[13px]">
          {VEHICLE_STATUS_HINTS[vehicleStatus]}
        </p>
      </Step>

      <Step
        number={firstStep + 1}
        title={workOrder ? `Radni nalog #${workOrder.number}` : 'Radni nalog'}
        hint="Sve što se upiše ide u istoriju popravki vozila."
      >
        <div className="grid grid-cols-1 gap-3">
          <Controller
            control={form.control}
            name="startedAt"
            render={({ field }) => (
              <div>
                <PortalFieldLabel htmlFor="wo-started">Početak rada</PortalFieldLabel>
                <DateTimeField
                  id="wo-started"
                  value={field.value ?? ''}
                  onChange={field.onChange}
                  disabled={isPending}
                  aria-invalid={Boolean(errors.startedAt)}
                  className="h-[50px]"
                />
                <FieldError message={errors.startedAt?.message} />
              </div>
            )}
          />
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <PortalFieldLabel htmlFor="wo-km">Km pri popravci</PortalFieldLabel>
              <Input
                id="wo-km"
                type="number"
                inputMode="numeric"
                placeholder="npr. 958120"
                disabled={isPending}
                aria-invalid={Boolean(errors.odometerKm)}
                className={portalInputClass}
                {...form.register('odometerKm', { valueAsNumber: true })}
              />
              <FieldError message={errors.odometerKm?.message} />
            </div>
            <div>
              <PortalFieldLabel htmlFor="wo-hours">Radni sati</PortalFieldLabel>
              <Input
                id="wo-hours"
                type="number"
                inputMode="decimal"
                step="0.5"
                placeholder="npr. 2,5"
                disabled={isPending}
                aria-invalid={Boolean(errors.laborHours)}
                className={portalInputClass}
                {...form.register('laborHours', { valueAsNumber: true })}
              />
              <FieldError message={errors.laborHours?.message} />
            </div>
          </div>
        </div>

        <div>
          <PortalFieldLabel htmlFor="wo-work">Izvršeni radovi</PortalFieldLabel>
          <Textarea
            id="wo-work"
            rows={4}
            placeholder="Šta je urađeno na vozilu"
            disabled={isPending}
            aria-invalid={Boolean(errors.workDone)}
            className="bg-card min-h-[110px] rounded-xl border-[1.5px] text-[15px] leading-relaxed"
            {...form.register('workDone')}
          />
          <FieldError message={errors.workDone?.message} />
        </div>

        <div>
          <PortalFieldLabel htmlFor="wo-parts" optional>
            Utrošeni delovi i materijal
          </PortalFieldLabel>
          <Textarea
            id="wo-parts"
            rows={3}
            placeholder="npr. filter ulja 1 kom, ulje 10W40 8 l"
            disabled={isPending}
            aria-invalid={Boolean(errors.partsUsed)}
            className="bg-card min-h-[84px] rounded-xl border-[1.5px] text-[15px] leading-relaxed"
            {...form.register('partsUsed')}
          />
          <FieldError message={errors.partsUsed?.message} />
        </div>

        <div className="bg-muted/60 flex items-center justify-between gap-3 rounded-xl px-3.5 py-3 dark:bg-white/5">
          <div>
            <p className="text-sm font-semibold">Rađeno u spoljnom servisu</p>
            <p className="text-muted-foreground mt-0.5 text-xs">
              Dodaje naziv servisa, iznos i račun
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(external)}
            aria-label="Rađeno u spoljnom servisu"
            disabled={isPending}
            onClick={() => form.setValue('externalService', !external, { shouldDirty: true })}
            className={cn(
              'flex h-8 w-[52px] shrink-0 items-center rounded-full p-[3px] transition-colors',
              external ? 'bg-foreground justify-end' : 'justify-start bg-zinc-400 dark:bg-zinc-600',
            )}
          >
            <span className="bg-background block size-[26px] rounded-full" />
          </button>
        </div>

        {external ? (
          <div className="flex flex-col gap-3">
            <div>
              <PortalFieldLabel htmlFor="wo-ext-name">Naziv servisa</PortalFieldLabel>
              <Input
                id="wo-ext-name"
                disabled={isPending}
                aria-invalid={Boolean(errors.externalServiceName)}
                className={portalInputClass}
                {...form.register('externalServiceName')}
              />
              <FieldError message={errors.externalServiceName?.message} />
            </div>
            <div>
              <PortalFieldLabel htmlFor="wo-ext-amount" optional>
                Iznos računa, RSD
              </PortalFieldLabel>
              <Input
                id="wo-ext-amount"
                type="number"
                inputMode="decimal"
                disabled={isPending}
                aria-invalid={Boolean(errors.externalAmount)}
                className={portalInputClass}
                {...form.register('externalAmount', { valueAsNumber: true })}
              />
              <FieldError message={errors.externalAmount?.message} />
              <p className="text-muted-foreground mt-1 text-xs">
                Kancelarija knjiži račun kao i do sada; iznos ovde služi za istoriju vozila.
              </p>
            </div>
            {fileField('receiptFileId', 'wo-receipt', 'Slikaj račun servisa')}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-2">
          {fileField('beforePhotoFileId', 'wo-before', 'Slika pre (opciono)')}
          {fileField('afterPhotoFileId', 'wo-after', 'Slika posle (opciono)')}
        </div>
      </Step>

      <Step number={firstStep + 2} title="Status naloga">
        <div role="radiogroup" aria-label="Status naloga" className="grid grid-cols-2 gap-1.5">
          {VEHICLE_WORK_ORDER_STATUSES.map((value) => (
            <PortalChoice
              key={value}
              role="radio"
              selected={status === value}
              disabled={isPending}
              onClick={() => form.setValue('status', value, { shouldDirty: true })}
              className="min-h-12 px-2"
            >
              {VEHICLE_WORK_ORDER_STATUS_LABELS[value]}
            </PortalChoice>
          ))}
        </div>

        {status === 'WAITING_PART' ? (
          <div className="grid grid-cols-1 gap-3">
            <div>
              <PortalFieldLabel htmlFor="wo-part">Koji deo</PortalFieldLabel>
              <Input
                id="wo-part"
                disabled={isPending}
                aria-invalid={Boolean(errors.waitingPart)}
                className={portalInputClass}
                {...form.register('waitingPart')}
              />
              <FieldError message={errors.waitingPart?.message} />
            </div>
            <Controller
              control={form.control}
              name="partExpectedAt"
              render={({ field }) => (
                <div>
                  <PortalFieldLabel htmlFor="wo-part-date" optional>
                    Očekuje se
                  </PortalFieldLabel>
                  <DateField
                    id="wo-part-date"
                    value={field.value ?? ''}
                    onChange={field.onChange}
                    min={localTodayIso()}
                    disabled={isPending}
                    aria-invalid={Boolean(errors.partExpectedAt)}
                    className="w-full"
                    inputClassName={portalInputClass}
                  />
                  <FieldError message={errors.partExpectedAt?.message} />
                </div>
              )}
            />
          </div>
        ) : null}

        {hasFault ? (
          <div>
            <PortalFieldLabel htmlFor="wo-driver-note" optional>
              Napomena za vozača
            </PortalFieldLabel>
            <Textarea
              id="wo-driver-note"
              rows={2}
              placeholder="npr. Zamenjen kompresor, vozilo spremno"
              disabled={isPending}
              aria-invalid={Boolean(errors.driverNote)}
              className="bg-card min-h-[70px] rounded-xl border-[1.5px] text-[15px]"
              {...form.register('driverNote')}
            />
            <FieldError message={errors.driverNote?.message} />
          </div>
        ) : null}

        <p className="text-muted-foreground text-[13px]">{STATUS_NOTES[status]}</p>
      </Step>

      <button
        type="submit"
        disabled={isPending || uploading}
        className={cn(
          // Inset from the screen edge; the cards above run edge to edge.
          'mx-4 h-[52px] rounded-xl text-[15px] font-semibold disabled:opacity-60',
          done ? 'bg-primary text-primary-foreground' : 'bg-foreground text-background',
        )}
      >
        {isPending
          ? 'Čuvanje…'
          : uploading
            ? 'Čeka se slika…'
            : done
              ? hasFault
                ? 'Završi nalog i obavesti vozača'
                : 'Završi nalog'
              : 'Sačuvaj nalog'}
      </button>
    </form>
  );
}
