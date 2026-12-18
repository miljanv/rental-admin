'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  CONTRACT_STATUS_LABELS,
  contractRouteLabel,
  MAX_TRIP_DRIVERS,
  MAX_TRIP_VEHICLES,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHODS,
  TRIP_STATUS_LABELS,
  TRIP_STATUSES,
  type TripDto,
  type TripWriteRequest,
} from '@rental-admin/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { DateField } from '@/components/common/date-field';
import { MultiSelectField } from '@/components/common/multi-select-field';
import { PageHeader } from '@/components/common/page-header';
import { TimeField } from '@/components/common/time-field';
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
import { useAllContracts } from '@/features/contracts/hooks/use-all-contracts';
import { useAllDrivers } from '@/features/drivers/hooks/use-all-drivers';
import { useAllPartners } from '@/features/partners/hooks/use-all-partners';
import { ExistingPartnerHint } from '@/features/partners/components/existing-partner-hint';
import { PartnerNameInput } from '@/features/partners/components/partner-name-input';
import {
  findPartnerByName,
  partnerPickerLabel,
  sortPartnersForPicker,
} from '@/features/partners/lib/partner';
import { TripPermitsField } from '@/features/transport-permits/components/trip-permits-field';
import { useCreateTrip } from '@/features/trips/hooks/use-create-trip';
import { useUpdateTrip } from '@/features/trips/hooks/use-update-trip';
import { toTripFormValues } from '@/features/trips/lib/trip';
import { revealTripFormErrors } from '@/features/trips/lib/trip-form-errors';
import {
  EMPTY_TRIP_FORM,
  tripFormSchema,
  type TripFormValues,
} from '@/features/trips/schemas/trip-form-schema';
import { useAllVehicles } from '@/features/vehicles/hooks/use-all-vehicles';
import { selectableVehicles, vehicleSelectLabel } from '@/features/vehicles/lib/vehicle';
import { sortAlphabetically } from '@/lib/sort-options';

interface TripFormProps {
  trip?: TripDto;
}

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

