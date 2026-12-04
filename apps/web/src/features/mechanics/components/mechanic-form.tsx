'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  DRIVER_STATUS_LABELS,
  DRIVER_STATUSES,
  type DriverDto,
  type DriverWriteRequest,
} from '@rental-admin/shared';
import Link from 'next/link';
import { Controller, useForm } from 'react-hook-form';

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
import {
  driverFormSchema,
  type DriverFormValues,
} from '@/features/drivers/schemas/driver-form-schema';
import { WorkshopFeatureGate } from '@/features/mechanics/components/workshop-feature-gate';
import { useSaveMechanic } from '@/features/mechanics/hooks/use-mechanics';
import { mechanicFormDefaults } from '@/features/mechanics/lib/mechanic';

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? <p className="text-destructive text-xs">{error}</p> : null}
    </div>
  );
}

/** A mechanic needs only name, address and phone; the job title is set by the tab. */
export function MechanicForm({ mechanic }: { mechanic?: DriverDto }) {
  const mutation = useSaveMechanic(mechanic?.id ?? null);
  const form = useForm<DriverFormValues, unknown, DriverWriteRequest>({
    resolver: zodResolver(driverFormSchema),
    defaultValues: mechanicFormDefaults(mechanic),
  });
  const errors = form.formState.errors;
  const isPending = mutation.isPending;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await mutation.mutateAsync(values);
    } catch {
      // Shown as a toast by the mutation.
    }
  });

  return (
    <>
      <PageHeader
        title={mechanic ? 'Izmena majstora' : 'Novi majstor'}
        description="Ime, adresa i telefon. Ostali podaci zaposlenog nisu potrebni za majstora."
      />
      <WorkshopFeatureGate>
        <form onSubmit={onSubmit} noValidate className="space-y-6">
          <Card className="shadow-none">
            <CardHeader>
              <CardTitle>Podaci o majstoru</CardTitle>
              <CardDescription>
                Portal radionice se majstoru obraća imenom upisanim ovde.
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
              <Field id="residencePlace" label="Mesto" error={errors.residencePlace?.message}>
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
            </CardContent>
          </Card>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" asChild>
              <Link href={mechanic ? `/mechanics/${mechanic.id}` : '/mechanics'}>Otkaži</Link>
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? 'Čuvanje…' : mechanic ? 'Sačuvaj izmene' : 'Dodaj majstora'}
            </Button>
          </div>
        </form>
      </WorkshopFeatureGate>
    </>
  );
}
