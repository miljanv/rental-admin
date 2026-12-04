'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  VEHICLE_STATUSES,
  WORKSHOP_VEHICLE_STATUS_LABELS,
  workshopFaultDismissSchema,
  type WorkshopFaultDetailDto,
  type WorkshopFaultDismissInput,
  type WorkshopFaultDismissRequest,
} from '@rental-admin/shared';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';

import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { PortalMessage } from '@/features/driver-portal/components/portal-shell';
import { PortalCard, PortalChoice } from '@/features/driver-portal/components/portal-ui';
import { WorkOrderForm } from '@/features/workshop-portal/components/work-order-form';
import {
  FaultReportCard,
  FaultStatusChip,
  WorkshopBackLink,
  WORKSHOP_MAIN_CLASS,
  WorkshopHeader,
} from '@/features/workshop-portal/components/workshop-ui';
import {
  useDismissWorkshopFault,
  useWorkshopFault,
} from '@/features/workshop-portal/hooks/use-workshop';
import { workshopHref } from '@/features/workshop-portal/lib/workshop';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';

type Verdict = 'CONFIRMED' | 'DIAGNOSIS' | 'NOT_A_FAULT';

const VERDICTS: Array<{ id: Verdict; label: string; hint: string }> = [
  { id: 'CONFIRMED', label: 'Kvar potvrđen', hint: 'Otvara se radni nalog' },
  {
    id: 'DIAGNOSIS',
    label: 'Potrebna dodatna dijagnostika',
    hint: 'Nalog ostaje otvoren dok se ne utvrdi uzrok',
  },
  { id: 'NOT_A_FAULT', label: 'Nije kvar', hint: 'Zatvara prijavu bez popravke' },
];

/** "Nije kvar": the finding goes to the driver and the report closes. */
function DismissForm({ token, detail }: { token: string; detail: WorkshopFaultDetailDto }) {
  const mutation = useDismissWorkshopFault(token, detail.fault.id);
  const form = useForm<WorkshopFaultDismissInput, unknown, WorkshopFaultDismissRequest>({
    resolver: zodResolver(workshopFaultDismissSchema),
    defaultValues: { note: '', vehicleStatus: detail.vehicle.status },
  });
  const vehicleStatus = useWatch({ control: form.control, name: 'vehicleStatus' });
  const error = form.formState.errors.note?.message;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await mutation.mutateAsync(values);
    } catch {
      // Shown as a toast by the mutation.
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate>
      <PortalCard className="flex flex-col gap-4 p-[18px]">
        <div>
          <label htmlFor="dismiss-note" className="text-[15px] font-bold">
            Nalaz majstora
          </label>
          <p className="text-muted-foreground mt-1 text-[13px]">
            Vozač dobija „Pregledano – nije kvar“ sa vašim nalazom. Prijava ostaje u istoriji
            vozila.
          </p>
        </div>
        <Textarea
          id="dismiss-note"
          rows={4}
          placeholder="Šta ste proverili i zašto nije kvar"
          disabled={mutation.isPending}
          aria-invalid={Boolean(error)}
          className="bg-card min-h-[110px] rounded-xl border-[1.5px] text-[15px] leading-relaxed"
          {...form.register('note')}
        />
        {error ? <p className="text-destructive -mt-2 text-xs">{error}</p> : null}

        <div>
          <p className="mb-1.5 text-[13px] font-semibold">Da li vozilo sme u vožnju?</p>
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
                disabled={mutation.isPending}
                onClick={() => form.setValue('vehicleStatus', value)}
                className="min-h-12 px-1 text-[13px] leading-tight"
              >
                {WORKSHOP_VEHICLE_STATUS_LABELS[value]}
              </PortalChoice>
            ))}
          </div>
        </div>

        <button
          type="submit"
          disabled={mutation.isPending}
          className="bg-foreground text-background h-[52px] rounded-xl text-[15px] font-semibold disabled:opacity-60"
        >
          {mutation.isPending ? 'Čuvanje…' : 'Zatvori prijavu i obavesti vozača'}
        </button>
      </PortalCard>
    </form>
  );
}

