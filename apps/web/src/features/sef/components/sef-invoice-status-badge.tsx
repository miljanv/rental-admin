import { SEF_INVOICE_STATUS_LABELS, type SefInvoiceStatus } from '@rental-admin/shared';

import { Badge } from '@/components/ui/badge';

const VARIANT: Record<SefInvoiceStatus, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  PENDING: 'outline',
  FAILED: 'destructive',
  NEW: 'outline',
  DRAFT: 'outline',
  SENDING: 'outline',
  SENT: 'default',
  APPROVED: 'default',
  REJECTED: 'destructive',
  CANCELLED: 'secondary',
  STORNO: 'secondary',
  PAID: 'default',
  OVERDUE: 'destructive',
  ARCHIVED: 'secondary',
  DELETED: 'secondary',
  MISTAKE: 'destructive',
  UNKNOWN: 'outline',
};

export function SefInvoiceStatusBadge({ status }: { status: SefInvoiceStatus }) {
  return <Badge variant={VARIANT[status]}>{SEF_INVOICE_STATUS_LABELS[status]}</Badge>;
}
