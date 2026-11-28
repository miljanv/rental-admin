'use client';

import { Controller, get, type FieldValues, type Path, type UseFormReturn } from 'react-hook-form';

import { TimeField } from '@/components/common/time-field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

type AssignmentField =
  | 'departureTime'
  | 'pickupLocation'
  | 'pickupStreet'
  | 'pickupStreetNumber'
  | 'pickupCity'
  | 'organizerName'
  | 'organizerPhone'
  | 'itinerary';

type AssignmentValues = FieldValues & Partial<Record<AssignmentField, unknown>>;

interface TripAssignmentFieldsProps<T extends AssignmentValues, TOut extends FieldValues> {
  form: UseFormReturn<T, unknown, TOut>;
  disabled: boolean;
  /** Prefix for element ids, so two forms on one page do not share ids. */
  idPrefix?: string;
}

/**
 * Pickup time and address, organizer and program for a trip series: what every day's driver sees
 * in the portal. Laid out like the single-trip form.
 */
export function TripAssignmentFields<T extends AssignmentValues, TOut extends FieldValues>({
  form,
  disabled,
  idPrefix = '',
}: TripAssignmentFieldsProps<T, TOut>) {
  // The form type is generic; the names below exist on every form that uses this component.
  const name = (field: AssignmentField): Path<T> => field as Path<T>;
  const errorOf = (field: AssignmentField): string | undefined => {
    const message: unknown = get(form.formState.errors, field)?.message;
    return typeof message === 'string' ? message : undefined;
  };
  const id = (field: AssignmentField): string => `${idPrefix}${field}`;

  const text = (
    field: AssignmentField,
    label: string,
    props: React.ComponentProps<typeof Input> = {},
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={id(field)}>{label}</Label>
      <Input
        id={id(field)}
        autoComplete="off"
        disabled={disabled}
        aria-invalid={Boolean(errorOf(field))}
        {...props}
        {...form.register(name(field))}
      />
      {errorOf(field) ? <p className="text-destructive text-xs">{errorOf(field)}</p> : null}
    </div>
  );

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Controller
        control={form.control}
        name={name('departureTime')}
        render={({ field }) => (
          <div className="space-y-1.5">
            <Label htmlFor={id('departureTime')}>Vreme postavke (00–24h)</Label>
            <TimeField
              id={id('departureTime')}
              value={typeof field.value === 'string' ? field.value : ''}
              onChange={field.onChange}
              onBlur={field.onBlur}
              disabled={disabled}
              aria-invalid={Boolean(errorOf('departureTime'))}
            />
            {errorOf('departureTime') ? (
              <p className="text-destructive text-xs">{errorOf('departureTime')}</p>
            ) : null}
          </div>
        )}
      />
      <fieldset className="col-span-full space-y-3 rounded-lg border p-3">
        <legend className="px-1 text-sm font-medium">Mesto postavke</legend>
        <p className="text-muted-foreground text-xs">
          Ulica, broj i grad su obavezni zajedno, da bi vozaču mapa pokazala tačno mesto.
        </p>
        <div className="grid gap-3 sm:grid-cols-[1fr_110px_1fr]">
          {text('pickupStreet', 'Ulica', { placeholder: 'npr. Bulevar oslobođenja' })}
          {text('pickupStreetNumber', 'Broj', { placeholder: 'npr. 10a' })}
          {text('pickupCity', 'Grad', { placeholder: 'npr. Novi Sad' })}
        </div>
        {text('pickupLocation', 'Opis mesta (opciono)', {
          placeholder: 'npr. ispred glavnog ulaza škole',
        })}
      </fieldset>
      {text('organizerName', 'Organizator putovanja (opciono)', {
        placeholder: 'npr. Saška Petrović',
      })}
      {text('organizerPhone', 'Telefon organizatora (opciono)', {
        type: 'tel',
        inputMode: 'tel',
        placeholder: 'npr. 063 115 5023',
      })}
      <div className="space-y-1.5 sm:col-span-2">
        <Label htmlFor={id('itinerary')}>Program putovanja (vozač ga vidi i potvrđuje)</Label>
        <Textarea
          id={id('itinerary')}
          rows={4}
          placeholder="Dan 1: … Dan 2: …"
          disabled={disabled}
          aria-invalid={Boolean(errorOf('itinerary'))}
          {...form.register(name('itinerary'))}
        />
        {errorOf('itinerary') ? (
          <p className="text-destructive text-xs">{errorOf('itinerary')}</p>
        ) : null}
      </div>
    </div>
  );
}
