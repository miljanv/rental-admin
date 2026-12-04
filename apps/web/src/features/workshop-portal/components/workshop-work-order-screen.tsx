'use client';

import { VEHICLE_WORK_ORDER_STATUS_LABELS } from '@rental-admin/shared';
import { useRouter } from 'next/navigation';

import { Skeleton } from '@/components/ui/skeleton';
import { PortalMessage } from '@/features/driver-portal/components/portal-shell';
import { PortalChip } from '@/features/driver-portal/components/portal-ui';
import { WorkOrderForm } from '@/features/workshop-portal/components/work-order-form';
import {
  FaultReportCard,
  WorkshopBackLink,
  WORKSHOP_MAIN_CLASS,
  WorkshopHeader,
  WorkshopVehicleCard,
} from '@/features/workshop-portal/components/workshop-ui';
import { useWorkOrder, useWorkshopVehicle } from '@/features/workshop-portal/hooks/use-workshop';
import { WORK_ORDER_STATUS_TONES, workshopHref } from '@/features/workshop-portal/lib/workshop';
import { getApiErrorMessage } from '@/lib/api-error';

function Loading({ back }: { back: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 p-4">
      {back}
      <Skeleton className="h-24 w-full rounded-2xl" />
      <Skeleton className="h-72 w-full rounded-2xl" />
    </div>
  );
}

/** An existing work order, opened from the vehicle's history. */
export function WorkshopWorkOrderScreen({
  token,
  workOrderId,
}: {
  token: string;
  workOrderId: string;
}) {
  const query = useWorkOrder(token, workOrderId);

  if (query.isPending) {
    return (
      <Loading
        back={
          <WorkshopBackLink href={workshopHref.home(token, 'park')}>Vozni park</WorkshopBackLink>
        }
      />
    );
  }

  if (query.isError) {
    return (
      <div className="flex flex-col gap-3 p-4">
        <WorkshopBackLink href={workshopHref.home(token, 'park')}>Vozni park</WorkshopBackLink>
        <PortalMessage
          title="Radni nalog nije učitan"
          description={getApiErrorMessage(query.error)}
        />
      </div>
    );
  }

  const { workOrder, fault, vehicle, driverPhone } = query.data;

  return (
    <div>
      <WorkshopHeader
        back={
          <WorkshopBackLink href={workshopHref.vehicle(token, vehicle.id)}>
            Istorija vozila
          </WorkshopBackLink>
        }
        caption={`Radni nalog #${workOrder.number}`}
        title={vehicle.licensePlate}
        subtitle={`${vehicle.make} ${vehicle.model}`}
        status={
          <PortalChip tone={WORK_ORDER_STATUS_TONES[workOrder.status]}>
            {VEHICLE_WORK_ORDER_STATUS_LABELS[workOrder.status]}
          </PortalChip>
        }
      />
      <main className={WORKSHOP_MAIN_CLASS}>
        {fault ? <FaultReportCard token={token} fault={fault} driverPhone={driverPhone} /> : null}
        <WorkOrderForm
          key={workOrder.updatedAt}
          token={token}
          vehicle={vehicle}
          workOrder={workOrder}
          initialStatus={workOrder.status}
          driverNote={fault?.officeNote}
        />
      </main>
    </div>
  );
}

/** A service the workshop opens itself, without a driver's report. */
export function WorkshopNewWorkOrderScreen({
  token,
  vehicleId,
}: {
  token: string;
  vehicleId: string;
}) {
  const router = useRouter();
  const query = useWorkshopVehicle(token, vehicleId);
  const back = (
    <WorkshopBackLink href={workshopHref.vehicle(token, vehicleId)}>
      Istorija vozila
    </WorkshopBackLink>
  );

  if (query.isPending) {
    return <Loading back={back} />;
  }

  if (query.isError) {
    return (
      <div className="flex flex-col gap-3 p-4">
        {back}
        <PortalMessage title="Vozilo nije učitano" description={getApiErrorMessage(query.error)} />
      </div>
    );
  }

  const { vehicle } = query.data;

  return (
    <div>
      <WorkshopHeader back={back} caption="Novi radni nalog" title="Servis" />
      <main className={WORKSHOP_MAIN_CLASS}>
        <WorkshopVehicleCard vehicle={vehicle} />
        <WorkOrderForm
          token={token}
          vehicle={vehicle}
          initialStatus="IN_REPAIR"
          onSaved={(result) =>
            router.replace(workshopHref.workOrder(token, result.workOrder.id), { scroll: true })
          }
        />
      </main>
    </div>
  );
}
