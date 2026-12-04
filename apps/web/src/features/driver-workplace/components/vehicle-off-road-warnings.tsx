'use client';

import { WORKSHOP_VEHICLE_STATUS_LABELS } from '@rental-admin/shared';
import { TriangleAlert } from 'lucide-react';
import Link from 'next/link';

import { useOrganizationUsage } from '@/features/auth/hooks/use-organization-usage';
import { useVehicleOffRoadWarnings } from '@/features/driver-workplace/hooks/use-driver-workplace';
import { formatDate } from '@/lib/format';

/**
 * Vehicles the workshop marked as not fit to drive that still have trips assigned. Shows nothing
 * while loading, on error, or when there is nothing to swap.
 */
export function VehicleOffRoadWarnings() {
  const usage = useOrganizationUsage();
  const query = useVehicleOffRoadWarnings(usage.data?.features.workshop === true);

  if (!query.data || query.data.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="off-road-title"
      className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100"
    >
      <div className="flex items-start gap-2">
        <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden />
        <div>
          <h2 id="off-road-title" className="font-semibold">
            Vozila van upotrebe sa dodeljenim vožnjama
          </h2>
          <p className="text-sm">
            Radionica je označila da ova vozila ne smeju u vožnju. Zamenite vozilo na vožnjama
            ispod.
          </p>
        </div>
      </div>
      <ul className="space-y-3">
        {query.data.map((warning) => (
          <li key={warning.vehicle.id} className="space-y-1">
            <p className="text-sm font-medium">
              <Link
                href={`/vehicles/${warning.vehicle.id}`}
                className="underline-offset-4 hover:underline"
              >
                {warning.vehicle.licensePlate}
              </Link>{' '}
              · {WORKSHOP_VEHICLE_STATUS_LABELS[warning.status]}
            </p>
            <ul className="space-y-0.5 pl-4 text-sm">
              {warning.trips.map((trip) => (
                <li key={trip.id} className="list-disc">
                  <Link href={`/trips/${trip.id}`} className="underline-offset-4 hover:underline">
                    {formatDate(trip.departureDate)} · {trip.origin} → {trip.destination}
                  </Link>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}
