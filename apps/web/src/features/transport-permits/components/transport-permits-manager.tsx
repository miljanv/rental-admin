'use client';

import type { TransportPermitDto, TransportPermitScope } from '@rental-admin/shared';
import { FileBadge, MoreHorizontal, Pencil, Plus, Search, Trash2, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useDeferredValue, useState } from 'react';

import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  RefreshingContent,
  SearchSpinner,
  isShowingStaleRows,
} from '@/components/common/search-status';
import { DeleteTransportPermitDialog } from '@/features/transport-permits/components/delete-transport-permit-dialog';
import { ReturnTransportPermitDialog } from '@/features/transport-permits/components/return-transport-permit-dialog';
import { TransportPermitDialog } from '@/features/transport-permits/components/transport-permit-dialog';
import { TransportPermitStateBadge } from '@/features/transport-permits/components/transport-permit-state-badge';
import { useTransportPermits } from '@/features/transport-permits/hooks/use-transport-permits';
import { deadlineLabel, deadlineTone } from '@/features/transport-permits/lib/transport-permit';
import { formatDate, localTodayIso } from '@/lib/format';
import { cn } from '@/lib/utils';
import { openRowOnClick } from '@/lib/row-click';

const PAGE_SIZE = 20;

const TONE_CLASS = {
  ok: 'text-muted-foreground',
  soon: 'text-amber-700 dark:text-amber-400',
  late: 'text-destructive font-medium',
} as const;

function TripCell({ permit }: { permit: TransportPermitDto }) {
  if (!permit.trip) {
    return <span className="text-muted-foreground">—</span>;
  }

  return (
    <Link href={`/trips/${permit.trip.id}`} className="hover:text-primary">
      <span className="block">
        {permit.trip.origin} – {permit.trip.destination}
      </span>
      <span className="text-muted-foreground block text-xs">
        {formatDate(permit.trip.departureDate)}
      </span>
    </Link>
  );
}

interface PermitsTableProps {
  permits: TransportPermitDto[];
  scope: TransportPermitScope;
  onEdit: (permit: TransportPermitDto) => void;
  onReturn: (permit: TransportPermitDto) => void;
  onDelete: (permit: TransportPermitDto) => void;
}

