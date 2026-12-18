'use client';

import {
  VEHICLE_WORK_ORDER_STATUS_LABELS,
  type VehicleFaultDto,
  type VehicleWorkOrderDto,
} from '@rental-admin/shared';
import { ClipboardList, Eye, SearchCheck, Wrench } from 'lucide-react';

import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { usePreviewDocumentScan } from '@/features/driver-documents/hooks/use-preview-document-scan';
import {
  useVehicleFaultChecks,
  useVehicleWorkOrders,
} from '@/features/driver-workplace/hooks/use-driver-workplace';
import { formatDate, formatKilometers, formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';

function WorkOrderFiles({ order }: { order: VehicleWorkOrderDto }) {
  const preview = usePreviewDocumentScan();
  const files = [
    { label: 'Račun servisa', file: order.receiptFile },
    { label: 'Slika pre', file: order.beforePhoto },
    { label: 'Slika posle', file: order.afterPhoto },
  ].filter((item) => item.file);

  if (files.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-wrap gap-2">
      {files.map(({ label, file }) => (
        <Button
          key={label}
          type="button"
          variant="outline"
          size="sm"
          disabled={preview.isPending}
          onClick={() => {
            if (file) {
              preview.mutate({ fileId: file.id, tab: window.open('about:blank', '_blank') });
            }
          }}
        >
          <Eye className="size-4" aria-hidden />
          {label}
        </Button>
      ))}
    </div>
  );
}

const ORDER_TONE: Record<VehicleWorkOrderDto['status'], string> = {
  DIAGNOSIS: 'border-l-blue-500',
  IN_REPAIR: 'border-l-amber-500',
  WAITING_PART: 'border-l-amber-500',
  DONE: 'border-l-emerald-500',
};

const ORDER_BADGE: Record<VehicleWorkOrderDto['status'], string> = {
  DIAGNOSIS: 'border-transparent bg-blue-500/10 text-blue-800 dark:text-blue-300',
  IN_REPAIR: 'border-transparent bg-amber-500/10 text-amber-800 dark:text-amber-300',
  WAITING_PART: 'border-transparent bg-amber-500/10 text-amber-800 dark:text-amber-300',
  DONE: 'border-transparent bg-emerald-500/10 text-emerald-800 dark:text-emerald-300',
};

/** One labelled value in a box's fact row. */
function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="truncate text-sm font-medium">{value}</dd>
    </div>
  );
}

/** A titled block of text inside a box (work done, parts, finding). */
function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">{label}</p>
      <div className="text-sm whitespace-pre-wrap">{children}</div>
    </div>
  );
}

function WorkOrderItem({ order }: { order: VehicleWorkOrderDto }) {
  const date = order.startedAt?.slice(0, 10) ?? order.createdAt.slice(0, 10);

  return (
    <li
      className={cn(
        'bg-card overflow-hidden rounded-xl border border-l-4',
        ORDER_TONE[order.status],
      )}
    >
      <div className="bg-muted/40 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div className="flex items-center gap-2">
          <Wrench className="text-muted-foreground size-4" aria-hidden />
          <p className="font-semibold">Radni nalog #{order.number}</p>
          <span className="text-muted-foreground text-xs">
            {order.faultId ? 'po prijavi vozača' : 'servis'}
          </span>
        </div>
        <Badge variant="secondary" className={ORDER_BADGE[order.status]}>
          {VEHICLE_WORK_ORDER_STATUS_LABELS[order.status]}
        </Badge>
      </div>
      <div className="space-y-4 p-4">
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Fact label="Datum" value={formatDate(date)} />
          <Fact
            label="Kilometraža"
            value={order.odometerKm !== null ? formatKilometers(order.odometerKm) : '—'}
          />
          <Fact label="Majstor" value={order.mechanic?.name ?? '—'} />
          <Fact
            label="Rad"
            value={
              order.laborHours !== null ? `${String(order.laborHours).replace('.', ',')} h` : '—'
            }
          />
        </dl>
        {order.workDone ? <Section label="Urađeno">{order.workDone}</Section> : null}
        {order.partsUsed ? <Section label="Delovi">{order.partsUsed}</Section> : null}
        {order.status === 'WAITING_PART' && order.waitingPart ? (
          <Section label="Čeka se deo">
            {order.waitingPart}
            {order.partExpectedAt ? `, očekuje se ${formatDate(order.partExpectedAt)}` : ''}
          </Section>
        ) : null}
        {order.externalService ? (
          <Section label="Spoljni servis">
            {order.externalServiceName}
            {order.externalAmount !== null ? ` · ${formatMoney(order.externalAmount)}` : ''}
          </Section>
        ) : null}
        <WorkOrderFiles order={order} />
      </div>
    </li>
  );
}

