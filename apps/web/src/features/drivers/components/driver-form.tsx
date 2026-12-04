'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  DRIVER_STATUS_LABELS,
  DRIVER_STATUSES,
  DRIVING_LICENSE_CATEGORIES,
  DRIVING_LICENSE_CATEGORY_LABELS,
  EDUCATION_LEVELS,
  EMPLOYMENT_TYPE_LABELS,
  EMPLOYMENT_TYPES,
  ID_CARD_NUMBER_LENGTH,
  JOB_TITLES,
  JMBG_LENGTH,
  MECHANIC_JOB_TITLE,
  canonicalJobTitle,
  isMechanicOnlyJobTitle,
  type DriverDto,
  type DriverWriteRequest,
  type DrivingLicenseCategory,
  type JobTitle,
} from '@rental-admin/shared';
import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { CharacterCounter } from '@/components/common/character-counter';
import { DateField } from '@/components/common/date-field';
import { PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useCreateDriver } from '@/features/drivers/hooks/use-create-driver';
import { useUpdateDriver } from '@/features/drivers/hooks/use-update-driver';
import { toDriverFormValues } from '@/features/drivers/lib/driver';
import {
  driverFormSchema,
  EMPTY_DRIVER_FORM,
  type DriverFormValues,
} from '@/features/drivers/schemas/driver-form-schema';
import { cn } from '@/lib/utils';

interface DriverFormProps {
  driver?: DriverDto;
}

const isDrivingLicenseCategory = (value: string): value is DrivingLicenseCategory =>
  (DRIVING_LICENSE_CATEGORIES as readonly string[]).includes(value);

/** `drivingLicenseCategory` and `jobTitle` are stored as one comma-separated string. */
const splitCommaTokens = (value: string): string[] =>
  value
    .split(',')
    .map((token) => token.trim())
    .filter(Boolean);

interface FieldProps {
  id: string;
  label: string;
  error?: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
}

function Field({ id, label, error, hint, children }: FieldProps) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <Label htmlFor={id}>{label}</Label>
        {hint}
      </div>
      {children}
      {error ? <p className="text-destructive text-xs">{error}</p> : null}
    </div>
  );
}

