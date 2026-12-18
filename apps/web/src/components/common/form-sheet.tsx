'use client';

import type { ReactNode } from 'react';

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

interface FormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  /** `md` (default) for a record form; `lg` for wide forms such as a bulk entry grid. */
  size?: 'md' | 'lg';
  children: ReactNode;
}

/**
 * An existing card form, opened in the side panel instead of above the list. The card's own
 * frame and title give way to the panel's, and the form's last row (its buttons) stays at the
 * bottom while the fields scroll.
 */
export function FormSheet({
  open,
  onOpenChange,
  title,
  description,
  size = 'md',
  children,
}: FormSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className={cn(
          'w-full gap-0 data-[side=right]:w-full',
          size === 'lg' ? 'data-[side=right]:sm:max-w-4xl' : 'data-[side=right]:sm:max-w-xl',
        )}
      >
        <SheetHeader className="border-b px-6 py-4 pr-12">
          <SheetTitle>{title}</SheetTitle>
          {description ? <SheetDescription>{description}</SheetDescription> : null}
        </SheetHeader>
        <div
          className={cn(
            'min-h-0 flex-1 overflow-y-auto overscroll-contain',
            // The card becomes the panel's body: no second frame or title; its hint text stays.
            '[&_[data-slot=card]]:border-0 [&_[data-slot=card]]:bg-transparent [&_[data-slot=card]]:pt-6 [&_[data-slot=card]]:pb-0 [&_[data-slot=card]]:shadow-none [&_[data-slot=card]]:ring-0',
            '[&_[data-slot=card-title]]:hidden [&_[data-slot=card-header]]:px-6 [&_[data-slot=card-content]]:px-6',
            // The buttons row stays in reach at the bottom.
            '[&_form>*:last-child]:bg-popover [&_form>*:last-child]:sticky [&_form>*:last-child]:bottom-0 [&_form>*:last-child]:z-10 [&_form>*:last-child]:-mx-6 [&_form>*:last-child]:border-t [&_form>*:last-child]:px-6 [&_form>*:last-child]:py-3',
          )}
        >
          {open ? children : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
