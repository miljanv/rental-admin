'use client';

import {
  PARTNER_TYPE_LABELS,
  PARTNER_TYPES,
  type PartnerDto,
  type PartnerSortField,
  type PartnerType,
  type SortOrder,
} from '@rental-admin/shared';
import { Plus, RefreshCw, Search } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { ErrorState } from '@/components/common/error-state';
import { PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  RefreshingContent,
  SearchSpinner,
  isShowingStaleRows,
} from '@/components/common/search-status';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { DeletePartnerDialog } from '@/features/partners/components/delete-partner-dialog';
import { PartnerLedgerSheet } from '@/features/partners/components/partner-ledger-sheet';
import { PartnersTable } from '@/features/partners/components/partners-table';
import { usePartners } from '@/features/partners/hooks/use-partners';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 10;
const SEARCH_DEBOUNCE_MS = 350;
const ALL_TYPES = 'all';

const SORT_OPTIONS: { value: `${PartnerSortField}:${SortOrder}`; label: string }[] = [
  { value: 'createdAt:desc', label: 'Najnoviji' },
  { value: 'createdAt:asc', label: 'Najstariji' },
  { value: 'type:asc', label: 'Tip' },
];

export function PartnersList() {
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [typeFilter, setTypeFilter] = useState<typeof ALL_TYPES | PartnerType>(ALL_TYPES);
  const [sort, setSort] = useState<`${PartnerSortField}:${SortOrder}`>('createdAt:desc');
  const [partnerToDelete, setPartnerToDelete] = useState<PartnerDto | null>(null);
  const [partnerToView, setPartnerToView] = useState<PartnerDto | null>(null);

  const [sortBy, sortOrder] = sort.split(':') as [PartnerSortField, SortOrder];
  const type = typeFilter === ALL_TYPES ? undefined : typeFilter;

  useEffect(() => {
    const timeout = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);

    return () => clearTimeout(timeout);
  }, [searchInput]);

  const query = usePartners({
    page,
    limit: PAGE_SIZE,
    sortBy,
    sortOrder,
    ...(search ? { search } : {}),
    ...(type ? { type } : {}),
  });
  const isSearching = searchInput.trim() !== search || isShowingStaleRows(query);

  const partners = query.data?.partners ?? [];
  const pagination = query.data?.pagination;
  const totalPages = pagination?.totalPages ?? 0;
  const total = pagination?.total ?? 0;

  return (
    <>
      <PageHeader
        title="Partneri - Kupci"
        description="Naručioci prevoza — turističke agencije, sportski klubovi, KUD-ovi i fizička lica."
        actions={
          <Button asChild>
            <Link href="/partners/new">
              <Plus className="size-4" aria-hidden />
              Novi partner
            </Link>
          </Button>
        }
      />

      <Card className="shadow-none">
        <CardHeader>
          <CardTitle>Svi partneri</CardTitle>
          <CardDescription>
            {total === 0
              ? 'Još nema unetih partnera.'
              : `${total} ${total === 1 ? 'partner' : 'partnera'} u evidenciji.`}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4 px-0">
          <div className="flex flex-col gap-3 px-6 lg:flex-row lg:items-end">
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="partner-search" className="text-xs">
                Pretraga
              </Label>
              <div className="relative">
                <Search
                  className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
                  aria-hidden
                />
                <Input
                  id="partner-search"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Naziv, ime, PIB, matični broj ili JMBG"
                  className="pr-9 pl-9"
                />
                <SearchSpinner active={isSearching} />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="partner-type" className="text-xs">
                Tip
              </Label>
              <Select
                value={typeFilter}
                onValueChange={(value) => {
                  setTypeFilter(value as typeof ALL_TYPES | PartnerType);
                  setPage(1);
                }}
              >
                <SelectTrigger id="partner-type" className="w-full lg:w-52">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_TYPES}>Svi tipovi</SelectItem>
                  {PARTNER_TYPES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {PARTNER_TYPE_LABELS[value]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="partner-sort" className="text-xs">
                Sortiranje
              </Label>
              <Select
                value={sort}
                onValueChange={(value) => {
                  setSort(value as `${PartnerSortField}:${SortOrder}`);
                  setPage(1);
                }}
              >
                <SelectTrigger id="partner-sort" className="w-full lg:w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SORT_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <Button
              variant="outline"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
              aria-label="Osveži listu partnera"
            >
              <RefreshCw className={cn('size-4', query.isFetching && 'animate-spin')} aria-hidden />
              Osveži
            </Button>
          </div>

          {query.isError ? (
            <ErrorState
              error={query.error}
              title="Lista partnera nije učitana"
              retryLabel="Pokušaj ponovo"
              retryingLabel="Učitavanje…"
              onRetry={() => void query.refetch()}
              isRetrying={query.isFetching}
            />
          ) : (
            <RefreshingContent active={isSearching}>
              <PartnersTable
                partners={partners}
                isLoading={query.isPending}
                hasSearch={search.length > 0 || Boolean(type)}
                onOpenLedger={setPartnerToView}
                onRequestDelete={setPartnerToDelete}
                emptyAction={
                  <Button size="sm" asChild>
                    <Link href="/partners/new">Dodaj partnera</Link>
                  </Button>
                }
              />
            </RefreshingContent>
          )}

          {totalPages > 1 ? (
            <div className="flex items-center justify-between gap-4 px-6 pt-2">
              <p className="text-muted-foreground text-sm">
                Strana {pagination?.page ?? page} od {totalPages}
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

      <DeletePartnerDialog
        partner={partnerToDelete}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            setPartnerToDelete(null);
          }
        }}
      />
      <PartnerLedgerSheet
        partner={partnerToView}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            setPartnerToView(null);
          }
        }}
      />
    </>
  );
}
