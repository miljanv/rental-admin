import type { Metadata } from 'next';

import { TransportPermitsManager } from '@/features/transport-permits/components/transport-permits-manager';

export const metadata: Metadata = {
  title: 'Dozvole',
};

export default function PermitsPage() {
  return <TransportPermitsManager />;
}
