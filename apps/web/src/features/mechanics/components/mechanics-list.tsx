'use client';

import { Plus, Wrench } from 'lucide-react';
import Link from 'next/link';

import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageHeader } from '@/components/common/page-header';
import { TableSkeleton } from '@/components/common/table-skeleton';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { DriverStatusBadge } from '@/features/drivers/components/driver-status-badge';
import { driverFullName } from '@/features/drivers/lib/driver';
import { WorkshopFeatureGate } from '@/features/mechanics/components/workshop-feature-gate';
import { useMechanics } from '@/features/mechanics/hooks/use-mechanics';

function MechanicsTable() {
  const query = useMechanics();

  if (query.isError) {
    return (
      <ErrorState
        error={query.error}
        title="Majstori nisu učitani"
        retryLabel="Pokušaj ponovo"
        retryingLabel="Učitavanje…"
        onRetry={() => void query.refetch()}
        isRetrying={query.isFetching}
      />
    );
  }

  if (!query.data) {
    return <TableSkeleton rows={3} columns={4} />;
  }

  if (query.data.drivers.length === 0) {
    return (
      <EmptyState
        icon={Wrench}
        title="Nema majstora"
        description="Dodajte majstora, pa mu pošaljite link za portal radionice."
        action={
          <Button asChild>
            <Link href="/mechanics/new">
              <Plus className="size-4" aria-hidden />
              Novi majstor
            </Link>
          </Button>
        }
      />
    );
  }

  return (
    <Card className="py-0 shadow-none">
      <CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Ime i prezime</TableHead>
              <TableHead>Telefon</TableHead>
              <TableHead>Mesto</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.data.drivers.map((mechanic) => (
              <TableRow key={mechanic.id}>
                <TableCell>
                  <Link
                    href={`/mechanics/${mechanic.id}`}
                    className="hover:text-primary font-medium"
                  >
                    {driverFullName(mechanic)}
                  </Link>
                </TableCell>
                <TableCell className="text-muted-foreground tabular-nums">
                  {mechanic.phone}
                </TableCell>
                <TableCell className="text-muted-foreground">{mechanic.residencePlace}</TableCell>
                <TableCell>
                  <DriverStatusBadge status={mechanic.status} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

/** Majstori: the workshop's people. Each gets a personal link to the workshop portal. */
export function MechanicsList() {
  return (
    <>
      <PageHeader
        title="Majstori"
        description="Automehaničari koji rade u portalu radionice."
        actions={
          <Button asChild>
            <Link href="/mechanics/new">
              <Plus className="size-4" aria-hidden />
              Novi majstor
            </Link>
          </Button>
        }
      />
      <WorkshopFeatureGate>
        <MechanicsTable />
      </WorkshopFeatureGate>
    </>
  );
}
