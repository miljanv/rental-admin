'use client';

import type { VehicleMaintenanceDto } from '@rental-admin/shared';
import { MoreHorizontal, Pencil, Trash2, Wrench } from 'lucide-react';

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
import { formatDate, formatMoney } from '@/lib/format';
import { openRowOnClick } from '@/lib/row-click';

const COLUMN_COUNT = 5;

interface VehicleMaintenanceTableProps {
  records: VehicleMaintenanceDto[];
  isLoading: boolean;
  onEdit: (record: VehicleMaintenanceDto) => void;
  onRequestDelete: (record: VehicleMaintenanceDto) => void;
  emptyAction?: React.ReactNode;
}

export function VehicleMaintenanceTable({
  records,
  isLoading,
  onEdit,
  onRequestDelete,
  emptyAction,
}: VehicleMaintenanceTableProps) {
  if (!isLoading && records.length === 0) {
    return (
      <EmptyState
        icon={Wrench}
        title="Još nema evidentiranog održavanja"
        description="Dodajte prvu zamenu dela da počnete istoriju troškova."
        action={emptyAction}
      />
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-[120px] pl-6">Datum</TableHead>
          <TableHead>Deo / dobavljač</TableHead>
          <TableHead className="w-[130px] text-right">Km</TableHead>
          <TableHead className="w-[150px] text-right">Cena</TableHead>
          <TableHead className="w-[56px] pr-6" aria-label="Akcije" />
        </TableRow>
      </TableHeader>
      <TableBody>
        {isLoading ? (
          <TableSkeleton rows={5} columns={COLUMN_COUNT} />
        ) : (
          records.map((record) => (
            <TableRow
              key={record.id}
              className="cursor-pointer"
              onClick={openRowOnClick(() => onEdit(record))}
            >
              <TableCell className="text-muted-foreground pl-6">
                {formatDate(record.date)}
              </TableCell>
              <TableCell className="max-w-0">
                <span className="block truncate font-medium">{record.partName}</span>
                <span className="text-muted-foreground block truncate text-xs">
                  {[record.supplier, record.mechanic ? `majstor ${record.mechanic}` : null]
                    .filter(Boolean)
                    .join(' · ') || '—'}
                </span>
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {record.odometerKm.toLocaleString('sr-RS')} km
              </TableCell>
              <TableCell className="text-right font-medium tabular-nums">
                {formatMoney(record.cost)}
              </TableCell>
              <TableCell className="pr-6 text-right">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Akcije za ${record.partName}`}
                    >
                      <MoreHorizontal className="size-4" aria-hidden />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-40">
                    <DropdownMenuItem className="gap-2" onClick={() => onEdit(record)}>
                      <Pencil className="size-4" aria-hidden />
                      Izmeni
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      className="gap-2"
                      onClick={() => onRequestDelete(record)}
                    >
                      <Trash2 className="size-4" aria-hidden />
                      Obriši
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </TableCell>
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
}
