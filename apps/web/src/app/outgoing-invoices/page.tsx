import { redirect } from 'next/navigation';

/** Moved into "Fakture"; old links and bookmarks land on its SEF tab. */
export default function OutgoingInvoicesPage(): never {
  redirect('/invoices?tab=sef');
}
