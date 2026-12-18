'use client';

import type { SupplierDto } from '@rental-admin/shared';
import { BookOpen, MoreHorizontal, Pencil, Store, Trash2 } from 'lucide-react';
import Link from 'next/link';

import { EmptyState } from '@/components/common/empty-state';
import { TableSkeleton } from '@/components/common/table-skeleton';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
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
import { openRowOnClick } from '@/lib/row-click';

const COLUMN_COUNT = 4;

interface SuppliersTableProps {
  suppliers: SupplierDto[];
  isLoading: boolean;
  hasSearch: boolean;
  onOpenLedger: (supplier: SupplierDto) => void;
  onRequestDelete: (supplier: SupplierDto) => void;
  emptyAction?: React.ReactNode;
}

const fullAddress = (supplier: SupplierDto): string =>
  [supplier.address, supplier.city].filter(Boolean).join(', ');

export function SuppliersTable({
  suppliers,
  isLoading,
  hasSearch,
  onOpenLedger,
  onRequestDelete,
  emptyAction,
}: SuppliersTableProps) {
  if (!isLoading && suppliers.length === 0) {
    return hasSearch ? (
      <EmptyState
        icon={Store}
        title="Nema rezultata"
        description="Nijedan dobavljač ne odgovara pretrazi. Pokušajte sa drugim pojmom."
      />
    ) : (
      <EmptyState
        icon={Store}
        title="Još nema dobavljača"
        description="Dodajte prvog dobavljača da bi se pojavljivao u unosu goriva, troškova i finansija."
        action={emptyAction}
      />
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="pl-6">Dobavljač</TableHead>
          <TableHead className="w-[240px]">Kontakt</TableHead>
          <TableHead className="w-[220px]">Bankovni račun</TableHead>
          <TableHead className="w-[56px] pr-6" aria-label="Akcije" />
        </TableRow>
      </TableHeader>
      <TableBody>
        {isLoading ? (
          <TableSkeleton rows={5} columns={COLUMN_COUNT} />
        ) : (
          suppliers.map((supplier) => (
            <TableRow
              key={supplier.id}
              className="cursor-pointer"
              onClick={openRowOnClick(() => onOpenLedger(supplier))}
            >
              <TableCell className="max-w-0 pl-6">
                <button
                  type="button"
                  onClick={() => onOpenLedger(supplier)}
                  className="hover:text-primary block max-w-full text-left"
                >
                  <span className="block truncate font-medium">{supplier.name}</span>
                </button>
                <span className="text-muted-foreground block truncate text-xs">
                  {[
                    supplier.pib ? `PIB ${supplier.pib}` : null,
                    fullAddress(supplier),
                    supplier.note,
                  ]
                    .filter(Boolean)
                    .join(' · ') || '—'}
                </span>
              </TableCell>
              <TableCell className="text-muted-foreground max-w-0">
                <span className="block truncate">{supplier.email ?? supplier.phone ?? '—'}</span>
                {supplier.email && supplier.phone ? (
                  <span className="block truncate text-xs">{supplier.phone}</span>
                ) : null}
              </TableCell>
              <TableCell className="text-muted-foreground max-w-0">
                {supplier.bankAccounts.length > 0 ? (
                  <>
                    <span className="block truncate font-mono text-xs">
                      {supplier.bankAccounts[0]?.accountNumber}
                    </span>
                    {supplier.bankAccounts.length > 1 ? (
                      <span className="block text-xs">još {supplier.bankAccounts.length - 1}</span>
                    ) : null}
                  </>
                ) : (
                  '—'
                )}
              </TableCell>
              <TableCell className="pr-6 text-right">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Akcije za ${supplier.name}`}
                    >
                      <MoreHorizontal className="size-4" aria-hidden />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    <DropdownMenuItem className="gap-2" onClick={() => onOpenLedger(supplier)}>
                      <BookOpen className="size-4" aria-hidden />
                      Kartica
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild className="gap-2">
                      <Link href={`/suppliers/${supplier.id}/edit`}>
                        <Pencil className="size-4" aria-hidden />
                        Izmeni
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      variant="destructive"
                      onClick={() => onRequestDelete(supplier)}
                      className="gap-2"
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
