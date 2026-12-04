'use client';

import type { TransportPermitDto } from '@rental-admin/shared';
import { useState } from 'react';

import { DateField } from '@/components/common/date-field';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { useReturnTransportPermit } from '@/features/transport-permits/hooks/use-transport-permits';
import { localTodayIso } from '@/lib/format';

function ReturnForm({ permit, onDone }: { permit: TransportPermitDto; onDone: () => void }) {
  const mutation = useReturnTransportPermit();
  const [returnedAt, setReturnedAt] = useState(localTodayIso);
  const tooEarly = returnedAt !== '' && returnedAt < permit.assignedAt;

  const submit = async () => {
    try {
      await mutation.mutateAsync({ id: permit.id, body: { returnedAt } });
      onDone();
    } catch {
      // The mutation shows a toast.
    }
  };

  return (
    <div className="space-y-4">
      <DialogHeader>
        <DialogTitle>Razduži dozvolu {permit.number}</DialogTitle>
        <DialogDescription>
          {permit.trip
            ? 'Dozvola je iskorišćena i vraća se ministarstvu. Ostaje vezana za vožnju u istoriji.'
            : 'Dozvola nije iskorišćena i vraća se ministarstvu.'}
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-1.5">
        <Label htmlFor="permit-return-date">Datum razduženja</Label>
        <DateField
          id="permit-return-date"
          value={returnedAt}
          onChange={setReturnedAt}
          disabled={mutation.isPending}
          aria-invalid={tooEarly}
        />
        {tooEarly ? (
          <p className="text-destructive text-xs">
            Datum razduženja ne može biti pre datuma zaduženja.
          </p>
        ) : null}
      </div>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onDone} disabled={mutation.isPending}>
          Otkaži
        </Button>
        <Button
          type="button"
          onClick={() => void submit()}
          disabled={mutation.isPending || returnedAt === '' || tooEarly}
        >
          {mutation.isPending ? 'Čuvanje…' : 'Razduži'}
        </Button>
      </div>
    </div>
  );
}

export function ReturnTransportPermitDialog({
  permit,
  onOpenChange,
}: {
  permit: TransportPermitDto | null;
  onOpenChange: (isOpen: boolean) => void;
}) {
  return (
    <Dialog open={permit !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        {permit ? (
          <ReturnForm key={permit.id} permit={permit} onDone={() => onOpenChange(false)} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
