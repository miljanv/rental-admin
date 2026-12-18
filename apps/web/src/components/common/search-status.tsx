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
      className="text-primary pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin"
      aria-label="Pretraživanje…"
      role="status"
    />
  );
}

/** "Učitavanje…" with a spinner, for lists and pickers that are fetching. */
export function LoadingBadge({ label = 'Učitavanje podataka…' }: { label?: string }) {
  return (
    <span
      role="status"
      className="bg-background text-foreground inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium shadow-sm"
    >
      <LoaderCircle className="text-primary size-3.5 animate-spin" aria-hidden />
      {label}
    </span>
  );
}

/**
 * Dims a table while its new rows load and says so over it, so the old rows are not mistaken
 * for the result.
 */
export function RefreshingContent({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <div aria-busy={active} className="relative">
      <div className={cn('transition-opacity', active && 'pointer-events-none opacity-40')}>
        {children}
      </div>
      {active ? (
        <div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex justify-center">
          <LoadingBadge />
        </div>
      ) : null}
    </div>
  );
}
