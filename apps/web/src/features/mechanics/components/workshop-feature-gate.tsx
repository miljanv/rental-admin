'use client';

import { Wrench } from 'lucide-react';

import { EmptyState } from '@/components/common/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { useOrganizationUsage } from '@/features/auth/hooks/use-organization-usage';

/**
 * Shows the Majstori screens only to an organization that pays for the workshop. Opened directly
 * by address while it is off, the page explains instead of failing on every request.
 */
export function WorkshopFeatureGate({ children }: { children: React.ReactNode }) {
  const usage = useOrganizationUsage();

  if (usage.isPending) {
    return <Skeleton className="h-64 w-full" />;
  }

  if (!usage.data?.features.workshop) {
    return (
      <EmptyState
        icon={Wrench}
        title="Radionica nije uključena"
        description="Majstori i portal radionice su dodatna opcija. Javite se podršci da je uključimo za vašu firmu."
      />
    );
  }

  return <>{children}</>;
}
