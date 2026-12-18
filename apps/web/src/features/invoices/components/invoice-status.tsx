import {
  ISSUED_INVOICE_STATUS_LABELS,
  SEF_INVOICE_STATUS_LABELS,
  type IssuedInvoiceDto,
  type IssuedInvoiceStatus,
  type SefInvoiceStatus,
} from '@rental-admin/shared';

import { localTodayIso } from '@/lib/format';
import { cn } from '@/lib/utils';

const STATUS_DOT: Record<IssuedInvoiceStatus, string> = {
  UNINVOICED: 'bg-orange-500',
  UNPAID: 'bg-amber-500',
  PARTIAL: 'bg-sky-500',
  OVERDUE: 'bg-red-500',
  PAID: 'bg-emerald-500',
  VOIDED: 'bg-muted-foreground/50',
};

const STATUS_TEXT: Record<IssuedInvoiceStatus, string> = {
  UNINVOICED: 'text-orange-700 dark:text-orange-300',
  UNPAID: 'text-amber-700 dark:text-amber-300',
  PARTIAL: 'text-sky-700 dark:text-sky-300',
  OVERDUE: 'text-red-700 dark:text-red-300',
  PAID: 'text-emerald-700 dark:text-emerald-300',
  VOIDED: 'text-muted-foreground',
};

type SefTone = 'ok' | 'waiting' | 'error' | 'closed';

const SEF_TONE: Record<SefInvoiceStatus, SefTone> = {
  PENDING: 'waiting',
  FAILED: 'error',
  NEW: 'waiting',
  DRAFT: 'waiting',
  SENDING: 'waiting',
  SENT: 'waiting',
  APPROVED: 'ok',
  REJECTED: 'error',
  CANCELLED: 'closed',
  STORNO: 'closed',
  PAID: 'ok',
  OVERDUE: 'ok',
  ARCHIVED: 'ok',
  DELETED: 'closed',
  MISTAKE: 'error',
  UNKNOWN: 'waiting',
};

const SEF_TONE_DOT: Record<SefTone, string> = {
  ok: 'bg-emerald-500',
  waiting: 'bg-sky-500',
  error: 'bg-red-500',
  closed: 'bg-muted-foreground/50',
};

function DotLabel({ dot, label, className }: { dot: string; label: string; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-sm font-medium', className)}>
      <span className={cn('size-2 shrink-0 rounded-full', dot)} aria-hidden />
      {label}
    </span>
  );
}

const daysBetween = (fromIso: string, toIso: string): number =>
  Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 86_400_000);

/** What the customer's payment looks like, with the due date or how late it is underneath. */
export function InvoicePaymentStatus({ invoice }: { invoice: IssuedInvoiceDto }) {
  const today = localTodayIso();
  let hint: string | null = null;

  if (invoice.status === 'OVERDUE' && invoice.dueDate) {
    const days = daysBetween(invoice.dueDate, today);

    hint = `kasni ${days} ${days === 1 ? 'dan' : 'dana'}`;
  } else if ((invoice.status === 'UNPAID' || invoice.status === 'PARTIAL') && invoice.dueDate) {
    const days = daysBetween(today, invoice.dueDate);

    hint = days === 0 ? 'rok danas' : `rok za ${days} ${days === 1 ? 'dan' : 'dana'}`;
  }

  return (
    <div className="space-y-0.5">
      <DotLabel
        dot={STATUS_DOT[invoice.status]}
        label={ISSUED_INVOICE_STATUS_LABELS[invoice.status]}
        className={STATUS_TEXT[invoice.status]}
      />
      {hint ? <span className="text-muted-foreground block pl-3.5 text-xs">{hint}</span> : null}
    </div>
  );
}

/** The latest SEF attempt as a dot and a label; a dash when the invoice never went to SEF. */
export function InvoiceSefStatus({ invoice }: { invoice: IssuedInvoiceDto }) {
  if (invoice.kind === 'UNINVOICED_TRIP') {
    return <span className="text-muted-foreground text-sm">—</span>;
  }

  if (!invoice.sef) {
    return <span className="text-muted-foreground text-sm">Nije poslata</span>;
  }

  return (
    <DotLabel
      dot={SEF_TONE_DOT[SEF_TONE[invoice.sef.status]]}
      label={SEF_INVOICE_STATUS_LABELS[invoice.sef.status]}
    />
  );
}
