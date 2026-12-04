import type { Metadata } from 'next';

import { MechanicsList } from '@/features/mechanics/components/mechanics-list';

export const metadata: Metadata = {
  title: 'Majstori',
};

export default function MechanicsPage() {
  return <MechanicsList />;
}
