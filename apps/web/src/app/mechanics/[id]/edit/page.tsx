import type { Metadata } from 'next';

import { EditMechanicScreen } from '@/features/mechanics/components/mechanic-screens';

export const metadata: Metadata = {
  title: 'Izmena majstora',
};

export default async function EditMechanicPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  return <EditMechanicScreen mechanicId={id} />;
}
