import type { Metadata } from 'next';

import { SefPurchaseInvoicesManager } from '@/features/sef/components/sef-purchase-invoices-manager';

export const metadata: Metadata = {
  title: 'Ulazni računi',
};

export default function IncomingInvoicesPage() {
  return <SefPurchaseInvoicesManager />;
}
