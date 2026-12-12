import type { Metadata } from 'next';

import { SefSalesInvoicesManager } from '@/features/sef/components/sef-sales-invoices-manager';

export const metadata: Metadata = {
  title: 'Izlazni računi',
};

export default function OutgoingInvoicesPage() {
  return <SefSalesInvoicesManager />;
}
