'use client';

import { hasMechanicJobTitle, type DriverDto } from '@rental-admin/shared';
import { ArrowLeft, Pencil, Wrench } from 'lucide-react';
import Link from 'next/link';

import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { DriverAccessLinkCard } from '@/features/drivers/components/driver-access-link-card';
import { DriverStatusBadge } from '@/features/drivers/components/driver-status-badge';
import { useDriver } from '@/features/drivers/hooks/use-driver';
import { driverFullName } from '@/features/drivers/lib/driver';
import { MechanicForm } from '@/features/mechanics/components/mechanic-form';
import { WorkshopFeatureGate } from '@/features/mechanics/components/workshop-feature-gate';

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="text-sm font-medium wrap-break-word">{value}</dd>
    </div>
  );
}

/** Loads one mechanic; anyone without the mechanic's title is not shown here. */
function WithMechanic({
  mechanicId,
  children,
}: {
  mechanicId: string;
  children: (mechanic: DriverDto) => React.ReactNode;
}) {
  const query = useDriver(mechanicId);

  if (query.isPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (query.isError) {
    return (
      <ErrorState
        error={query.error}
        title="Majstor nije učitan"
        retryLabel="Pokušaj ponovo"
        retryingLabel="Učitavanje…"
        onRetry={() => void query.refetch()}
        isRetrying={query.isFetching}
      />
    );
  }

  if (!hasMechanicJobTitle(query.data.jobTitle)) {
    return (
      <EmptyState
        icon={Wrench}
        title="Ovo nije majstor"
        description="Ovaj zaposleni nema radno mesto automehaničara."
        action={
          <Button variant="outline" asChild>
            <Link href={`/drivers/${query.data.id}`}>Otvori profil zaposlenog</Link>
          </Button>
        }
      />
    );
  }

  return <>{children(query.data)}</>;
}

/** One mechanic: contact details and the personal link to the workshop portal. */
export function MechanicProfile({ mechanicId }: { mechanicId: string }) {
  return (
    <WorkshopFeatureGate>
      <WithMechanic mechanicId={mechanicId}>
        {(mechanic) => (
          <>
            <PageHeader
              title={driverFullName(mechanic)}
              description="Majstor u radionici"
              actions={
                <>
                  <Button variant="outline" asChild>
                    <Link href="/mechanics">
                      <ArrowLeft className="size-4" aria-hidden />
                      Svi majstori
                    </Link>
                  </Button>
                  <Button asChild>
                    <Link href={`/mechanics/${mechanic.id}/edit`}>
                      <Pencil className="size-4" aria-hidden />
                      Izmeni
                    </Link>
                  </Button>
                </>
              }
            />
            <div className="space-y-6">
              <DriverAccessLinkCard driver={mechanic} audience="mechanic" />
              <Card className="shadow-none">
                <CardHeader>
                  <CardTitle>Podaci o majstoru</CardTitle>
                </CardHeader>
                <CardContent>
                  <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    <Detail label="Telefon" value={mechanic.phone} />
                    <Detail label="Email" value={mechanic.email ?? '—'} />
                    <Detail label="Mesto" value={mechanic.residencePlace} />
                    <Detail label="Adresa" value={mechanic.residenceAddress ?? '—'} />
                    <Detail label="Status" value={<DriverStatusBadge status={mechanic.status} />} />
                  </dl>
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </WithMechanic>
    </WorkshopFeatureGate>
  );
}

export function EditMechanicScreen({ mechanicId }: { mechanicId: string }) {
  return (
    <WithMechanic mechanicId={mechanicId}>
      {(mechanic) => <MechanicForm mechanic={mechanic} />}
    </WithMechanic>
  );
}
