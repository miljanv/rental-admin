'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  buildTripSeriesOccurrenceDates,
  CONTRACT_STATUS_LABELS,
  contractRouteLabel,
  MAX_TRIP_DRIVERS,
  MAX_TRIP_VEHICLES,
  TRIP_SERIES_FREQUENCY_LABELS,
  TRIP_SERIES_FREQUENCIES,
  WEEKDAYS,
  WEEKDAY_SHORT_LABELS,
  type GenerateTripSeriesRequest,
} from '@rental-admin/shared';
import { Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';

import { DateField } from '@/components/common/date-field';
import { MultiSelectField } from '@/components/common/multi-select-field';
import { PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useContracts } from '@/features/contracts/hooks/use-contracts';
import { useDrivers } from '@/features/drivers/hooks/use-drivers';
import { ExistingPartnerHint } from '@/features/partners/components/existing-partner-hint';
import { PartnerNameInput } from '@/features/partners/components/partner-name-input';
import {
  findPartnerByName,
  partnerPickerLabel,
  sortPartnersForPicker,
} from '@/features/partners/lib/partner';
import { usePartners } from '@/features/partners/hooks/use-partners';
import { TripAssignmentFields } from '@/features/trips/components/trip-assignment-fields';
import { useGenerateTripSeries } from '@/features/trips/hooks/use-generate-trip-series';
import {
  EMPTY_TRIP_SERIES_FORM,
  tripSeriesFormSchema,
  type TripSeriesFormValues,
} from '@/features/trips/schemas/trip-series-form-schema';
import { revealTripFormErrors } from '@/features/trips/lib/trip-form-errors';
import { useVehicles } from '@/features/vehicles/hooks/use-vehicles';
import { selectableVehicles, vehicleSelectLabel } from '@/features/vehicles/lib/vehicle';
import { formatDate } from '@/lib/format';
import { sortAlphabetically } from '@/lib/sort-options';
import { cn } from '@/lib/utils';

interface FieldProps {
  id: string;
  label: string;
  error?: string;
  children: React.ReactNode;
}

function Field({ id, label, error, children }: FieldProps) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? <p className="text-destructive text-xs">{error}</p> : null}
    </div>
  );
}

const NONE = 'none';

