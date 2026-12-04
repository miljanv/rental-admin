'use client';

import { useOrganizationUsage } from '@/features/auth/hooks/use-organization-usage';
import { useWorkplacePending } from '@/features/driver-workplace/hooks/use-driver-workplace';
import { cn } from '@/lib/utils';

/** Sidebar count of vehicles with workshop changes nobody in the office has opened yet. */
export function WorkshopUpdatesBadge() {
  const query = useWorkplacePending();
  const count = query.data?.workshopUpdates ?? 0;

  if (count === 0) {
    return null;
  }

  return (
    <span
      className="ml-auto rounded-full bg-red-600 px-1.5 py-0.5 text-[11px] leading-none font-semibold text-white tabular-nums"
      aria-label={`${count} vozila sa novim promenama iz radionice`}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

/** Red dot for one vehicle the mechanic changed; shown only while the workshop extra is on. */
export function WorkshopUpdateDot({
  updatedAt,
  className,
}: {
  updatedAt: string | null;
  className?: string;
}) {
  const usage = useOrganizationUsage();

  if (!updatedAt || !usage.data?.features.workshop) {
    return null;
  }

  return (
    <span
      className={cn('inline-block size-2 shrink-0 rounded-full bg-red-600', className)}
      role="status"
      aria-label="Nova promena iz radionice"
      title="Nova promena iz radionice"
    />
  );
}
