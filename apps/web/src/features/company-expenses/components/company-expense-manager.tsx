'use client';

import {
  COMPANY_EXPENSE_SCOPE_LABELS,
  type CompanyExpenseDateField,
  type CompanyExpenseDto,
  type CompanyExpenseScope,
} from '@rental-admin/shared';
import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';

import { DateField } from '@/components/common/date-field';
import { ErrorState } from '@/components/common/error-state';
import { PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { CompanyExpenseForm } from '@/features/company-expenses/components/company-expense-form';
import {
  RefreshingContent,
  SearchSpinner,
  isShowingStaleRows,
} from '@/components/common/search-status';
import { CompanyExpensesTable } from '@/features/company-expenses/components/company-expenses-table';
import { DeleteCompanyExpenseDialog } from '@/features/company-expenses/components/delete-company-expense-dialog';
import { useCompanyExpenseSummary } from '@/features/company-expenses/hooks/use-company-expense-summary';
import { useCompanyExpenses } from '@/features/company-expenses/hooks/use-company-expenses';
import { useAllVehicles } from '@/features/vehicles/hooks/use-all-vehicles';
import { vehicleLabel } from '@/features/vehicles/lib/vehicle';
import { formatMoney } from '@/lib/format';
import { sortAlphabetically } from '@/lib/sort-options';

const ALL = 'all';
const SCOPE_FILTERS: CompanyExpenseScope[] = ['COMMON', 'SUBCONTRACTOR', 'BANK'];

const isScopeFilter = (value: string): value is CompanyExpenseScope =>
  SCOPE_FILTERS.includes(value as CompanyExpenseScope);

const SEARCH_DEBOUNCE_MS = 350;

export function CompanyExpenseManager() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  // Supply date is the main date for every bill.
  const [dateField, setDateField] = useState<CompanyExpenseDateField>('supplyDate');
  const [missingSupplyOnly, setMissingSupplyOnly] = useState(false);
  const [vehicleFilter, setVehicleFilter] = useState(ALL);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editing, setEditing] = useState<CompanyExpenseDto | undefined>(undefined);
  const [supplyDateFocusRequest, setSupplyDateFocusRequest] = useState(0);
  const [expenseToDelete, setExpenseToDelete] = useState<CompanyExpenseDto | null>(null);

  useEffect(() => {
    const timeout = setTimeout(() => setSearch(searchInput.trim()), SEARCH_DEBOUNCE_MS);

    return () => clearTimeout(timeout);
  }, [searchInput]);

  const vehiclesQuery = useAllVehicles();
  const vehicles = sortAlphabetically(vehiclesQuery.data?.vehicles ?? [], vehicleLabel);

  const params = {
    ...(vehicleFilter === ALL || isScopeFilter(vehicleFilter) ? {} : { vehicleId: vehicleFilter }),
    ...(isScopeFilter(vehicleFilter) ? { scope: vehicleFilter } : {}),
    ...(search ? { search } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    dateField,
    ...(missingSupplyOnly ? { missingSupplyDate: true } : {}),
    sortBy: dateField,
    sortOrder: 'desc' as const,
  };
  const query = useCompanyExpenses(params);
  const summaryQuery = useCompanyExpenseSummary(params);
  const expenses = query.data ?? [];
  const isSearching = searchInput.trim() !== search || isShowingStaleRows(query);

  const closeForm = () => {
    setIsFormOpen(false);
    setEditing(undefined);
  };

  const openCreate = () => {
    setEditing(undefined);
    setIsFormOpen(true);
  };

  return (
    <>
      <PageHeader
        title="Troškovi"
        description="Računi i keš troškovi firme, sa opcijom vezivanja za vozilo i kilometražu."
        actions={
          isFormOpen ? null : (
            <Button onClick={openCreate}>
              <Plus className="size-4" aria-hidden />
              Dodaj trošak
            </Button>
          )
        }
      />

      <div className="mb-6 grid gap-3 md:grid-cols-3">
        <Card className="shadow-none">
          <CardHeader className="pb-2">
            <CardDescription>Bez PDV-a</CardDescription>
            <CardTitle className="text-2xl">
              {formatMoney(summaryQuery.data?.totalWithoutVat ?? 0)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-sm">
            {summaryQuery.data?.count ?? 0} zapisa
          </CardContent>
        </Card>
        <Card className="shadow-none">
          <CardHeader className="pb-2">
            <CardDescription>PDV</CardDescription>
            <CardTitle className="text-2xl">
              {formatMoney(summaryQuery.data?.totalVat ?? 0)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-sm">Ulazni PDV</CardContent>
        </Card>
        <Card className="shadow-none">
          <CardHeader className="pb-2">
            <CardDescription>Ukupno sa PDV-om</CardDescription>
            <CardTitle className="text-2xl">{formatMoney(summaryQuery.data?.total ?? 0)}</CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-sm">
            Zaduženje prema dobavljačima
          </CardContent>
        </Card>
      </div>

      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="expense-date-field" className="text-xs">
            Period po
          </Label>
          <Select
            value={dateField}
            onValueChange={(value) => setDateField(value as CompanyExpenseDateField)}
          >
            <SelectTrigger id="expense-date-field" className="w-full sm:w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="supplyDate">Datumu prometa</SelectItem>
              <SelectItem value="issuedAt">Datumu računa</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="expense-from" className="text-xs">
            Od
          </Label>
          <DateField id="expense-from" value={from} onChange={setFrom} className="w-full sm:w-40" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="expense-to" className="text-xs">
            Do
          </Label>
          <DateField id="expense-to" value={to} onChange={setTo} className="w-full sm:w-40" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="expense-vehicle-filter" className="text-xs">
            Mesto utroška
          </Label>
          <Select value={vehicleFilter} onValueChange={setVehicleFilter}>
            <SelectTrigger id="expense-vehicle-filter" className="w-full sm:w-60">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Sva mesta</SelectItem>
              {SCOPE_FILTERS.map((scope) => (
                <SelectItem key={scope} value={scope}>
                  {COMPANY_EXPENSE_SCOPE_LABELS[scope]}
                </SelectItem>
              ))}
              {vehicles.map((vehicle) => (
                <SelectItem key={vehicle.id} value={vehicle.id}>
                  {vehicleLabel(vehicle)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="expense-search" className="text-xs">
            Pretraga
          </Label>
          <div className="relative">
            <Input
              id="expense-search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Dobavljač, opis, broj računa ili iznos"
              className="w-full pr-9 sm:w-72"
            />
            <SearchSpinner active={isSearching} />
          </div>
        </div>
        <label className="flex h-9 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="accent-primary size-4"
            checked={missingSupplyOnly}
            onChange={(event) => setMissingSupplyOnly(event.target.checked)}
          />
          Samo bez datuma prometa
        </label>
      </div>

      {isFormOpen ? (
        <div className="mb-6">
          <CompanyExpenseForm
            key={editing?.id ?? 'new'}
            expense={editing}
            supplyDateFocusRequest={supplyDateFocusRequest}
            defaultVehicleId={
              vehicleFilter === ALL || isScopeFilter(vehicleFilter) ? undefined : vehicleFilter
            }
            onDone={closeForm}
          />
        </div>
      ) : null}

      {query.isError ? (
        <ErrorState
          error={query.error}
          title="Troškovi nisu učitani"
          onRetry={() => void query.refetch()}
          isRetrying={query.isFetching}
        />
      ) : (
        <Card className="shadow-none">
          <CardHeader>
            <CardTitle>Svi troškovi</CardTitle>
            <CardDescription>
              Filteri važe za vozila, zajedničke troškove, podizvođače i banku.
            </CardDescription>
          </CardHeader>
          <CardContent className="px-0">
            <RefreshingContent active={isSearching && !query.isPending}>
              <CompanyExpensesTable
                expenses={expenses}
                isLoading={query.isPending}
                showVehicle
                groupBySupplyMonth={dateField === 'supplyDate'}
                onEdit={(expense) => {
                  setEditing(expense);
                  setIsFormOpen(true);
                }}
                onRequestDelete={setExpenseToDelete}
                onAddSupplyDate={(expense) => {
                  setEditing(expense);
                  setIsFormOpen(true);
                  setSupplyDateFocusRequest((current) => current + 1);
                }}
                emptyAction={
                  <Button size="sm" onClick={openCreate}>
                    Dodaj trošak
                  </Button>
                }
              />
            </RefreshingContent>
          </CardContent>
        </Card>
      )}

      <DeleteCompanyExpenseDialog
        expense={expenseToDelete}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            setExpenseToDelete(null);
          }
        }}
      />
    </>
  );
}
