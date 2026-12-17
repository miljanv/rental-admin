'use client';

import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

/** "AM, B, C" → ["AM", "B", "C"], dropping empty items. */
export const splitCommaList = (value: string): string[] =>
  value
    .split(',')
    .map((token) => token.trim())
    .filter(Boolean);

interface TruncatedListProps {
  items: string[];
  className?: string;
  mono?: boolean;
}

/**
 * The first item and a "+N" badge; the whole list shows on hover.
 * Render it inside a `TooltipProvider`.
 */
export function TruncatedList({ items, className, mono }: TruncatedListProps) {
  const first = items[0];
  const rest = items.slice(1);

  if (!first) {
    return <span className="text-muted-foreground">—</span>;
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className={cn(
            'flex max-w-full cursor-default items-center gap-1.5 bg-transparent p-0 text-left text-sm font-normal',
            className,
          )}
        >
          <span className={cn('min-w-0 truncate', mono && 'font-mono text-xs')}>{first}</span>
          {rest.length > 0 ? (
            <Badge variant="secondary" className="px-1.5 font-normal tabular-nums">
              +{rest.length}
            </Badge>
          ) : null}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-sm flex-col items-start gap-1 py-2 text-left">
        {items.map((item, index) => (
          <span key={`${item}:${index}`} className={cn('block', mono && 'font-mono')}>
            {item}
          </span>
        ))}
      </TooltipContent>
    </Tooltip>
  );
}
