import type { Metadata } from 'next';
import { Suspense } from 'react';

import { InvoicesScreen } from '@/features/invoices/components/invoices-screen';

export const metadata: Metadata = {
  title: 'Fakture',
};

export default function InvoicesPage() {
  return (
    <Suspense>
      <InvoicesScreen />
    </Suspense>
  );
}