export function DriverForm({ driver }: DriverFormProps) {
  const isEdit = Boolean(driver);
  const createMutation = useCreateDriver();
  const updateMutation = useUpdateDriver(driver?.id ?? '');
  const isPending = createMutation.isPending || updateMutation.isPending;

  const form = useForm<DriverFormValues, unknown, DriverWriteRequest>({
    resolver: zodResolver(driverFormSchema),
    defaultValues: driver ? toDriverFormValues(driver) : EMPTY_DRIVER_FORM,
  });

  const onSubmit = form.handleSubmit(async (values) => {
    if (isEdit) {
      await updateMutation.mutateAsync(values);
      return;
    }

    await createMutation.mutateAsync(values);
  });

  const errors = form.formState.errors;
  const cancelHref = driver ? `/drivers/${driver.id}` : '/drivers';
  const jmbg = useWatch({ control: form.control, name: 'jmbg' });
  const idCardNumber = useWatch({ control: form.control, name: 'idCardNumber' });
  const educationLevel = useWatch({ control: form.control, name: 'educationLevel' });
  const jobTitle = useWatch({ control: form.control, name: 'jobTitle' });
  // A mechanic who does not drive needs only name, address and phone.
  const mechanicOnly = isMechanicOnlyJobTitle(jobTitle);
  // educationLevel stays free text on the record, so a value from before this
  // list existed (or typed by hand) must still show up as selected instead of
  // silently looking empty.
  const educationLevelOptions =
    educationLevel && !(EDUCATION_LEVELS as readonly string[]).includes(educationLevel)
      ? [educationLevel, ...EDUCATION_LEVELS]
      : EDUCATION_LEVELS;

  return (
    <>
      <PageHeader
        title={isEdit ? 'Izmena zaposlenog' : 'Novi zaposleni'}
        description={
          isEdit
            ? 'Ažurirajte osnovne podatke i status zaposlenog.'
            : 'Unesite osnovne podatke zaposlenog u evidenciju.'
        }
      />

      <form onSubmit={onSubmit} noValidate className="space-y-6">
        <Card className="shadow-none">
          <CardHeader>
            <CardTitle>Radno mesto</CardTitle>
            <CardDescription>
              Izaberite prvo: od radnog mesta zavisi koji podaci su potrebni. Automehaničari se
              dodaju u tabu Majstori.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Controller
              control={form.control}
              name="jobTitle"
              render={({ field }) => {
                const tokens = splitCommaTokens(field.value);
                const selected = new Set<JobTitle>();
                const unrecognized: string[] = [];

                for (const token of tokens) {
                  const canonical = canonicalJobTitle(token);
                  if (canonical) {
                    selected.add(canonical);
                  } else {
                    unrecognized.push(token);
                  }
                }

                const writeTitles = (next: Set<JobTitle>) => {
                  const ordered = JOB_TITLES.filter((title) => next.has(title));
                  field.onChange(ordered.join(', '));
                };

                const toggle = (title: JobTitle) => {
                  const next = new Set(selected);
                  if (next.has(title)) {
                    next.delete(title);
                  } else {
                    next.add(title);
                  }
                  writeTitles(next);
                };

                const summary = [
                  ...JOB_TITLES.filter((title) => selected.has(title)),
                  ...unrecognized,
                ];

                return (
                  <div className="sm:col-span-2">
                    <Field id="jobTitle" label="Radno mesto" error={errors.jobTitle?.message}>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            id="jobTitle"
                            type="button"
                            variant="outline"
                            disabled={isPending}
                            aria-invalid={Boolean(errors.jobTitle)}
                            className={cn(
                              'h-auto min-h-8 w-full justify-between gap-2 px-2.5 py-1.5 font-normal whitespace-normal',
                              summary.length === 0 && 'text-muted-foreground',
                            )}
                          >
                            <span className="text-left">
                              {summary.length === 0 ? 'Izaberite radno mesto' : summary.join(', ')}
                            </span>
                            <ChevronDown className="size-4 shrink-0 opacity-50" aria-hidden />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="start"
                          className="max-w-[min(100vw-2rem,36rem)]"
                        >
                          {/* Mechanics are added in the Majstori tab; an existing pick stays. */}
                          {JOB_TITLES.filter(
                            (title) => title !== MECHANIC_JOB_TITLE || selected.has(title),
                          ).map((title) => (
                            <DropdownMenuCheckboxItem
                              key={title}
                              checked={selected.has(title)}
                              onCheckedChange={() => toggle(title)}
                              onSelect={(event) => event.preventDefault()}
                              className="whitespace-normal"
                            >
                              {title}
                            </DropdownMenuCheckboxItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <p className="text-muted-foreground text-xs">Može se izabrati više opcija.</p>
                    </Field>
                  </div>
                );
              }}
            />
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardHeader>
            <CardTitle>Lični podaci</CardTitle>
            <CardDescription>
              {mechanicOnly ? 'Ime, prezime i adresa.' : 'Ime, identifikacija i prebivalište.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field id="firstName" label="Ime" error={errors.firstName?.message}>
              <Input
                id="firstName"
                autoComplete="given-name"
                disabled={isPending}
                aria-invalid={Boolean(errors.firstName)}
                {...form.register('firstName')}
              />
            </Field>
            <Field id="lastName" label="Prezime" error={errors.lastName?.message}>
              <Input
                id="lastName"
                autoComplete="family-name"
                disabled={isPending}
                aria-invalid={Boolean(errors.lastName)}
                {...form.register('lastName')}
              />
            </Field>
            {mechanicOnly ? null : (
              <>
                <Field
                  id="jmbg"
                  label="JMBG"
                  error={errors.jmbg?.message}
                  hint={<CharacterCounter current={(jmbg ?? '').length} max={JMBG_LENGTH} />}
                >
                  <Input
                    id="jmbg"
                    inputMode="numeric"
                    maxLength={JMBG_LENGTH}
                    disabled={isPending}
                    aria-invalid={Boolean(errors.jmbg)}
                    {...form.register('jmbg')}
                  />
                </Field>
                <Field id="dateOfBirth" label="Datum rođenja" error={errors.dateOfBirth?.message}>
                  <Controller
                    control={form.control}
                    name="dateOfBirth"
                    render={({ field }) => (
                      <DateField
                        id="dateOfBirth"
                        value={field.value ?? ''}
                        onChange={field.onChange}
                        disabled={isPending}
                        aria-invalid={Boolean(errors.dateOfBirth)}
                      />
                    )}
                  />
                </Field>
              </>
            )}
            <Field
              id="residencePlace"
              label="Mesto prebivališta"
              error={errors.residencePlace?.message}
            >
              <Input
                id="residencePlace"
                disabled={isPending}
                aria-invalid={Boolean(errors.residencePlace)}
                {...form.register('residencePlace')}
              />
            </Field>
            <Field
              id="residenceAddress"
              label="Adresa (ulica i broj, opciono)"
              error={errors.residenceAddress?.message as string | undefined}
            >
              <Input
                id="residenceAddress"
                placeholder="npr. Cara Dušana 12"
                disabled={isPending}
                aria-invalid={Boolean(errors.residenceAddress)}
                {...form.register('residenceAddress')}
              />
            </Field>
            {mechanicOnly ? null : (
              <>
                <Controller
                  control={form.control}
                  name="educationLevel"
                  render={({ field }) => (
                    <Field
                      id="educationLevel"
                      label="Stručna sprema"
                      error={errors.educationLevel?.message}
                    >
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                        disabled={isPending}
                      >
                        <SelectTrigger id="educationLevel" className="w-full">
                          <SelectValue placeholder="Izaberite stručnu spremu" />
                        </SelectTrigger>
                        <SelectContent>
                          {educationLevelOptions.map((level) => (
                            <SelectItem key={level} value={level}>
                              {level}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                  )}
                />
                <Field
                  id="idCardNumber"
                  label="Broj lične karte"
                  error={errors.idCardNumber?.message}
                  hint={
                    <CharacterCounter
                      current={(idCardNumber ?? '').length}
                      max={ID_CARD_NUMBER_LENGTH}
                    />
                  }
                >
                  <Input
                    id="idCardNumber"
                    inputMode="numeric"
                    maxLength={ID_CARD_NUMBER_LENGTH}
                    disabled={isPending}
                    aria-invalid={Boolean(errors.idCardNumber)}
                    {...form.register('idCardNumber')}
                  />
                </Field>
              </>
            )}
          </CardContent>
        </Card>

        {mechanicOnly ? null : (
          <Card className="shadow-none">
            <CardHeader>
              <CardTitle>Vozačka dozvola i licenca</CardTitle>
              <CardDescription>Brojevi dokumenata potrebnih za rad.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <Field
                id="drivingLicenseNumber"
                label="Broj vozačke dozvole"
                error={errors.drivingLicenseNumber?.message}
              >
                <Input
                  id="drivingLicenseNumber"
                  disabled={isPending}
                  aria-invalid={Boolean(errors.drivingLicenseNumber)}
                  {...form.register('drivingLicenseNumber')}
                />
              </Field>
              <div className="sm:col-span-2">
                <Controller
                  control={form.control}
                  name="drivingLicenseCategory"
                  render={({ field }) => {
                    const tokens = splitCommaTokens(field.value);
                    const selected = new Set(
                      tokens.map((token) => token.toUpperCase()).filter(isDrivingLicenseCategory),
                    );
                    // Anything already saved that isn't one of the known codes is kept as-is
                    // instead of being silently dropped the next time this form is submitted.
                    const unrecognized = tokens.filter(
                      (token) => !isDrivingLicenseCategory(token.toUpperCase()),
                    );
                    const allSelected = DRIVING_LICENSE_CATEGORIES.every((code) =>
                      selected.has(code),
                    );

                    const writeCategories = (next: Set<DrivingLicenseCategory>) => {
                      const ordered = DRIVING_LICENSE_CATEGORIES.filter((code) => next.has(code));
                      field.onChange([...ordered, ...unrecognized].join(', '));
                    };

                    const toggle = (category: DrivingLicenseCategory) => {
                      const next = new Set(selected);
                      if (next.has(category)) {
                        next.delete(category);
                      } else {
                        next.add(category);
                      }
                      writeCategories(next);
                    };

                    const toggleAll = () => {
                      if (allSelected) {
                        field.onChange(unrecognized.join(', '));
                        return;
                      }

                      writeCategories(new Set(DRIVING_LICENSE_CATEGORIES));
                    };

                    return (
                      <Field
                        id="drivingLicenseCategory"
                        label="Kategorija"
                        error={errors.drivingLicenseCategory?.message}
                      >
                        <div className="rounded-lg border">
                          <label className="flex cursor-pointer items-center gap-2 border-b px-3 py-2 text-sm font-medium">
                            <Checkbox
                              checked={allSelected}
                              onCheckedChange={toggleAll}
                              disabled={isPending}
                            />
                            Odaberi sve
                          </label>
                          <div className="grid grid-cols-1 gap-x-4 gap-y-2 p-3 sm:grid-cols-2 lg:grid-cols-3">
                            {DRIVING_LICENSE_CATEGORIES.map((category) => (
                              <label
                                key={category}
                                className="flex cursor-pointer items-start gap-2 text-sm"
                              >
                                <Checkbox
                                  checked={selected.has(category)}
                                  onCheckedChange={() => toggle(category)}
                                  disabled={isPending}
                                  className="mt-0.5"
                                />
                                <span>
                                  <span className="font-medium">{category}</span>{' '}
                                  <span className="text-muted-foreground text-xs">
                                    {DRIVING_LICENSE_CATEGORY_LABELS[category]}
                                  </span>
                                </span>
                              </label>
                            ))}
                          </div>
                        </div>
                      </Field>
                    );
                  }}
                />
              </div>
              <Field id="licenseNumber" label="Broj licence" error={errors.licenseNumber?.message}>
                <Input
                  id="licenseNumber"
                  disabled={isPending}
                  aria-invalid={Boolean(errors.licenseNumber)}
                  {...form.register('licenseNumber')}
                />
              </Field>
            </CardContent>
          </Card>
        )}

        <Card className="shadow-none">
          <CardHeader>
            <CardTitle>Kontakt i radni status</CardTitle>
            <CardDescription>Način kontakta i trenutni status.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field id="phone" label="Telefon" error={errors.phone?.message}>
              <Input
                id="phone"
                type="tel"
                autoComplete="tel"
                disabled={isPending}
                aria-invalid={Boolean(errors.phone)}
                {...form.register('phone')}
              />
            </Field>
            <Field id="email" label="Email (opciono)" error={errors.email?.message}>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                disabled={isPending}
                aria-invalid={Boolean(errors.email)}
                {...form.register('email')}
              />
            </Field>
            <Controller
              control={form.control}
              name="status"
              render={({ field }) => (
                <Field id="status" label="Status" error={errors.status?.message}>
                  <Select value={field.value} onValueChange={field.onChange} disabled={isPending}>
                    <SelectTrigger id="status" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DRIVER_STATUSES.map((status) => (
                        <SelectItem key={status} value={status}>
                          {DRIVER_STATUS_LABELS[status]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
            />
            <Controller
              control={form.control}
              name="employmentType"
              render={({ field }) => (
                <Field
                  id="employmentType"
                  label="Tip zaposlenja"
                  error={errors.employmentType?.message}
                >
                  <Select value={field.value} onValueChange={field.onChange} disabled={isPending}>
                    <SelectTrigger id="employmentType" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {EMPLOYMENT_TYPES.map((value) => (
                        <SelectItem key={value} value={value}>
                          {EMPLOYMENT_TYPE_LABELS[value]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
            />
          </CardContent>
        </Card>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" asChild>
            <Link href={cancelHref}>Otkaži</Link>
          </Button>
          <Button type="submit" disabled={isPending}>
            {isPending ? 'Čuvanje…' : isEdit ? 'Sačuvaj izmene' : 'Dodaj zaposlenog'}
          </Button>
        </div>
      </form>
    </>
  );
}
