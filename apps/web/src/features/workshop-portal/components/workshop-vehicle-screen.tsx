'use client';

import {
  VEHICLE_WORK_ORDER_STATUS_LABELS,
  type VehicleFaultDto,
  type VehicleWorkOrderDto,
} from '@rental-admin/shared';
import { ChevronRight, ClipboardList, Plus } from 'lucide-react';
import Link from 'next/link';

import { Skeleton } from '@/components/ui/skeleton';
import { PortalMessage } from '@/features/driver-portal/components/portal-shell';
import {
  PortalCard,
  PortalChip,
  PortalSectionLabel,
  PortalStat,
} from '@/features/driver-portal/components/portal-ui';
import { formatKm } from '@/features/driver-portal/lib/portal';
import {
  FaultStatusChip,
  VehicleStatusChip,
  WorkshopBackLink,
  WORKSHOP_MAIN_CLASS,
  WorkshopHeader,
} from '@/features/workshop-portal/components/workshop-ui';
import { useWorkshopVehicle } from '@/features/workshop-portal/hooks/use-workshop';
import {
  WORK_ORDER_STATUS_TONES,
  openFaultsLabel,
  workshopHref,
} from '@/features/workshop-portal/lib/workshop';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatDate } from '@/lib/format';

type HistoryItem =
  | { kind: 'order'; at: string; order: VehicleWorkOrderDto }
  | { kind: 'fault'; at: string; fault: VehicleFaultDto };

/** Work orders, plus driver reports that never got one (new, or checked and not a fault). */
const buildHistory = (
  workOrders: VehicleWorkOrderDto[],
  faults: VehicleFaultDto[],
): HistoryItem[] =>
  [
    ...workOrders.map((order): HistoryItem => ({ kind: 'order', at: order.createdAt, order })),
    ...faults
      .filter((fault) => !fault.workOrder)
      .map((fault): HistoryItem => ({ kind: 'fault', at: fault.createdAt, fault })),
  ].sort((a, b) => b.at.localeCompare(a.at));

function OrderRow({ token, order }: { token: string; order: VehicleWorkOrderDto }) {
  const title =
    order.workDone.split('\n')[0] || (order.faultId ? 'Popravka po prijavi vozača' : 'Servis');
  const meta = [
    `#${order.number}`,
    order.startedAt
      ? formatDate(order.startedAt.slice(0, 10))
      : formatDate(order.createdAt.slice(0, 10)),
    order.odometerKm !== null ? formatKm(order.odometerKm) : null,
    order.externalService ? order.externalServiceName : order.mechanic?.name,
    order.laborHours !== null ? `${String(order.laborHours).replace('.', ',')} h` : null,
  ].filter(Boolean);

  return (
    <Link
      href={workshopHref.workOrder(token, order.id)}
      className="hover:bg-accent flex items-start gap-3 border-b px-4 py-3.5 last:border-b-0"
    >
      <ClipboardList className="text-muted-foreground mt-0.5 size-5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-[15px] font-semibold">{title}</p>
        <p className="text-muted-foreground mt-0.5 text-[13px]">{meta.join(' · ')}</p>
        <PortalChip tone={WORK_ORDER_STATUS_TONES[order.status]} className="mt-2">
          {VEHICLE_WORK_ORDER_STATUS_LABELS[order.status]}
        </PortalChip>
      </div>
      <ChevronRight className="text-muted-foreground mt-0.5 size-4" aria-hidden />
    </Link>
  );
}

function FaultRow({ token, fault }: { token: string; fault: VehicleFaultDto }) {
  return (
    <Link
      href={workshopHref.fault(token, fault.id)}
      className="hover:bg-accent flex items-start gap-3 border-b px-4 py-3.5 last:border-b-0"
    >
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-[15px] font-semibold">{fault.description}</p>
        <p className="text-muted-foreground mt-0.5 text-[13px]">
          Prijavio {fault.driver?.name ?? 'vozač'} · {formatDate(fault.reportedAt)} ·{' '}
          {formatKm(fault.odometerKm)}
        </p>
      </div>
      <FaultStatusChip status={fault.status} />
    </Link>
  );
}

/** One vehicle: odometer, whether it may be driven, and everything the workshop did on it. */
export function WorkshopVehicleScreen({ token, vehicleId }: { token: string; vehicleId: string }) {
  const query = useWorkshopVehicle(token, vehicleId);
  const back = (
    <WorkshopBackLink href={workshopHref.home(token, 'park')}>Vozni park</WorkshopBackLink>
  );

  if (query.isPending) {
    return (
      <div className="flex flex-col gap-3 p-4">
        {back}
        <Skeleton className="h-32 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  if (query.isError) {
    return (
      <div className="flex flex-col gap-3 p-4">
        {back}
        <PortalMessage title="Vozilo nije učitano" description={getApiErrorMessage(query.error)} />
      </div>
    );
  }

  const { vehicle, faults, workOrders } = query.data;
  const history = buildHistory(workOrders, faults);

  return (
    <div>
      <WorkshopHeader
        back={back}
        caption="Istorija vozila"
        title={vehicle.licensePlate}
        subtitle={`${vehicle.make} ${vehicle.model}`}
        status={<VehicleStatusChip status={vehicle.status} />}
      />
      <main className={WORKSHOP_MAIN_CLASS}>
        <div className="grid grid-cols-2 gap-2 px-4">
          <PortalStat label="Poslednje stanje km" value={formatKm(vehicle.currentMileage)} />
          <PortalStat label="Otvoreni kvarovi" value={openFaultsLabel(vehicle.openFaults)} />
        </div>

        <Link
          href={workshopHref.newWorkOrder(token, vehicle.id)}
          className="bg-foreground text-background mx-4 flex h-[52px] items-center justify-center gap-2 rounded-xl text-[15px] font-semibold"
        >
          <Plus className="size-5" aria-hidden />
          Novi radni nalog (servis)
        </Link>

        <section className="flex flex-col gap-2.5">
          <div className="px-4">
            <PortalSectionLabel>Kvarovi i popravke</PortalSectionLabel>
          </div>
          {history.length === 0 ? (
            <p className="text-muted-foreground px-5 text-sm">
              Za ovo vozilo još nema prijava ni radnih naloga.
            </p>
          ) : (
            <PortalCard className="overflow-hidden">
              {history.map((item) =>
                item.kind === 'order' ? (
                  <OrderRow key={item.order.id} token={token} order={item.order} />
                ) : (
                  <FaultRow key={item.fault.id} token={token} fault={item.fault} />
                ),
              )}
            </PortalCard>
          )}
        </section>
      </main>
    </div>
  );
}
