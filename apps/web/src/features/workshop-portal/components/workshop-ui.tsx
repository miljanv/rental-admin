'use client';

import {
  VEHICLE_FAULT_STATUS_LABELS,
  WORKSHOP_VEHICLE_STATUS_LABELS,
  type VehicleFaultDto,
  type WorkshopVehicleDto,
} from '@rental-admin/shared';
import { ChevronLeft, ImageIcon, Phone } from 'lucide-react';
import Link from 'next/link';

import { PortalCard, PortalChip, PortalStat } from '@/features/driver-portal/components/portal-ui';
import { formatKm } from '@/features/driver-portal/lib/portal';
import { useWorkshopFilePreview } from '@/features/workshop-portal/hooks/use-workshop';
import {
  FAULT_STATUS_TONES,
  VEHICLE_STATUS_TONES,
  phoneHref,
} from '@/features/workshop-portal/lib/workshop';
import { formatDate } from '@/lib/format';

export function WorkshopBackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="text-muted-foreground flex h-11 items-center gap-1.5 text-sm font-medium"
    >
      <ChevronLeft className="size-[18px]" aria-hidden />
      {children}
    </Link>
  );
}

/** Top of a workshop screen: back link, small caption, title and an optional status. */
/**
 * Body of a workshop detail screen. Cards run edge to edge, as wide as the header above them,
 * instead of sitting inset with rounded corners.
 */
export const WORKSHOP_MAIN_CLASS =
  'flex flex-col gap-3 py-3 [&_[data-slot=portal-card]]:rounded-none [&_[data-slot=portal-card]]:border-x-0';

export function WorkshopHeader({
  back,
  caption,
  title,
  subtitle,
  status,
}: {
  back: React.ReactNode;
  caption?: string;
  title: string;
  subtitle?: string;
  status?: React.ReactNode;
}) {
  return (
    <header className="bg-card border-b px-4 pt-2">
      {back}
      <div className="flex items-start justify-between gap-3 px-1 pt-1 pb-4">
        <div className="min-w-0">
          {caption ? <p className="text-muted-foreground text-xs">{caption}</p> : null}
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
          {subtitle ? <p className="text-muted-foreground mt-0.5 text-sm">{subtitle}</p> : null}
        </div>
        {status}
      </div>
    </header>
  );
}

export function VehicleStatusChip({ status }: { status: WorkshopVehicleDto['status'] }) {
  return (
    <PortalChip tone={VEHICLE_STATUS_TONES[status]}>
      {WORKSHOP_VEHICLE_STATUS_LABELS[status]}
    </PortalChip>
  );
}

export function FaultStatusChip({ status }: { status: VehicleFaultDto['status'] }) {
  return (
    <PortalChip tone={FAULT_STATUS_TONES[status]}>{VEHICLE_FAULT_STATUS_LABELS[status]}</PortalChip>
  );
}

/** Button that opens a picture from S3 in a new tab. */
export function WorkshopFileButton({
  token,
  fileId,
  children,
}: {
  token: string;
  fileId: string;
  children: React.ReactNode;
}) {
  const preview = useWorkshopFilePreview(token);

  return (
    <button
      type="button"
      disabled={preview.isPending}
      onClick={() => preview.mutate({ fileId, tab: window.open('about:blank', '_blank') })}
      className="bg-card hover:bg-accent flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold disabled:opacity-60"
    >
      <ImageIcon className="size-4" aria-hidden />
      {children}
    </button>
  );
}

/** What the driver reported, exactly as they wrote it, with the way to reach them. */
export function FaultReportCard({
  token,
  fault,
  driverPhone,
}: {
  token: string;
  fault: VehicleFaultDto;
  driverPhone: string | null;
}) {
  return (
    <PortalCard className="flex flex-col gap-3.5 p-[18px]">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[15px] font-bold">Prijava vozača</h2>
        <span className="text-muted-foreground text-xs">{formatDate(fault.reportedAt)}</span>
      </div>
      <p className="text-[15px] leading-relaxed whitespace-pre-wrap">{fault.description}</p>
      <div className="grid grid-cols-2 gap-2">
        <PortalStat label="Vozač" value={fault.driver?.name ?? 'Nepoznat'} />
        <PortalStat label="Km sat" value={formatKm(fault.odometerKm)} />
      </div>
      {fault.file || driverPhone ? (
        <div className="grid grid-cols-2 gap-2">
          {fault.file ? (
            <WorkshopFileButton token={token} fileId={fault.file.id}>
              Slika kvara
            </WorkshopFileButton>
          ) : null}
          {driverPhone ? (
            <a
              href={phoneHref(driverPhone)}
              className="bg-card hover:bg-accent flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold"
            >
              <Phone className="size-4" aria-hidden />
              Pozovi vozača
            </a>
          ) : null}
        </div>
      ) : null}
    </PortalCard>
  );
}

/** Vehicle summary at the top of a work order. */
export function WorkshopVehicleCard({ vehicle }: { vehicle: WorkshopVehicleDto }) {
  return (
    <PortalCard className="flex items-center justify-between gap-3 p-4">
      <div>
        <p className="font-mono text-[15px] font-bold">{vehicle.licensePlate}</p>
        <p className="text-muted-foreground text-[13px]">
          {vehicle.make} {vehicle.model} · {formatKm(vehicle.currentMileage)}
        </p>
      </div>
      <VehicleStatusChip status={vehicle.status} />
    </PortalCard>
  );
}