function PermitsTable({ permits, scope, onEdit, onReturn, onDelete }: PermitsTableProps) {
  const today = localTodayIso();

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="pl-6">Dozvola</TableHead>
          <TableHead className="w-[170px]">
            {scope === 'history' ? 'Razdužena' : 'Rok za razduženje'}
          </TableHead>
          <TableHead>Vožnja</TableHead>
          <TableHead className="w-[150px]">Stanje</TableHead>
          <TableHead className="w-[56px] pr-6" aria-label="Akcije" />
        </TableRow>
      </TableHeader>
      <TableBody>
        {permits.map((permit) => (
          <TableRow
            key={permit.id}
            className="cursor-pointer"
            onClick={openRowOnClick(() => onEdit(permit))}
          >
            <TableCell className="pl-6">
              <span className="block font-medium tabular-nums">{permit.number}</span>
              <span className="text-muted-foreground block text-xs">
                {[permit.country, `zadužena ${formatDate(permit.assignedAt)}`]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </TableCell>
            <TableCell className="tabular-nums">
              {permit.returnedAt ? (
                formatDate(permit.returnedAt)
              ) : (
                <>
                  <span className="block">{formatDate(permit.deadline)}</span>
                  <span
                    className={cn(
                      'block text-xs',
                      TONE_CLASS[deadlineTone(permit.deadline, today)],
                    )}
                  >
                    {deadlineLabel(permit.deadline, today)}
                  </span>
                </>
              )}
            </TableCell>
            <TableCell>
              <TripCell permit={permit} />
            </TableCell>
            <TableCell>
              <TransportPermitStateBadge state={permit.state} />
            </TableCell>
            <TableCell className="pr-6 text-right">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label={`Akcije za ${permit.number}`}>
                    <MoreHorizontal className="size-4" aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-40">
                  {permit.returnedAt ? null : (
                    <DropdownMenuItem onClick={() => onReturn(permit)} className="gap-2">
                      <Undo2 className="size-4" aria-hidden />
                      Razduži
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onClick={() => onEdit(permit)} className="gap-2">
                    <Pencil className="size-4" aria-hidden />
                    Izmeni
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={() => onDelete(permit)}
                    className="gap-2"
                  >
                    <Trash2 className="size-4" aria-hidden />
                    Obriši
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** Dozvole: permits assigned by the ministry, their three-month deadline and their history. */
export function TransportPermitsManager() {
  const [scope, setScope] = useState<TransportPermitScope>('active');
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const search = useDeferredValue(searchInput.trim());
  const [editing, setEditing] = useState<TransportPermitDto | 'new' | null>(null);
  const [returning, setReturning] = useState<TransportPermitDto | null>(null);
  const [deleting, setDeleting] = useState<TransportPermitDto | null>(null);

  const query = useTransportPermits({
    page,
    limit: PAGE_SIZE,
    scope,
    ...(search ? { search } : {}),
  });
  const isSearching = searchInput.trim() !== search || isShowingStaleRows(query);
  const totalPages = query.data?.pagination.totalPages ?? 0;

  return (
    <>
      <PageHeader
        title="Dozvole"
        description="Dozvole zadužene kod ministarstva. Svaka se mora iskoristiti ili razdužiti u roku od 3 meseca."
        actions={
          <Button onClick={() => setEditing('new')}>
            <Plus className="size-4" aria-hidden />
            Zaduži dozvolu
          </Button>
        }
      />

      <Card className="shadow-none">
        <CardContent className="space-y-4 px-0">
          <div className="flex flex-col gap-3 px-6 sm:flex-row sm:items-center sm:justify-between">
            <Tabs
              value={scope}
              onValueChange={(value) => {
                setScope(value as TransportPermitScope);
                setPage(1);
              }}
            >
              <TabsList>
                <TabsTrigger value="active">Aktivne</TabsTrigger>
                <TabsTrigger value="history">Istorija</TabsTrigger>
              </TabsList>
            </Tabs>
            <div className="relative sm:w-72">
              <Search
                className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
                aria-hidden
              />
              <Input
                aria-label="Pretraga dozvola"
                value={searchInput}
                onChange={(event) => {
                  setSearchInput(event.target.value);
                  setPage(1);
                }}
                placeholder="Broj dozvole ili država"
                className="pr-9 pl-9"
              />
              <SearchSpinner active={isSearching} />
            </div>
          </div>

          {query.isError ? (
            <div className="px-6">
              <ErrorState
                error={query.error}
                title="Dozvole nisu učitane"
                retryLabel="Pokušaj ponovo"
                retryingLabel="Učitavanje…"
                onRetry={() => void query.refetch()}
                isRetrying={query.isFetching}
              />
            </div>
          ) : !query.data ? (
            <div className="space-y-2 px-6">
              {Array.from({ length: 4 }, (_, index) => (
                <Skeleton key={index} className="h-12 w-full" />
              ))}
            </div>
          ) : query.data.permits.length === 0 ? (
            <div className="px-6">
              <EmptyState
                icon={FileBadge}
                title={
                  search
                    ? 'Nema dozvola za ovu pretragu'
                    : scope === 'active'
                      ? 'Nema aktivnih dozvola'
                      : 'Nema razduženih dozvola'
                }
                description={
                  scope === 'active'
                    ? 'Upišite dozvolu kad je zadužite kod ministarstva.'
                    : 'Ovde se čuvaju dozvole koje su vraćene ministarstvu.'
                }
              />
            </div>
          ) : (
            <RefreshingContent active={isSearching}>
              <PermitsTable
                permits={query.data.permits}
                scope={scope}
                onEdit={setEditing}
                onReturn={setReturning}
                onDelete={setDeleting}
              />
            </RefreshingContent>
          )}

          {totalPages > 1 ? (
            <div className="flex items-center justify-between gap-4 px-6">
              <p className="text-muted-foreground text-sm">
                Strana {query.data?.pagination.page ?? page} od {totalPages}
              </p>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  disabled={page <= 1 || query.isFetching}
                >
                  Prethodna
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                  disabled={page >= totalPages || query.isFetching}
                >
                  Sledeća
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <TransportPermitDialog permit={editing} onOpenChange={(open) => !open && setEditing(null)} />
      <ReturnTransportPermitDialog
        permit={returning}
        onOpenChange={(open) => !open && setReturning(null)}
      />
      <DeleteTransportPermitDialog
        permit={deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
      />
    </>
  );
}
