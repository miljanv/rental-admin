'use client';

import { Bus, ChevronRight } from 'lucide-react';
import Link from 'next/link';

import { Skeleton } from '@/components/ui/skeleton';
import { PortalMessage } from '@/features/driver-portal/components/portal-shell';
import { PortalSectionLabel } from '@/features/driver-portal/components/portal-ui';
import { formatKm } from '@/features/driver-portal/lib/portal';
import { VehicleStatusChip } from '@/features/workshop-portal/components/workshop-ui';
import { useWorkshopVehicles } from '@/features/workshop-portal/hooks/use-workshop';
import { openFaultsLabel, workshopHref } from '@/features/workshop-portal/lib/workshop';
import { getApiErrorMessage } from '@/lib/api-error';

/** Vozni park: every vehicle with its odometer, whether it may be driven and open faults. */
export function WorkshopFleet({ token }: { token: string }) {
  const query = useWorkshopVehicles(token);

  return (
    <div className="flex flex-col gap-2.5">
      <PortalSectionLabel>Vozni park · izaberite vozilo</PortalSectionLabel>
      {query.isPending ? (
        <Skeleton className="h-40 w-full rounded-2xl" />
      ) : query.isError ? (
        <PortalMessage title="Vozila nisu učitana" description={getApiErrorMessage(query.error)} />
      ) : query.data.length === 0 ? (
        <div className="bg-card flex flex-col items-center gap-2 rounded-2xl border px-4 py-10 text-center">
          <Bus className="text-muted-foreground size-8" aria-hidden />
          <p className="text-muted-foreground text-sm">Kancelarija još nije unela vozila.</p>
        </div>
      ) : (
        query.data.map((vehicle) => (
          <Link
            key={vehicle.id}
            href={workshopHref.vehicle(token, vehicle.id)}
            className="bg-card hover:bg-accent flex flex-col gap-3 rounded-2xl border p-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-mono text-lg font-bold">{vehicle.licensePlate}</p>
                <p className="text-muted-foreground text-[13px]">
                  {vehicle.make} {vehicle.model}
                </p>
              </div>
              <VehicleStatusChip status={vehicle.status} />
            </div>
            <div className="flex items-center justify-between gap-3 text-sm">
              <span>
                <span className="text-muted-foreground">Km sat </span>
                <span className="font-semibold">{formatKm(vehicle.currentMileage)}</span>
              </span>
              <span className="flex items-center gap-1 font-medium">
                {vehicle.openFaults > 0 ? (
                  <span className="text-red-700 dark:text-red-300">
                    {openFaultsLabel(vehicle.openFaults)}
                  </span>
                ) : (
                  <span className="text-muted-foreground">Bez otvorenih kvarova</span>
                )}
                <ChevronRight className="text-muted-foreground size-4" aria-hidden />
              </span>
            </div>
          </Link>
        ))
      )}
    </div>
  );
}
