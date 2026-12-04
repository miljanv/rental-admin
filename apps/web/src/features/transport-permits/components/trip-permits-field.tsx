'use client';

import type { TripTransportPermitDto } from '@rental-admin/shared';
import { FileBadge } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import { MultiSelectField } from '@/components/common/multi-select-field';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useAvailableTransportPermits } from '@/features/transport-permits/hooks/use-transport-permits';
import {
  transportPermitLabel,
  tripNeedsPermit,
} from '@/features/transport-permits/lib/transport-permit';
import { formatDate } from '@/lib/format';

interface TripPermitsFieldProps {
  country: string | null | undefined;
  departureDate: string | null | undefined;
  /** Set when editing, so the trip's own permits stay on the list. */
  tripId?: string;
  /** Permits the trip already holds, shown even when the list has not loaded yet. */
  current?: TripTransportPermitDto[];
  selected: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  error?: string;
}

const isIsoDate = (value: string | null | undefined): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

/**
 * Active ministry permits for a trip abroad. Hidden for a domestic trip unless the trip already
 * holds a permit or the user asks for the list.
 */
export function TripPermitsField({
  country,
  departureDate,
  tripId,
  current = [],
  selected,
  onChange,
  disabled,
  error,
}: TripPermitsFieldProps) {
  const [shownByHand, setShownByHand] = useState(false);
  const visible = tripNeedsPermit(country) || selected.length > 0 || shownByHand;
  const query = useAvailableTransportPermits(
    {
      ...(isIsoDate(departureDate) ? { departureDate } : {}),
      ...(tripId ? { tripId } : {}),
    },
    visible,
  );

  if (!visible) {
    return (
      <Button
        type="button"
        variant="link"
        size="sm"
        className="h-auto px-0"
        onClick={() => setShownByHand(true)}
      >
        <FileBadge className="size-4" aria-hidden />
        Dodaj dozvolu ministarstva
      </Button>
    );
  }

  const permits = query.data ?? [];
  const known = new Set(permits.map((permit) => permit.id));
  const options = [
    ...permits.map((permit) => ({
      value: permit.id,
      label: (
        <span>
          {transportPermitLabel(permit)}
          <span className="text-muted-foreground block text-xs">
            rok {formatDate(permit.deadline)}
          </span>
        </span>
      ),
    })),
    // A permit on the trip that the list no longer offers still has to be removable.
    ...current
      .filter((permit) => !known.has(permit.id))
      .map((permit) => ({
        value: permit.id,
        label: (
          <span>
            {transportPermitLabel(permit)}
            <span className="text-muted-foreground block text-xs">
              rok {formatDate(permit.deadline)}
            </span>
          </span>
        ),
      })),
  ];

  return (
    <div className="space-y-1.5">
      <Label htmlFor="permitIds">Dozvole ministarstva (opciono)</Label>
      {query.isPending ? (
        <Skeleton className="h-16 w-full" />
      ) : query.isError ? (
        <p className="text-destructive text-sm">Dozvole nisu učitane. Osvežite stranicu.</p>
      ) : (
        <MultiSelectField
          options={options}
          selected={selected}
          onChange={onChange}
          disabled={disabled}
          emptyLabel="Nema aktivnih dozvola sa rokom do dana polaska."
        />
      )}
      {error ? (
        <p className="text-destructive text-xs">{error}</p>
      ) : (
        <p className="text-muted-foreground text-xs">
          Obično jedna dozvola po autobusu. Izabrana dozvola se vodi kao iskorišćena.{' '}
          <Link href="/permits" className="underline underline-offset-2">
            Sve dozvole
          </Link>
        </p>
      )}
    </div>
  );
}
