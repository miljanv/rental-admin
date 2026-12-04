import type { Metadata } from 'next';

import { MechanicForm } from '@/features/mechanics/components/mechanic-form';

export const metadata: Metadata = {
  title: 'Novi majstor',
};

export default function NewMechanicPage() {
  return <MechanicForm />;
}