export function TripForm({ trip }: TripFormProps) {
  const isEdit = Boolean(trip);
  const isBilled = Boolean(trip?.invoicedAt || trip?.cashRecordedAt);
  const createMutation = useCreateTrip();
  const updateMutation = useUpdateTrip(trip?.id ?? '');
  const isPending = createMutation.isPending || updateMutation.isPending;
  const [useFreeTextClient, setUseFreeTextClient] = useState(() =>
    Boolean(trip && !trip.partnerId),
  );

  const form = useForm<TripFormValues, unknown, TripWriteRequest>({
    resolver: zodResolver(tripFormSchema),
    defaultValues: trip ? toTripFormValues(trip) : EMPTY_TRIP_FORM,
  });

  // Invoicing from the edit screen changes price and payment method on the server; take them over,
  // or saving the form afterwards would write the old values back.
  const billedPrice = trip?.price;
  const billedPaymentMethod = trip?.paymentMethod;
  useEffect(() => {
    if (!isEdit) {
      return;
    }
    form.resetField('price', { defaultValue: billedPrice ?? null });
    form.resetField('paymentMethod', { defaultValue: billedPaymentMethod ?? null });
  }, [form, isEdit, billedPrice, billedPaymentMethod]);

  const errors = form.formState.errors;
  const vehicleIds = useWatch({ control: form.control, name: 'vehicleIds' }) ?? [];
  const driverIds = useWatch({ control: form.control, name: 'driverIds' }) ?? [];
  const clientName = useWatch({ control: form.control, name: 'clientName' });
  const departureDate = useWatch({ control: form.control, name: 'departureDate' });
  const country = useWatch({ control: form.control, name: 'country' });
  const permitIds = useWatch({ control: form.control, name: 'permitIds' }) ?? [];

  const vehiclesQuery = useAllVehicles();
  const driversQuery = useAllDrivers({ kind: 'employees' });
  const partnersQuery = useAllPartners();
  const contractsQuery = useAllContracts();

  const vehicleOptions = sortAlphabetically(
    selectableVehicles(
      vehiclesQuery.data?.vehicles ?? [],
      trip?.vehicles.map((vehicle) => vehicle.id),
    ),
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
  const contracts = contractsQuery.data?.contracts ?? [];
  const matchedPartner = useFreeTextClient ? findPartnerByName(partners, clientName) : undefined;

  const linkPartner = (partnerId: string): void => {
    setUseFreeTextClient(false);
    form.setValue('clientName', '');
    form.setValue('partnerId', partnerId, { shouldDirty: true });
  };

  const onSubmit = form.handleSubmit(
    async (values) => {
      // A typed name that matches a registered partner is saved as that partner,
      // otherwise reports would show the same client twice.
      const match = useFreeTextClient ? findPartnerByName(partners, values.clientName) : undefined;
      const payload = match ? { ...values, partnerId: match.id, clientName: null } : values;

      if (isEdit) {
        await updateMutation.mutateAsync(payload);
        return;
      }

      await createMutation.mutateAsync(payload);
    },
    (errors) => revealTripFormErrors(errors),
  );

  const cancelHref = trip ? `/trips/${trip.id}` : '/trips';

  return (
    <>
      <PageHeader
        title={isEdit ? 'Izmena vožnje' : 'Nova vožnja'}
        description={
          isEdit
            ? 'Ažurirajte podatke vožnje, vozila i vozače.'
            : 'Unesite podatke pojedinačne vožnje. Za ponavljajuću vožnju koristite kreiranje serije.'
        }
      />

      <form onSubmit={onSubmit} noValidate className="space-y-6">
        <Card className="shadow-none">
          <CardHeader>
            <CardTitle>Naručilac</CardTitle>
            <CardDescription>
              Registrovan partner ili slobodan unos imena — birajte prvo, ostala polja se
              popunjavaju na osnovu izabranog ugovora.
            </CardDescription>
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
                error={errors.clientName?.message}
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
                      ariaInvalid={Boolean(errors.clientName)}
                    />
                  )}
                />
              </Field>
            ) : (
              <Controller
                control={form.control}
                name="partnerId"
                render={({ field }) => (
                  <Field id="partnerId" label="Partner" error={errors.partnerId?.message}>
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
              name="paymentMethod"
              render={({ field }) => (
                <Field
                  id="paymentMethod"
                  label="Način plaćanja (račun ili keš)"
                  error={errors.paymentMethod?.message as string | undefined}
                >
                  <Select
                    value={field.value || NONE}
                    onValueChange={(value) => field.onChange(value === NONE ? '' : value)}
                    disabled={isPending || isBilled}
                  >
                    <SelectTrigger id="paymentMethod" className="w-full">
                      <SelectValue placeholder="Nije određeno" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Nije određeno</SelectItem>
                      {PAYMENT_METHODS.map((method) => (
                        <SelectItem key={method} value={method}>
                          {PAYMENT_METHOD_LABELS[method]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {isBilled ? (
                    <p className="text-muted-foreground text-xs">
                      Vožnja je već fakturisana ili evidentirana u kešu — način plaćanja se menja
                      kroz fakturisanje na detaljima vožnje.
                    </p>
                  ) : null}
                </Field>
              )}
            />

            <Controller
              control={form.control}
              name="contractId"
              render={({ field }) => (
                <Field
                  id="contractId"
                  label="Povezan ugovor (opciono)"
                  error={errors.contractId?.message}
                >
                  <Select
                    value={field.value || NONE}
                    onValueChange={(value) => {
                      field.onChange(value === NONE ? '' : value);

                      const contract = contracts.find((candidate) => candidate.id === value);

                      if (!contract) {
                        return;
                      }

                      // Linking a contract seeds the trip's other fields from it — a
                      // starting point, not a live-bound value, since one contract can
                      // cover several trip legs (e.g. a multi-leg tour) and its totals
                      // shouldn't get copied onto every single leg blindly. Only fills
                      // fields the user hasn't already touched.
                      const currentPrice = form.getValues('price');
                      if (
                        currentPrice === '' ||
                        currentPrice == null ||
                        Number.isNaN(currentPrice)
                      ) {
                        form.setValue('price', contract.price, { shouldDirty: true });
                      }

                      const currentPassengerCount = form.getValues('passengerCount');
                      if (
                        currentPassengerCount === '' ||
                        currentPassengerCount == null ||
                        Number.isNaN(currentPassengerCount)
                      ) {
                        form.setValue('passengerCount', contract.passengerCount, {
                          shouldDirty: true,
                        });
                      }

                      const currentPartnerId = form.getValues('partnerId');
                      const currentClientName = form.getValues('clientName');
                      if (contract.partnerId && !currentPartnerId && !currentClientName) {
                        setUseFreeTextClient(false);
                        form.setValue('partnerId', contract.partnerId, { shouldDirty: true });
                      }

                      const currentVehicleIds = form.getValues('vehicleIds') ?? [];
                      if (contract.vehicleId && currentVehicleIds.length === 0) {
                        form.setValue('vehicleIds', [contract.vehicleId], { shouldDirty: true });
                      }

                      const currentDriverIds = form.getValues('driverIds') ?? [];
                      if (contract.driverId && currentDriverIds.length === 0) {
                        form.setValue('driverIds', [contract.driverId], { shouldDirty: true });
                      }

                      if (!form.getValues('origin')) {
                        form.setValue('origin', contract.origin, { shouldDirty: true });
                      }

                      if (!form.getValues('destination')) {
                        form.setValue('destination', contract.destination, { shouldDirty: true });
                      }

                      if (!form.getValues('departureDate')) {
                        form.setValue('departureDate', contract.serviceStartDate, {
                          shouldDirty: true,
                        });
                      }

                      if (!form.getValues('returnDate')) {
                        form.setValue('returnDate', contract.serviceEndDate, { shouldDirty: true });
                      }
                    }}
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
            <CardTitle>Osnovni podaci</CardTitle>
            <CardDescription>
              Period, relacija i broj putnika. RN broj se dodeljuje naknadno.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field
              id="referenceNumber"
              label="RN broj (opciono)"
              error={errors.referenceNumber?.message}
            >
              <Input
                id="referenceNumber"
                placeholder="Dodeljuje se pri fakturisanju"
                disabled={isPending}
                aria-invalid={Boolean(errors.referenceNumber)}
                {...form.register('referenceNumber')}
              />
            </Field>
            <Field id="country" label="Država" error={errors.country?.message}>
              <Input
                id="country"
                placeholder="npr. Srbija"
                disabled={isPending}
                aria-invalid={Boolean(errors.country)}
                {...form.register('country')}
              />
            </Field>
            <Field id="departureDate" label="Datum polaska" error={errors.departureDate?.message}>
              <Controller
                control={form.control}
                name="departureDate"
                render={({ field }) => (
                  <DateField
                    id="departureDate"
                    value={field.value}
                    onChange={(value) => {
                      const previousDeparture = field.value;
                      const currentReturn = form.getValues('returnDate');
                      field.onChange(value);
                      // Same-day return is the default; keep a later zaključni dan
                      // if the user already moved it off the previous departure, but
                      // never leave it before the new departure.
                      if (
                        !currentReturn ||
                        currentReturn === previousDeparture ||
                        (value && currentReturn < value)
                      ) {
                        form.setValue('returnDate', value, {
                          shouldDirty: true,
                          shouldValidate: form.formState.isSubmitted,
                        });
                      }
                    }}
                    disabled={isPending}
                    aria-invalid={Boolean(errors.departureDate)}
                  />
                )}
              />
            </Field>
            <div className="space-y-1.5">
              <Field
                id="returnDate"
                label="Zaključni dan / povratak"
                error={errors.returnDate?.message}
              >
                <Controller
                  control={form.control}
                  name="returnDate"
                  render={({ field }) => (
                    <DateField
                      id="returnDate"
                      value={field.value ?? ''}
                      onChange={(value) => {
                        field.onChange(value);
                        // Show "povratak pre polaska" right away, not only on save.
                        void form.trigger('returnDate');
                      }}
                      min={departureDate}
                      disabled={isPending}
                      aria-invalid={Boolean(errors.returnDate)}
                    />
                  )}
                />
              </Field>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-auto px-0 text-xs"
                disabled={isPending}
                onClick={() => {
                  const departure = form.getValues('departureDate');
                  if (departure) {
                    form.setValue('returnDate', departure, { shouldDirty: true });
                  }
                }}
              >
                Isti dan kao polazak
              </Button>
            </div>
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
                aria-invalid={Boolean(errors.passengerCount)}
                {...form.register('passengerCount', { valueAsNumber: true })}
              />
            </Field>
            <Field id="origin" label="Polazište" error={errors.origin?.message}>
              <Input
                id="origin"
                placeholder="npr. Novi Sad"
                disabled={isPending}
                aria-invalid={Boolean(errors.origin)}
                {...form.register('origin')}
              />
            </Field>
            <Field id="destination" label="Odredište" error={errors.destination?.message}>
              <Input
                id="destination"
                placeholder="npr. Zlatibor"
                disabled={isPending}
                aria-invalid={Boolean(errors.destination)}
                {...form.register('destination')}
              />
            </Field>
            <Controller
              control={form.control}
              name="departureTime"
              render={({ field }) => (
                <Field
                  id="departureTime"
                  label="Vreme postavke (00–24h)"
                  error={errors.departureTime?.message as string | undefined}
                >
                  <TimeField
                    id="departureTime"
                    value={field.value ?? ''}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    disabled={isPending}
                    aria-invalid={Boolean(errors.departureTime)}
                  />
                </Field>
              )}
            />
            <fieldset className="col-span-full space-y-3 rounded-lg border p-3">
              <legend className="px-1 text-sm font-medium">Mesto postavke</legend>
              <p className="text-muted-foreground text-xs">
                Ulica, broj i grad su obavezni zajedno, da bi vozaču mapa pokazala tačno mesto.
              </p>
              <div className="grid gap-3 sm:grid-cols-[1fr_110px_1fr]">
                <Field
                  id="pickupStreet"
                  label="Ulica"
                  error={errors.pickupStreet?.message as string | undefined}
                >
                  <Input
                    id="pickupStreet"
                    placeholder="Naziv ulice"
                    autoComplete="off"
                    disabled={isPending}
                    aria-invalid={Boolean(errors.pickupStreet)}
                    {...form.register('pickupStreet')}
                  />
                </Field>
                <Field
                  id="pickupStreetNumber"
                  label="Broj"
                  error={errors.pickupStreetNumber?.message as string | undefined}
                >
                  <Input
                    id="pickupStreetNumber"
                    placeholder="npr. 10a"
                    autoComplete="off"
                    disabled={isPending}
                    aria-invalid={Boolean(errors.pickupStreetNumber)}
                    {...form.register('pickupStreetNumber')}
                  />
                </Field>
                <Field
                  id="pickupCity"
                  label="Grad"
                  error={errors.pickupCity?.message as string | undefined}
                >
                  <Input
                    id="pickupCity"
                    placeholder="npr. Novi Sad"
                    autoComplete="off"
                    disabled={isPending}
                    aria-invalid={Boolean(errors.pickupCity)}
                    {...form.register('pickupCity')}
                  />
                </Field>
              </div>
              <Field
                id="pickupLocation"
                label="Opis mesta (opciono)"
                error={errors.pickupLocation?.message as string | undefined}
              >
                <Input
                  id="pickupLocation"
                  placeholder="npr. ispred glavnog ulaza škole"
                  disabled={isPending}
                  aria-invalid={Boolean(errors.pickupLocation)}
                  {...form.register('pickupLocation')}
                />
              </Field>
            </fieldset>
            <Field
              id="organizerName"
              label="Organizator putovanja (opciono)"
              error={errors.organizerName?.message as string | undefined}
            >
              <Input
                id="organizerName"
                placeholder="Ime i prezime"
                autoComplete="off"
                disabled={isPending}
                aria-invalid={Boolean(errors.organizerName)}
                {...form.register('organizerName')}
              />
            </Field>
            <Field
              id="organizerPhone"
              label="Telefon organizatora (opciono)"
              error={errors.organizerPhone?.message as string | undefined}
            >
              <Input
                id="organizerPhone"
                type="tel"
                inputMode="tel"
                placeholder="+381 6x xxx xxxx"
                autoComplete="off"
                disabled={isPending}
                aria-invalid={Boolean(errors.organizerPhone)}
                {...form.register('organizerPhone')}
              />
            </Field>
            <div className="sm:col-span-2">
              <Field
                id="itinerary"
                label="Program putovanja (vozač ga vidi i potvrđuje)"
                error={errors.itinerary?.message as string | undefined}
              >
                <Textarea
                  id="itinerary"
                  rows={4}
                  placeholder="Dan 1: … Dan 2: …"
                  disabled={isPending}
                  {...form.register('itinerary')}
                />
              </Field>
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardHeader>
            <CardTitle>Vozila i vozači</CardTitle>
            <CardDescription>
              Unesite koliko vozila radi na ovoj vožnji (npr. 3 autobusa na istoj relaciji), pa po
              želji izaberite tablice. Do {MAX_TRIP_DRIVERS} vozača.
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
                aria-invalid={Boolean(errors.vehicleCount)}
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
            <TripPermitsField
              country={country}
              departureDate={departureDate}
              tripId={trip?.id}
              current={trip?.permits}
              selected={permitIds}
              onChange={(next) => form.setValue('permitIds', next, { shouldDirty: true })}
              disabled={isPending}
              error={errors.permitIds?.message as string | undefined}
            />
          </CardContent>
        </Card>

        {isEdit ? (
          <Card className="shadow-none">
            <CardHeader>
              <CardTitle>Realizacija vožnje</CardTitle>
              <CardDescription>
                Status, završna kilometraža i interna napomena. Cena i ostali podaci za naplatu
                unose se kroz fakturisanje na detaljima vožnje.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <Field
                id="distanceKm"
                label="Pređeni km (opciono)"
                error={errors.distanceKm?.message as string | undefined}
              >
                <Input
                  id="distanceKm"
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  disabled={isPending}
                  {...form.register('distanceKm', { valueAsNumber: true })}
                />
              </Field>
              <Controller
                control={form.control}
                name="status"
                render={({ field }) => (
                  <Field id="status" label="Status vožnje" error={errors.status?.message}>
                    <Select value={field.value} onValueChange={field.onChange} disabled={isPending}>
                      <SelectTrigger id="status" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {TRIP_STATUSES.map((status) => (
                          <SelectItem key={status} value={status}>
                            {TRIP_STATUS_LABELS[status]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                )}
              />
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
        ) : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" asChild>
            <Link href={cancelHref}>Otkaži</Link>
          </Button>
          <Button type="submit" disabled={isPending}>
            {isPending ? 'Čuvanje…' : isEdit ? 'Sačuvaj izmene' : 'Kreiraj vožnju'}
          </Button>
        </div>
      </form>
    </>
  );
}
