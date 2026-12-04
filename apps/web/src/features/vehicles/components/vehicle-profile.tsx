'use client';

import {
  TACHOGRAPH_TYPE_LABELS,
  VEHICLE_FUEL_TYPE_LABELS,
  VEHICLE_TYPE_LABELS,
  type VehicleDto,
} from '@rental-admin/shared';
import { Pencil, Power, PowerOff, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import { ErrorState } from '@/components/common/error-state';
import { PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { VehicleExpensesTab } from '@/features/company-expenses/components/vehicle-expenses-tab';
import { FuelLogsTab } from '@/features/fuel-logs/components/fuel-logs-tab';
import { TachographCalibrationsTab } from '@/features/tachograph-calibrations/components/tachograph-calibrations-tab';
import { VehicleDocumentsTab } from '@/features/vehicle-documents/components/vehicle-documents-tab';
import { VehicleInspectionsTab } from '@/features/vehicle-inspections/components/vehicle-inspections-tab';
import { useOrganizationUsage } from '@/features/auth/hooks/use-organization-usage';
import { VehicleWorkOrdersSection } from '@/features/driver-workplace/components/vehicle-work-orders-section';
import { WorkshopUpdateDot } from '@/features/driver-workplace/components/workshop-update-marker';
import { useMarkVehicleWorkshopSeen } from '@/features/driver-workplace/hooks/use-driver-workplace';
import { VehicleMaintenanceTab } from '@/features/vehicle-maintenance/components/vehicle-maintenance-tab';
import { VehicleTripsTab } from '@/features/vehicle-trips/components/vehicle-trips-tab';
import { VehicleSafetyEquipmentTab } from '@/features/vehicle-safety-equipment/components/vehicle-safety-equipment-tab';
import { DeleteVehicleDialog } from '@/features/vehicles/components/delete-vehicle-dialog';
import {
  VehicleDisabledBadge,
  VehicleStatusBadge,
} from '@/features/vehicles/components/vehicle-status-badge';
import { useSetVehicleEnabled } from '@/features/vehicles/hooks/use-set-vehicle-enabled';
import { useVehicle } from '@/features/vehicles/hooks/use-vehicle';
import { cn } from '@/lib/utils';
import { useAuth } from '@/providers/auth-provider';

const PROFILE_TABS = [
  { id: 'overview', label: 'Osnovni podaci' },
  { id: 'documents', label: 'Dokumenta' },
  { id: 'trips', label: 'Vožnje' },
  { id: 'fuel', label: 'Gorivo i potrošnja' },
  { id: 'expenses-maintenance', label: 'Troškovi - Održavanje' },
] as const;

type ProfileTabId = (typeof PROFILE_TABS)[number]['id'];

interface VehicleProfileProps {
  vehicleId: string;
}

interface DetailItemProps {
  label: string;
  value: string;
}

function DetailItem({ label, value }: DetailItemProps) {
  return (
    <div className="space-y-1">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="text-sm font-medium wrap-break-word">{value}</dd>
    </div>
  );
}

function VehicleOverview({ vehicle }: { vehicle: VehicleDto }) {
  return (
    <div className="space-y-6">
      <Card className="shadow-none">
        <CardHeader>
          <CardTitle>Osnovni podaci</CardTitle>
          <CardDescription>Marka, model i identifikacija vozila.</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <DetailItem label="Marka" value={vehicle.make} />
            <DetailItem label="Model" value={vehicle.model} />
            <DetailItem label="Registarske tablice" value={vehicle.licensePlate} />
            <DetailItem label="Broj šasije (VIN)" value={vehicle.vin} />
            <DetailItem label="Broj motora" value={vehicle.engineNumber ?? '—'} />
            <DetailItem
              label="Snaga motora"
              value={vehicle.enginePower != null ? `${vehicle.enginePower} kW` : '—'}
            />
            <DetailItem label="Godina proizvodnje" value={String(vehicle.year)} />
            <DetailItem
              label="Zapremina motora"
              value={vehicle.engineDisplacement != null ? `${vehicle.engineDisplacement} cm³` : '—'}
            />
            <DetailItem label="Masa" value={vehicle.mass != null ? `${vehicle.mass} kg` : '—'} />
            <DetailItem label="Broj mesta za sedenje" value={String(vehicle.seatCount)} />
            <DetailItem
              label="Broj mesta za stajanje"
              value={vehicle.standingCapacity != null ? String(vehicle.standingCapacity) : '—'}
            />
          </dl>
        </CardContent>
      </Card>

      <Card className="shadow-none">
        <CardHeader>
          <CardTitle>Tip i oprema</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <DetailItem label="Tip vozila" value={VEHICLE_TYPE_LABELS[vehicle.type]} />
            <DetailItem label="Tip goriva" value={VEHICLE_FUEL_TYPE_LABELS[vehicle.fuelType]} />
            <DetailItem
              label="Tip tahografa"
              value={TACHOGRAPH_TYPE_LABELS[vehicle.tachographType]}
            />
          </dl>
        </CardContent>
      </Card>

      <Card className="shadow-none">
        <CardHeader>
          <CardTitle>Stanje</CardTitle>
          <CardDescription>Početno stanje je fiksno od ulaska vozila u firmu.</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <DetailItem
              label="Početna kilometraža"
              value={`${vehicle.initialMileageKm.toLocaleString('sr-RS')} km`}
            />
            <DetailItem
              label="Trenutna kilometraža"
              value={`${vehicle.currentMileage.toLocaleString('sr-RS')} km`}
            />
            <DetailItem
              label="Pređeno u floti"
              value={`${(vehicle.currentMileage - vehicle.initialMileageKm).toLocaleString('sr-RS')} km`}
            />
          </dl>
        </CardContent>
      </Card>
    </div>
  );
}

export function VehicleProfile({ vehicleId }: VehicleProfileProps) {
  const query = useVehicle(vehicleId);
  const usageQuery = useOrganizationUsage();
  const [activeTab, setActiveTab] = useState<ProfileTabId>('overview');
  const [vehicleToDelete, setVehicleToDelete] = useState<VehicleDto | null>(null);
  const { user } = useAuth();
  const setEnabled = useSetVehicleEnabled();
  const markWorkshopSeen = useMarkVehicleWorkshopSeen();

  if (query.isPending) {
    return (
      <div className="space-y-6">
        <div className="space-y-2">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-4 w-40" />
        </div>
        <Skeleton className="h-10 w-full max-w-lg" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (query.isError || !query.data) {
    return (
      <ErrorState
        error={query.error ?? new Error('Vozilo nije pronađeno.')}
        title="Profil vozila nije učitan"
        retryLabel="Pokušaj ponovo"
        retryingLabel="Učitavanje…"
        onRetry={() => void query.refetch()}
        isRetrying={query.isFetching}
      />
    );
  }

  const vehicle = query.data;

  return (
    <>
      <PageHeader
        title={`${vehicle.make} ${vehicle.model}`}
        description={vehicle.licensePlate}
        actions={
          <div className="flex items-center gap-2">
            <VehicleStatusBadge status={vehicle.status} />
            {vehicle.isEnabled ? null : <VehicleDisabledBadge />}
            {user?.role === 'SUPERADMIN' ? (
              <Button
                variant="outline"
                onClick={() => setEnabled.mutate(vehicle)}
                disabled={setEnabled.isPending}
              >
                {vehicle.isEnabled ? (
                  <PowerOff className="size-4" aria-hidden />
                ) : (
                  <Power className="size-4" aria-hidden />
                )}
                {vehicle.isEnabled ? 'Deaktiviraj' : 'Aktiviraj'}
              </Button>
            ) : null}
            <Button variant="outline" asChild>
              <Link href={`/vehicles/${vehicle.id}/edit`}>
                <Pencil className="size-4" aria-hidden />
                Izmeni
              </Link>
            </Button>
            <Button variant="destructive" onClick={() => setVehicleToDelete(vehicle)}>
              <Trash2 className="size-4" aria-hidden />
              Obriši
            </Button>
          </div>
        }
      />

      <div className="mb-6 flex gap-1 overflow-x-auto border-b">
        {PROFILE_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => {
              setActiveTab(tab.id);
              // Opening maintenance is how the office sees what the mechanic changed.
              if (tab.id === 'expenses-maintenance' && vehicle.workshopUpdatedAt) {
                markWorkshopSeen.mutate(vehicle.id);
              }
            }}
            className={cn(
              'shrink-0 border-b-2 px-3 py-2 text-sm transition-colors',
              activeTab === tab.id
                ? 'border-primary text-foreground font-medium'
                : 'text-muted-foreground hover:text-foreground border-transparent',
            )}
          >
            <span className="flex items-center gap-1.5">
              {tab.label}
              {tab.id === 'expenses-maintenance' ? (
                <WorkshopUpdateDot updatedAt={vehicle.workshopUpdatedAt} />
              ) : null}
            </span>
          </button>
        ))}
      </div>

      {activeTab === 'overview' ? <VehicleOverview vehicle={vehicle} /> : null}
      {activeTab === 'trips' ? <VehicleTripsTab vehicleId={vehicle.id} /> : null}
      {activeTab === 'fuel' ? <FuelLogsTab vehicleId={vehicle.id} /> : null}
      {activeTab === 'expenses-maintenance' ? (
        <div className="space-y-6">
          <VehicleExpensesTab vehicleId={vehicle.id} />
          <VehicleMaintenanceTab vehicleId={vehicle.id} />
          {usageQuery.data?.features.workshop ? (
            <VehicleWorkOrdersSection vehicleId={vehicle.id} />
          ) : null}
        </div>
      ) : null}
      {activeTab === 'documents' ? (
        <div className="space-y-8">
          <VehicleInspectionsTab vehicleId={vehicle.id} />
          <TachographCalibrationsTab
            vehicleId={vehicle.id}
            tachographType={vehicle.tachographType}
          />
          <section className="space-y-3">
            <h3 className="font-heading text-base font-semibold">Sigurnosna oprema</h3>
            <VehicleSafetyEquipmentTab vehicleId={vehicle.id} />
          </section>
          <VehicleDocumentsTab vehicleId={vehicle.id} />
        </div>
      ) : null}

      <DeleteVehicleDialog
        vehicle={vehicleToDelete}
        redirectToList
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            setVehicleToDelete(null);
          }
        }}
      />
    </>
  );
}
