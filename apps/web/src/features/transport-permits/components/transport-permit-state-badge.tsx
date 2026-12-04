import { TRANSPORT_PERMIT_STATE_LABELS, type TransportPermitState } from '@rental-admin/shared';

import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

const STATE_CLASS: Record<TransportPermitState, string> = {
  AVAILABLE: 'border-transparent bg-emerald-500/10 text-emerald-800 dark:text-emerald-300',
  USED: 'border-transparent bg-blue-500/10 text-blue-800 dark:text-blue-300',
  OVERDUE: 'border-transparent bg-red-500/10 text-red-800 dark:text-red-300',
  RETURNED: 'text-muted-foreground',
};

export function TransportPermitStateBadge({ state }: { state: TransportPermitState }) {
  return (
    <Badge variant="secondary" className={cn(STATE_CLASS[state])}>
      {TRANSPORT_PERMIT_STATE_LABELS[state]}
    </Badge>
  );
}
