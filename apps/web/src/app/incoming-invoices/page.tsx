import { redirect } from 'next/navigation';

/** Moved into "Fakture"; old links and bookmarks land on its Primljene tab. */
export default function IncomingInvoicesPage(): never {
  redirect('/invoices?tab=received');
}
