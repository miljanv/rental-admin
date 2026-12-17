import { LoaderCircle } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

/** True while a paginated list still shows the previous rows and fetches the new ones. */
export const isShowingStaleRows = (query: {
  isFetching: boolean;
  isPlaceholderData: boolean;
}): boolean => query.isFetching && query.isPlaceholderData;

/** Spinner at the right edge of a search field; its parent must be `relative`. */
export function SearchSpinner({ active }: { active: boolean }) {
  if (!active) {
    return null;
  }

  return (
    <LoaderCircle
      className="text-muted-foreground pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin"
      aria-label="Pretraživanje…"
      role="status"
    />
  );
}

/** Dims a table while its new rows load, so the old ones are not mistaken for the result. */
export function RefreshingContent({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <div aria-busy={active} className={cn('transition-opacity', active && 'opacity-50')}>
      {children}
    </div>
  );
}
