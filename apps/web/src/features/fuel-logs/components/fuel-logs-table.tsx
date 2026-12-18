'use client';

import { FUEL_LOG_FUEL_TYPE_LABELS, type FuelLogDto } from '@rental-admin/shared';
import { Car, Fuel, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import Link from 'next/link';

import { EmptyState } from '@/components/common/empty-state';
import { TableSkeleton } from '@/components/common/table-skeleton';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { fuelLogDriverLabel } from '@/features/fuel-logs/lib/fuel-log';
import { vehicleLabel } from '@/features/vehicles/lib/vehicle';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';

interface FuelLogsTableProps {
  fuelLogs: FuelLogDto[];
  isLoading: boolean;
  showVehicle?: boolean;
  readOnly?: boolean;
  onEdit?: (fuelLog: FuelLogDto) => void;
  onRequestDelete?: (fuelLog: FuelLogDto) => void;
  emptyAction?: React.ReactNode;
}

export function FuelLogsTable({
  fuelLogs,
  isLoading,
  showVehicle = false,
  readOnly = false,
  onEdit,
  onRequestDelete,
  emptyAction,
}: FuelLogsTableProps) {
  if (!isLoading && fuelLogs.length === 0) {
    return (
      <EmptyState
        icon={Fuel}
        title="Još nema evidentiranih sipanja"
        description="Unos sipanja je na kartici Gorivo, iz grupnog ili pojedinačnog računa."
        action={emptyAction}
      />
    );
  }

  const canEdit = !readOnly && Boolean(onEdit) && Boolean(onRequestDelete);

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-[130px] pl-6">Datum</TableHead>
          <TableHead>{showVehicle ? 'Vozilo / vozač' : 'Dobavljač / vozač'}</TableHead>
          <TableHead className="w-[140px] text-right">Sipano</TableHead>
          <TableHead className="w-[160px] text-right">Potrošnja</TableHead>
          {canEdit ? <TableHead className="w-[56px] pr-6" aria-label="Akcije" /> : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {isLoading ? (
          <TableSkeleton rows={5} columns={canEdit ? 5 : 4} />
        ) : (
          fuelLogs.map((log) => (
            <TableRow
              key={log.id}
              className={cn(canEdit && 'cursor-pointer')}
              onClick={canEdit ? () => onEdit?.(log) : undefined}
            >
              <TableCell className="pl-6 align-top whitespace-nowrap">
                {formatDate(log.fueledAt)}
                <span className="text-muted-foreground block text-xs">
                  {FUEL_LOG_FUEL_TYPE_LABELS[log.fuelType]}
                </span>
              </TableCell>
              <TableCell className="max-w-0 align-top">
                <span className="block truncate font-medium">
                  {showVehicle ? vehicleLabel(log.vehicle) : log.supplier}
                </span>
                <span className="text-muted-foreground block truncate text-xs">
                  {[fuelLogDriverLabel(log.driver), showVehicle ? log.supplier : null]
                    .filter((part) => part && part !== '—')
                    .join(' · ') || '—'}
                </span>
              </TableCell>
              <TableCell className="text-right align-top whitespace-nowrap tabular-nums">
                <span className="font-semibold">{log.litersFilled.toLocaleString('sr-RS')} L</span>
                <span className="text-muted-foreground block text-xs">
                  stanje {log.odometerKm.toLocaleString('sr-RS')} km
                </span>
              </TableCell>
              <TableCell className="text-right align-top whitespace-nowrap tabular-nums">
                {log.consumptionPer100Km !== null ? (
                  <>
                    <span className="font-semibold">
                      {log.consumptionPer100Km.toLocaleString('sr-RS')} L/100km
                    </span>
                    <span className="text-muted-foreground block text-xs">
                      pređeno {log.kmDriven?.toLocaleString('sr-RS') ?? '—'} km
                    </span>
                  </>
                ) : (
                  <span className="text-muted-foreground text-xs">prvo sipanje</span>
                )}
              </TableCell>
              {canEdit ? (
                <TableCell
                  className="pr-6 text-right align-top"
                  onClick={(event) => event.stopPropagation()}
                >
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Akcije za sipanje ${formatDate(log.fueledAt)}`}
                      >
                        <MoreHorizontal className="size-4" aria-hidden />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-40">
                      <DropdownMenuItem className="gap-2" onClick={() => onEdit?.(log)}>
                        <Pencil className="size-4" aria-hidden />
                        Izmeni
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild className="gap-2">
                        <Link href={`/vehicles/${log.vehicle.id}`}>
                          <Car className="size-4" aria-hidden />
                          Otvori vozilo
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        variant="destructive"
                        className="gap-2"
                        onClick={() => onRequestDelete?.(log)}
                      >
                        <Trash2 className="size-4" aria-hidden />
                        Obriši
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              ) : null}
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
}