function FaultCheckItem({ fault }: { fault: VehicleFaultDto }) {
  return (
    <li className="bg-card overflow-hidden rounded-xl border border-l-4 border-l-slate-400">
      <div className="bg-muted/40 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div className="flex items-center gap-2">
          <SearchCheck className="text-muted-foreground size-4" aria-hidden />
          <p className="font-semibold">Provera prijave kvara</p>
        </div>
        <Badge variant="secondary">Nije kvar</Badge>
      </div>
      <div className="space-y-4 p-4">
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Fact label="Prijavljeno" value={formatDate(fault.reportedAt)} />
          <Fact label="Vozač" value={fault.driver?.name ?? '—'} />
          <Fact label="Kilometraža" value={formatKilometers(fault.odometerKm)} />
          <Fact
            label="Provereno"
            value={fault.resolvedAt ? formatDate(fault.resolvedAt.slice(0, 10)) : '—'}
          />
        </dl>
        <Section label="Vozač je prijavio">{fault.description}</Section>
        <Section label="Nalaz majstora">
          {fault.officeNote ?? <span className="text-muted-foreground">Bez napomene.</span>}
        </Section>
      </div>
    </li>
  );
}

/** Driver reports the mechanic checked and closed without a repair, so they leave no work order. */
function VehicleFaultChecks({ vehicleId }: { vehicleId: string }) {
  const query = useVehicleFaultChecks(vehicleId);

  return (
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle className="text-base">Provere kvarova bez popravke</CardTitle>
        <CardDescription>
          Prijave vozača koje je majstor pregledao i zaključio da nije kvar. Za njih se ne otvara
          radni nalog.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {query.isError ? (
          <ErrorState
            error={query.error}
            title="Provere nisu učitane"
            retryLabel="Pokušaj ponovo"
            retryingLabel="Učitavanje…"
            onRetry={() => void query.refetch()}
            isRetrying={query.isFetching}
          />
        ) : !query.data ? (
          <Skeleton className="h-16 w-full" />
        ) : query.data.length === 0 ? (
          <EmptyState
            icon={SearchCheck}
            title="Nema provera"
            description="Kada majstor zatvori prijavu kao „nije kvar“, nalaz se vidi ovde."
          />
        ) : (
          <ul className="space-y-3">
            {query.data.map((fault) => (
              <FaultCheckItem key={fault.id} fault={fault} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** Work orders the workshop wrote for one vehicle, plus its fault checks; read-only for the office. */
export function VehicleWorkOrdersSection({ vehicleId }: { vehicleId: string }) {
  return (
    <>
      <VehicleWorkOrders vehicleId={vehicleId} />
      <VehicleFaultChecks vehicleId={vehicleId} />
    </>
  );
}

function VehicleWorkOrders({ vehicleId }: { vehicleId: string }) {
  const query = useVehicleWorkOrders(vehicleId);

  return (
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle className="text-base">Radni nalozi radionice</CardTitle>
        <CardDescription>
          Upisuje ih majstor iz portala radionice. Iznos spoljnog servisa nije knjižen; račun se
          knjiži kao i do sada.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {query.isError ? (
          <ErrorState
            error={query.error}
            title="Radni nalozi nisu učitani"
            retryLabel="Pokušaj ponovo"
            retryingLabel="Učitavanje…"
            onRetry={() => void query.refetch()}
            isRetrying={query.isFetching}
          />
        ) : !query.data ? (
          <div className="space-y-2">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : query.data.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title="Nema radnih naloga"
            description="Kada majstor otvori nalog za ovo vozilo, pojaviće se ovde."
          />
        ) : (
          <ul className="space-y-3">
            {query.data.map((order) => (
              <WorkOrderItem key={order.id} order={order} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
