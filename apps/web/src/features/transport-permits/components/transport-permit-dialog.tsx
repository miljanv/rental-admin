'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  transportPermitDeadline,
  transportPermitWriteSchema,
  type TransportPermitDto,
  type TransportPermitWriteInput,
  type TransportPermitWriteRequest,
} from '@rental-admin/shared';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { DateField } from '@/components/common/date-field';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useSaveTransportPermit } from '@/features/transport-permits/hooks/use-transport-permits';
import { transportPermitFormValues } from '@/features/transport-permits/lib/transport-permit';
import { formatDate } from '@/lib/format';

function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p className="text-destructive text-xs">{error}</p>
      ) : hint ? (
        <p className="text-muted-foreground text-xs">{hint}</p>
      ) : null}
    </div>
  );
}

function PermitForm({ permit, onDone }: { permit?: TransportPermitDto; onDone: () => void }) {
  const mutation = useSaveTransportPermit();
  const form = useForm<TransportPermitWriteInput, unknown, TransportPermitWriteRequest>({
    resolver: zodResolver(transportPermitWriteSchema),
    defaultValues: transportPermitFormValues(permit),
  });
  const errors = form.formState.errors;
  const assignedAt = useWatch({ control: form.control, name: 'assignedAt' });
  const isPending = mutation.isPending;

  const onSubmit = form.handleSubmit(async (body) => {
    try {
      await mutation.mutateAsync({ id: permit?.id, body });
      onDone();
    } catch {
      // The mutation shows a toast.
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <DialogHeader>
        <DialogTitle>{permit ? 'Izmena dozvole' : 'Nova dozvola'}</DialogTitle>
        <DialogDescription>
          Dozvola se mora iskoristiti ili razdužiti u roku od 3 meseca od zaduženja.
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="permit-number" label="Broj dozvole" error={errors.number?.message}>
          <Input
            id="permit-number"
            autoComplete="off"
            disabled={isPending}
            aria-invalid={Boolean(errors.number)}
            {...form.register('number')}
          />
        </Field>
        <Field id="permit-country" label="Država (opciono)" error={errors.country?.message}>
          <Input
            id="permit-country"
            placeholder="npr. Austrija"
            disabled={isPending}
            aria-invalid={Boolean(errors.country)}
            {...form.register('country')}
          />
        </Field>
        <Field
          id="permit-assigned"
          label="Datum zaduženja"
          error={errors.assignedAt?.message}
          hint={
            assignedAt && /^\d{4}-\d{2}-\d{2}$/.test(assignedAt)
              ? `Rok za razduženje: ${formatDate(transportPermitDeadline(assignedAt))}`
              : undefined
          }
        >
          <Controller
            control={form.control}
            name="assignedAt"
            render={({ field }) => (
              <DateField
                id="permit-assigned"
                value={field.value ?? ''}
                onChange={field.onChange}
                disabled={isPending}
                aria-invalid={Boolean(errors.assignedAt)}
              />
            )}
          />
        </Field>
        {permit ? (
          <Field
            id="permit-returned"
            label="Datum razduženja (opciono)"
            error={errors.returnedAt?.message}
          >
            <Controller
              control={form.control}
              name="returnedAt"
              render={({ field }) => (
                <DateField
                  id="permit-returned"
                  value={field.value ?? ''}
                  onChange={field.onChange}
                  disabled={isPending}
                  aria-invalid={Boolean(errors.returnedAt)}
                />
              )}
            />
          </Field>
        ) : null}
        <div className="sm:col-span-2">
          <Field id="permit-note" label="Napomena (opciono)" error={errors.note?.message}>
            <Textarea id="permit-note" rows={2} disabled={isPending} {...form.register('note')} />
          </Field>
        </div>
      </div>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onDone} disabled={isPending}>
          Otkaži
        </Button>
        <Button type="submit" disabled={isPending}>
          {isPending ? 'Čuvanje…' : permit ? 'Sačuvaj izmene' : 'Zaduži dozvolu'}
        </Button>
      </div>
    </form>
  );
}

interface TransportPermitDialogProps {
  /** `'new'` opens an empty form; a permit opens it for editing; null closes it. */
  permit: TransportPermitDto | 'new' | null;
  onOpenChange: (isOpen: boolean) => void;
}

export function TransportPermitDialog({ permit, onOpenChange }: TransportPermitDialogProps) {
  return (
    <Dialog open={permit !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        {/* Mounted only while open, so every opening starts from the stored values. */}
        {permit ? (
          <PermitForm
            key={permit === 'new' ? 'new' : permit.id}
            permit={permit === 'new' ? undefined : permit}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
