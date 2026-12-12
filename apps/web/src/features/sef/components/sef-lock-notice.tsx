import {
  SEF_INVOICE_CANCELLABLE_STATUSES,
  SEF_INVOICE_STATUS_LABELS,
  SEF_INVOICE_STORNO_STATUSES,
  type SefInvoiceDto,
} from '@rental-admin/shared';
import { Lock } from 'lucide-react';

import { cn } from '@/lib/utils';

/** What the office has to do on SEF before the invoice can change again. */
function unlockStep(invoice: SefInvoiceDto): string {
  if (SEF_INVOICE_CANCELLABLE_STATUSES.includes(invoice.status)) {
    return 'Kupac ga još nije prihvatio, pa ga možete otkazati: u kartici „SEF (e-faktura)“ kliknite „Otkaži“ i upišite razlog.';
  }

  if (SEF_INVOICE_STORNO_STATUSES.includes(invoice.status)) {
    return 'Kupac ga je već prihvatio, pa se više ne otkazuje nego stornira: u kartici „SEF (e-faktura)“ kliknite „Storniraj“ i upišite razlog.';
  }

  if (invoice.status === 'PENDING' && !invoice.sefSalesInvoiceId) {
    return 'Slanje nije završeno i ne zna se da li ga je SEF primio: u kartici „SEF (e-faktura)“ kliknite „Pošalji ponovo“ (SEF ga neće dobiti dvaput), pa ga otkažite.';
  }

  return 'Status sa SEF-a nije poznat: u kartici „SEF (e-faktura)“ kliknite „Osveži status“, pa ga otkažite ili stornirajte kada to bude ponuđeno.';
}

/**
 * Why a trip's invoice (and the trip itself) cannot be changed while its invoice stands on SEF,
 * and the one step that unlocks it. After that the invoice is fixed and sent again as RC-…-2.
 */
export function SefLockNotice({
  invoice,
  className,
}: {
  invoice: SefInvoiceDto;
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cn(
        'flex gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200',
        className,
      )}
    >
      <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="space-y-1">
        <p className="font-medium">
          Faktura je zaključana: račun {invoice.invoiceNumber} je na SEF-u (
          {SEF_INVOICE_STATUS_LABELS[invoice.status].toLowerCase()}).
        </p>
        <p>
          Iznos, kupac, datumi i relacija ne mogu da se menjaju, a vožnja ne može da se obriše, dok
          se račun ne poništi na SEF-u. {unlockStep(invoice)}
        </p>
        <p className="text-xs opacity-80">
          Posle toga ispravite fakturu i ponovo je pošaljite. Novi račun dobija broj{' '}
          {invoice.invoiceNumber.replace(/-\d+$/, '')}-2 (ili sledeći slobodan).
        </p>
      </div>
    </div>
  );
}