/** A report without a work order yet: the mechanic decides what it is. */
function FaultCheck({ token, detail }: { token: string; detail: WorkshopFaultDetailDto }) {
  const [verdict, setVerdict] = useState<Verdict>('CONFIRMED');

  return (
    <>
      <PortalCard className="flex flex-col gap-3 p-[18px]">
        <div>
          <h2 className="text-[17px] font-bold">1 · Provera kvara</h2>
          <p className="text-muted-foreground mt-1 text-[13px]">Potvrdite šta je vozač prijavio.</p>
        </div>
        <div role="radiogroup" aria-label="Provera kvara" className="flex flex-col gap-2">
          {VERDICTS.map((item) => {
            const selected = verdict === item.id;

            return (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setVerdict(item.id)}
                className={cn(
                  'flex min-h-14 w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors',
                  selected
                    ? 'border-foreground bg-foreground text-background'
                    : 'bg-card hover:bg-accent',
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'size-[18px] shrink-0 rounded-full',
                    selected ? 'border-background border-[6px]' : 'border-2 border-zinc-400',
                  )}
                />
                <span>
                  <span className="block text-[15px] font-semibold">{item.label}</span>
                  <span
                    className={cn(
                      'block text-xs',
                      selected ? 'text-background/75' : 'text-muted-foreground',
                    )}
                  >
                    {item.hint}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </PortalCard>

      {verdict === 'NOT_A_FAULT' ? (
        <DismissForm token={token} detail={detail} />
      ) : (
        <WorkOrderForm
          key={verdict}
          token={token}
          vehicle={detail.vehicle}
          faultId={detail.fault.id}
          initialStatus={verdict === 'DIAGNOSIS' ? 'DIAGNOSIS' : 'IN_REPAIR'}
          driverNote={detail.fault.officeNote}
          firstStep={2}
        />
      )}
    </>
  );
}

/** One driver's fault, as the mechanic opens it from the inbox. */
export function WorkshopFaultScreen({ token, faultId }: { token: string; faultId: string }) {
  const query = useWorkshopFault(token, faultId);
  const back = <WorkshopBackLink href={workshopHref.home(token)}>Sanduče</WorkshopBackLink>;

  if (query.isPending) {
    return (
      <div className="flex flex-col gap-3 p-4">
        {back}
        <Skeleton className="h-40 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  if (query.isError) {
    return (
      <div className="flex flex-col gap-3 p-4">
        {back}
        <PortalMessage title="Prijava nije učitana" description={getApiErrorMessage(query.error)} />
      </div>
    );
  }

  const detail = query.data;
  const { fault, workOrder } = detail;
  const closedWithoutOrder = !workOrder && fault.status === 'NOT_A_FAULT';

  return (
    <div>
      <WorkshopHeader
        back={back}
        caption={workOrder ? `Radni nalog #${workOrder.number}` : 'Provera kvara'}
        title={fault.vehicle.licensePlate}
        subtitle={`${fault.vehicle.make} ${fault.vehicle.model}`}
        status={<FaultStatusChip status={fault.status} />}
      />
      <main className={WORKSHOP_MAIN_CLASS}>
        <FaultReportCard token={token} fault={fault} driverPhone={detail.driverPhone} />

        {closedWithoutOrder ? (
          <PortalCard className="flex flex-col gap-2 p-[18px]">
            <h2 className="text-[15px] font-bold">Pregledano – nije kvar</h2>
            {fault.officeNote ? (
              <p className="text-[15px] whitespace-pre-wrap">{fault.officeNote}</p>
            ) : null}
            {fault.resolvedAt ? (
              <p className="text-muted-foreground text-xs">
                Zatvoreno {formatDateTime(fault.resolvedAt)}
              </p>
            ) : null}
          </PortalCard>
        ) : workOrder ? (
          <WorkOrderForm
            key={workOrder.updatedAt}
            token={token}
            vehicle={detail.vehicle}
            workOrder={workOrder}
            initialStatus={workOrder.status}
            driverNote={fault.officeNote}
          />
        ) : fault.status === 'RESOLVED' ? (
          <PortalMessage
            title="Kancelarija je zatvorila prijavu"
            description={fault.officeNote ?? 'Prijava je rešena bez radnog naloga.'}
          />
        ) : (
          <FaultCheck token={token} detail={detail} />
        )}
      </main>
    </div>
  );
}
