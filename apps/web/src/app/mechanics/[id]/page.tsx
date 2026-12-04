import type { Metadata } from 'next';

import { MechanicProfile } from '@/features/mechanics/components/mechanic-screens';

export const metadata: Metadata = {
  title: 'Majstor',
};

export default async function MechanicPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  return <MechanicProfile mechanicId={id} />;
}