/** Same field groups as the single-trip form, plus a "ponavljanje" (repeat rule) section. */
export function TripSeriesForm() {
  const generateMutation = useGenerateTripSeries();
  const [useFreeTextClient, setUseFreeTextClient] = useState(false);

  const form = useForm<TripSeriesFormValues, unknown, GenerateTripSeriesRequest>({
    resolver: zodResolver(tripSeriesFormSchema),
    defaultValues: EMPTY_TRIP_SERIES_FORM,
  });

  const errors = form.formState.errors;
  const pauseFields = useFieldArray({ control: form.control, name: 'pauses' });
  const frequency = useWatch({ control: form.control, name: 'frequency' });
  const watchedDaysOfWeek = useWatch({ control: form.control, name: 'daysOfWeek' });
  const startDate = useWatch({ control: form.control, name: 'startDate' });
  const endDate = useWatch({ control: form.control, name: 'endDate' });
  const watchedPauses = useWatch({ control: form.control, name: 'pauses' });
  const vehicleIds = useWatch({ control: form.control, name: 'vehicleIds' }) ?? [];
  const driverIds = useWatch({ control: form.control, name: 'driverIds' }) ?? [];
  const clientName = useWatch({ control: form.control, name: 'clientName' });
  const daysOfWeek = useMemo(() => watchedDaysOfWeek ?? [], [watchedDaysOfWeek]);
  const pauses = useMemo(() => watchedPauses ?? [], [watchedPauses]);

  const vehiclesQuery = useVehicles({
    page: 1,
    limit: 100,
    sortBy: 'licensePlate',
    sortOrder: 'asc',
  });
  const driversQuery = useDrivers({ page: 1, limit: 100, sortBy: 'lastName', sortOrder: 'asc' });
  const partnersQuery = usePartners({ page: 1, limit: 100, sortBy: 'type', sortOrder: 'asc' });
  const contractsQuery = useContracts({
    page: 1,
    limit: 100,
    sortBy: 'createdAt',
    sortOrder: 'desc',
  });

  const vehicleOptions = sortAlphabetically(
    selectableVehicles(vehiclesQuery.data?.vehicles ?? []),
    (vehicle) => vehicle.licensePlate,
  ).map((vehicle) => ({
    value: vehicle.id,
    label: vehicleSelectLabel(vehicle),
  }));
  const driverOptions = sortAlphabetically(
    driversQuery.data?.drivers ?? [],
    (driver) => `${driver.firstName} ${driver.lastName}`,
  ).map((driver) => ({
    value: driver.id,
    label: `${driver.firstName} ${driver.lastName}`,
  }));
  const partners = sortPartnersForPicker(partnersQuery.data?.partners ?? []);
  const matchedPartner = useFreeTextClient ? findPartnerByName(partners, clientName) : undefined;

  const linkPartner = (partnerId: string): void => {
    setUseFreeTextClient(false);
    form.setValue('clientName', '');
    form.setValue('partnerId', partnerId, { shouldDirty: true });
  };

  // A typed name that matches a registered partner is saved as that partner,
  // otherwise reports would show the same client twice.
  const withMatchedPartner = <T extends { partnerId: string | null; clientName: string | null }>(
    values: T,
  ): T => {
    const match = useFreeTextClient ? findPartnerByName(partners, values.clientName) : undefined;
    return match ? { ...values, partnerId: match.id, clientName: null } : values;
  };
  const contracts = contractsQuery.data?.contracts ?? [];
  const occurrenceDates = useMemo(
    () =>
      buildTripSeriesOccurrenceDates({
        frequency,
        daysOfWeek,
        startDate,
        endDate,
        pauses,
      }),
    [daysOfWeek, endDate, frequency, pauses, startDate],
  );
  const periodDayCount = useMemo(() => {
    if (!startDate || !endDate || endDate < startDate) {
      return 0;
    }

    const start = new Date(`${startDate}T00:00:00.000Z`);
    const end = new Date(`${endDate}T00:00:00.000Z`);
    return Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
  }, [endDate, startDate]);

  const toggleWeekday = (day: number) => {
    const next = daysOfWeek.includes(day)
      ? daysOfWeek.filter((value) => value !== day)
      : [...daysOfWeek, day].sort((a, b) => a - b);
    form.setValue('daysOfWeek', next);
  };

  const onSubmit = form.handleSubmit(
    async (values) => {
      const dates = buildTripSeriesOccurrenceDates(values);
      if (
        periodDayCount > 62 &&
        !window.confirm(
          `Izabrani period je ${formatDate(values.startDate)} – ${formatDate(values.endDate)} i generisaće ${dates.length} vožnji. Da li ste sigurni da želite da nastavite?`,
        )
      ) {
        return;
      }

      await generateMutation.mutateAsync(withMatchedPartner(values));
    },
    (errors) => revealTripFormErrors(errors),
  );

  const isPending = generateMutation.isPending;

  return (
    <>
      <PageHeader
        title="Ponavljajuća vožnja"
        description="Definišite pravilo ponavljanja — generiše se posebna vožnja za svaki dan koji odgovara pravilu."
      />

      <form onSubmit={onSubmit} noValidate className="space-y-6">
        <Card className="shadow-none">
          <CardHeader>
            <CardTitle>Naručilac</CardTitle>
            <CardDescription>Registrovan partner ili slobodan unos imena.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant={useFreeTextClient ? 'outline' : 'default'}
                onClick={() => {
                  setUseFreeTextClient(false);
                  form.setValue('clientName', '');
                }}
                disabled={isPending}
              >
                Partner iz evidencije
              </Button>
              <Button
                type="button"
                size="sm"
                variant={useFreeTextClient ? 'default' : 'outline'}
                onClick={() => {
                  setUseFreeTextClient(true);
                  form.setValue('partnerId', '');
                }}
                disabled={isPending}
              >
                Slobodan unos
              </Button>
            </div>

            {useFreeTextClient ? (
              <Field
                id="clientName"
                label="Naziv / ime naručioca"
                error={errors.clientName?.message as string | undefined}
              >
                <Controller
                  control={form.control}
                  name="clientName"
                  render={({ field }) => (
                    <PartnerNameInput
                      id="clientName"
                      value={field.value ?? ''}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                      disabled={isPending}
                    />
                  )}
                />
              </Field>
            ) : (
              <Controller
                control={form.control}
                name="partnerId"
                render={({ field }) => (
                  <Field
                    id="partnerId"
                    label="Partner"
                    error={errors.partnerId?.message as string | undefined}
                  >
                    <Select
                      value={field.value || NONE}
                      onValueChange={(value) => field.onChange(value === NONE ? '' : value)}
                      disabled={isPending || partnersQuery.isPending}
                    >
                      <SelectTrigger id="partnerId" className="w-full">
                        <SelectValue placeholder="Izaberite partnera" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE}>Nije izabran</SelectItem>
                        {partners.map((partner) => (
                          <SelectItem key={partner.id} value={partner.id}>
                            {partnerPickerLabel(partner)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                )}
              />
            )}

            {matchedPartner ? (
              <ExistingPartnerHint
                partner={matchedPartner}
                onLink={() => linkPartner(matchedPartner.id)}
                disabled={isPending}
              />
            ) : null}

            <Controller
              control={form.control}
              name="contractId"
              render={({ field }) => (
                <Field
                  id="contractId"
                  label="Povezan ugovor (opciono)"
                  error={errors.contractId?.message as string | undefined}
                >
                  <Select
                    value={field.value || NONE}
                    onValueChange={(value) => field.onChange(value === NONE ? '' : value)}
                    disabled={isPending || contractsQuery.isPending}
                  >
                    <SelectTrigger id="contractId" className="w-full">
                      <SelectValue placeholder="Nije povezano" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Nije povezano</SelectItem>
                      {contracts.map((contract) => (
                        <SelectItem key={contract.id} value={contract.id}>
                          {contractRouteLabel(contract)} — {CONTRACT_STATUS_LABELS[contract.status]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
            />
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardHeader>
            <CardTitle>Ponavljanje</CardTitle>
            <CardDescription>Period i učestalost generisanja.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field
              id="name"
              label="Naziv serije (opciono)"
              error={errors.name?.message as string | undefined}
            >
              <Input
                id="name"
                placeholder="npr. Polazište – Odredište"
                disabled={isPending}
                {...form.register('name')}
              />
            </Field>
            <Controller
              control={form.control}
              name="frequency"
              render={({ field }) => (
                <Field id="frequency" label="Učestalost" error={errors.frequency?.message}>
                  <Select value={field.value} onValueChange={field.onChange} disabled={isPending}>
                    <SelectTrigger id="frequency" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TRIP_SERIES_FREQUENCIES.map((value) => (
                        <SelectItem key={value} value={value}>
                          {TRIP_SERIES_FREQUENCY_LABELS[value]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
            />
            <Field id="startDate" label="Datum početka" error={errors.startDate?.message}>
              <Controller
                control={form.control}
                name="startDate"
                render={({ field }) => (
                  <DateField
                    id="startDate"
                    value={field.value}
                    onChange={(value) => {
                      field.onChange(value);
                      const currentEndDate = form.getValues('endDate');

                      if (value && (!currentEndDate || currentEndDate < value)) {
                        form.setValue('endDate', value, {
                          shouldDirty: true,
                          shouldValidate: true,
                        });
                      }
                    }}
                    disabled={isPending}
                  />
                )}
              />
            </Field>

            <Field id="endDate" label="Datum završetka" error={errors.endDate?.message}>
              <Controller
                control={form.control}
                name="endDate"
                render={({ field }) => (
                  <DateField
                    id="endDate"
                    value={field.value}
                    onChange={(value) => {
                      field.onChange(value);
                      void form.trigger('endDate');
                    }}
                    min={startDate}
                    disabled={isPending}
                  />
                )}
              />
            </Field>

            {startDate && endDate && endDate >= startDate ? (
              <div
                className={cn(
                  'rounded-lg border px-4 py-3 text-sm sm:col-span-2',
                  periodDayCount > 62
                    ? 'border-amber-400 bg-amber-50 text-amber-950 dark:bg-amber-950/30 dark:text-amber-100'
                    : 'bg-muted/40',
                )}
                aria-live="polite"
              >
                <p className="font-medium">
                  Period: {formatDate(startDate)} – {formatDate(endDate)} ({periodDayCount} dana)
                </p>
                <p>
                  Biće generisano <strong>{occurrenceDates.length} vožnji</strong> prema izabranim
                  danima i pauzama.
                </p>
                {periodDayCount > 62 ? (
                  <p className="mt-1 font-medium">
                    Proverite mesece: izabrani period je duži od dva meseca.
                  </p>
                ) : null}
              </div>
            ) : null}

            {frequency === 'WEEKLY' ? (
              <div className="sm:col-span-2">
                <Field
                  id="daysOfWeek"
                  label="Dani u nedelji"
                  error={errors.daysOfWeek?.message as string | undefined}
                >
                  <div className="flex flex-wrap gap-2">
                    {WEEKDAYS.map((day) => (
                      <button
                        key={day}
                        type="button"
                        onClick={() => toggleWeekday(day)}
                        disabled={isPending}
                        className={cn(
                          'rounded-lg border px-3 py-1.5 text-sm transition-colors',
                          daysOfWeek.includes(day)
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {WEEKDAY_SHORT_LABELS[day]}
                      </button>
                    ))}
                  </div>
                </Field>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardHeader>
            <CardTitle>Pauze (opciono)</CardTitle>
            <CardDescription>
              Dani u ovom periodu koji se preskaču pri generisanju — npr. kolektivni godišnji odmor.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {pauseFields.fields.length === 0 ? (
              <p className="text-muted-foreground text-sm">Nema dodatih pauza.</p>
            ) : (
              pauseFields.fields.map((field, index) => (
                <div
                  key={field.id}
                  className="grid gap-4 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_1fr_auto]"
                >
                  <Field
                    id={`pauses.${index}.startDate`}
                    label="Od"
                    error={errors.pauses?.[index]?.startDate?.message}
                  >
                    <Controller
                      control={form.control}
                      name={`pauses.${index}.startDate`}
                      render={({ field: dateField }) => (
                        <DateField
                          id={`pauses.${index}.startDate`}
                          value={dateField.value ?? ''}
                          onChange={dateField.onChange}
                          disabled={isPending}
                          min={startDate}
                          max={endDate}
                        />
                      )}
                    />
                  </Field>
                  <Field
                    id={`pauses.${index}.endDate`}
                    label="Do"
                    error={errors.pauses?.[index]?.endDate?.message}
                  >
                    <Controller
                      control={form.control}
                      name={`pauses.${index}.endDate`}
                      render={({ field: dateField }) => (
                        <DateField
                          id={`pauses.${index}.endDate`}
                          value={dateField.value ?? ''}
                          onChange={dateField.onChange}
                          disabled={isPending}
                          min={pauses[index]?.startDate || startDate}
                          max={endDate}
                        />
                      )}
                    />
                  </Field>
                  <Field id={`pauses.${index}.reason`} label="Razlog (opciono)">
                    <Input
                      id={`pauses.${index}.reason`}
                      placeholder="npr. Kolektivni godišnji"
                      disabled={isPending}
                      {...form.register(`pauses.${index}.reason`)}
                    />
                  </Field>
                  <div className="flex items-end">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={isPending}
                      aria-label="Ukloni pauzu"
                      onClick={() => pauseFields.remove(index)}
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </Button>
                  </div>
                </div>
              ))
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isPending}
              onClick={() => pauseFields.append({ startDate: '', endDate: '', reason: '' })}
            >
              <Plus className="size-4" aria-hidden />
              Dodaj pauzu
            </Button>
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardHeader>
            <CardTitle>Osnovni podaci vožnje</CardTitle>
            <CardDescription>Primenjuju se na svaku generisanu vožnju u seriji.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field
              id="referenceNumber"
              label="RN broj (opciono)"
              error={errors.referenceNumber?.message as string | undefined}
            >
              <Input
                id="referenceNumber"
                placeholder="Obično se dodeljuje po instanci, ne za celu seriju"
                disabled={isPending}
                {...form.register('referenceNumber')}
              />
            </Field>
            <Field
              id="country"
              label="Država"
              error={errors.country?.message as string | undefined}
            >
              <Input
                id="country"
                placeholder="npr. Srbija"
                disabled={isPending}
                {...form.register('country')}
              />
            </Field>
            <Field
              id="passengerCount"
              label="Broj putnika (opciono)"
              error={errors.passengerCount?.message as string | undefined}
            >
              <Input
                id="passengerCount"
                type="number"
                inputMode="numeric"
                min={1}
                disabled={isPending}
                {...form.register('passengerCount', { valueAsNumber: true })}
              />
            </Field>
            <Field
              id="origin"
              label="Polazište"
              error={errors.origin?.message as string | undefined}
            >
              <Input
                id="origin"
                placeholder="Mesto polaska"
                disabled={isPending}
                {...form.register('origin')}
              />
            </Field>
            <Field
              id="destination"
              label="Odredište"
              error={errors.destination?.message as string | undefined}
            >
              <Input
                id="destination"
                placeholder="Mesto ili ustanova dolaska"
                disabled={isPending}
                {...form.register('destination')}
              />
            </Field>
            <div className="sm:col-span-2">
              <Field
                id="notes"
                label="Napomena"
                error={errors.notes?.message as string | undefined}
              >
                <Textarea id="notes" rows={3} disabled={isPending} {...form.register('notes')} />
              </Field>
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardHeader>
            <CardTitle>Postavka i program</CardTitle>
            <CardDescription>
              Isto za svaki dan serije. Vozač ovo vidi u portalu i potvrđuje vožnju.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <TripAssignmentFields form={form} disabled={isPending} />
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardHeader>
            <CardTitle>Vozila i vozači</CardTitle>
            <CardDescription>
              Broj vozila važi za svaku generisanu vožnju (npr. 3 autobusa na istoj relaciji).
              Tablice su opcione — mogu se dodeliti kasnije.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Field
              id="vehicleCount"
              label="Broj vozila"
              error={errors.vehicleCount?.message as string | undefined}
            >
              <Input
                id="vehicleCount"
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_TRIP_VEHICLES}
                disabled={isPending}
                {...form.register('vehicleCount', { valueAsNumber: true })}
              />
            </Field>
            <Field
              id="vehicleIds"
              label="Tablice (opciono)"
              error={errors.vehicleIds?.message as string | undefined}
            >
              <MultiSelectField
                options={vehicleOptions}
                selected={vehicleIds}
                onChange={(next) => {
                  form.setValue('vehicleIds', next);
                  const currentCount = form.getValues('vehicleCount');
                  const numericCount =
                    typeof currentCount === 'number' && !Number.isNaN(currentCount)
                      ? currentCount
                      : 1;
                  if (numericCount < next.length) {
                    form.setValue('vehicleCount', next.length, { shouldDirty: true });
                  }
                }}
                disabled={isPending || vehiclesQuery.isPending}
                emptyLabel="Nema unetih vozila."
                maxSelected={MAX_TRIP_VEHICLES}
              />
            </Field>
            <Field
              id="driverIds"
              label="Vozači"
              error={errors.driverIds?.message as string | undefined}
            >
              <MultiSelectField
                options={driverOptions}
                selected={driverIds}
                onChange={(next) => form.setValue('driverIds', next)}
                disabled={isPending || driversQuery.isPending}
                emptyLabel="Nema unetih vozača."
                maxSelected={MAX_TRIP_DRIVERS}
              />
            </Field>
          </CardContent>
        </Card>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" asChild>
            <Link href="/trips">Otkaži</Link>
          </Button>
          <Button type="submit" disabled={isPending}>
            {isPending ? 'Generisanje…' : 'Generiši seriju'}
          </Button>
        </div>
      </form>
    </>
  );
}
