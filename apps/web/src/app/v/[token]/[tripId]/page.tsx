import type { Metadata } from 'next';
import { Suspense } from 'react';

import { PortalTripScreen } from '@/features/driver-portal/components/portal-trip-screen';

export const metadata: Metadata = {
  title: 'Portal za vozača',
};

export default async function DriverPortalTripPage({
  params,
}: {
  params: Promise<{ token: string; tripId: string }>;
}) {
  const { token, tripId } = await params;

  return (
    <Suspense>
      <PortalTripScreen token={token} tripId={tripId} />
    </Suspense>
  );
}
