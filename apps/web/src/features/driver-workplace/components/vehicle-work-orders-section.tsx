'use client';

import { VEHICLE_WORK_ORDER_STATUS_LABELS, type VehicleWorkOrderDto } from '@rental-admin/shared';
import { ClipboardList, Eye } from 'lucide-react';

import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { TableSkeleton } from '@/components/common/table-skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { usePreviewDocumentScan } from '@/features/driver-documents/hooks/use-preview-document-scan';
import { useVehicleWorkOrders } from '@/features/driver-workplace/hooks/use-driver-workplace';
import { formatDate, formatKilometers, formatMoney } from '@/lib/format';

const statusVariant = (status: VehicleWorkOrderDto['status']) =>
  status === 'DONE' ? ('secondary' as const) : ('outline' as const);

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

function WorkOrderItem({ order }: { order: VehicleWorkOrderDto }) {
  const date = order.startedAt?.slice(0, 10) ?? order.createdAt.slice(0, 10);
  const meta = [
    formatDate(date),
    order.odometerKm !== null ? formatKilometers(order.odometerKm) : null,
    order.mechanic ? `Majstor: ${order.mechanic.name}` : null,
    order.laborHours !== null ? `${String(order.laborHours).replace('.', ',')} h` : null,
    order.faultId ? 'po prijavi vozača' : 'servis',
  ].filter(Boolean);

  return (
    <li className="space-y-2 border-b py-4 first:pt-0 last:border-b-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">Radni nalog #{order.number}</p>
          <p className="text-muted-foreground text-xs">{meta.join(' · ')}</p>
        </div>
        <Badge variant={statusVariant(order.status)}>
          {VEHICLE_WORK_ORDER_STATUS_LABELS[order.status]}
        </Badge>
      </div>
      {order.workDone ? <p className="text-sm whitespace-pre-wrap">{order.workDone}</p> : null}
      {order.partsUsed ? (
        <p className="text-sm whitespace-pre-wrap">
          <span className="text-muted-foreground">Delovi: </span>
          {order.partsUsed}
        </p>
      ) : null}
      {order.status === 'WAITING_PART' && order.waitingPart ? (
        <p className="text-sm">
          <span className="text-muted-foreground">Čeka se: </span>
          {order.waitingPart}
          {order.partExpectedAt ? `, očekuje se ${formatDate(order.partExpectedAt)}` : ''}
        </p>
      ) : null}
      {order.externalService ? (
        <p className="text-sm">
          <span className="text-muted-foreground">Spoljni servis: </span>
          {order.externalServiceName}
          {order.externalAmount !== null ? ` · ${formatMoney(order.externalAmount)}` : ''}
        </p>
      ) : null}
      <WorkOrderFiles order={order} />
    </li>
  );
}

/** Work orders the workshop wrote for one vehicle, read-only for the office. */
export function VehicleWorkOrdersSection({ vehicleId }: { vehicleId: string }) {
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
          <TableSkeleton columns={3} rows={2} />
        ) : query.data.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title="Nema radnih naloga"
            description="Kada majstor otvori nalog za ovo vozilo, pojaviće se ovde."
          />
        ) : (
          <ul>
            {query.data.map((order) => (
              <WorkOrderItem key={order.id} order={order} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
