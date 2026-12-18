'use client';

import { useState } from 'react';
import { partnerSelectLabel, type BankStatementPreviewRowDto } from '@rental-admin/shared';

import { SearchSpinner } from '@/components/common/search-status';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { usePartners } from '@/features/partners/hooks/use-partners';
import { useSuppliers } from '@/features/suppliers/hooks/use-suppliers';

interface CounterpartyFieldProps {
  row: BankStatementPreviewRowDto;
  value: string;
  disabled: boolean;
  onChange: (id: string) => void;
}

interface CounterpartyOption {
  id: string;
  name: string;
}

function CounterpartySelect({
  row,
  value,
  disabled,
  search,
  onSearchChange,
  options,
  isPending,
  isSearching,
  isError,
  onChange,
}: CounterpartyFieldProps & {
  search: string;
  onSearchChange: (value: string) => void;
  options: CounterpartyOption[];
  isPending: boolean;
  isSearching: boolean;
  isError: boolean;
}) {
  const currentOption =
    value && !options.some((option) => option.id === value)
      ? {
          id: value,
          name:
            value === row.counterpartyId
              ? (row.counterpartyName ?? 'Prepoznata stranka')
              : 'Izabrana stranka',
        }
      : null;

  return (
    <div className="space-y-1.5">
      <div className="relative">
        <Input
          aria-label={`Pretraga stranke za stavku ${row.id}`}
          className="h-8 pr-9"
          placeholder={row.type === 'INCOME' ? 'Pretraži kupce' : 'Pretraži dobavljače'}
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          disabled={disabled}
        />
        <SearchSpinner active={isSearching} />
      </div>
      <select
        aria-label={`Stranka za stavku ${row.id}`}
        className="border-input h-8 w-full rounded-md border bg-background px-2 text-xs"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled || isPending}
      >
        <option value="">
          {isPending ? 'Učitavanje…' : 'Bez povezivanja — ostavi neraspoređeno'}
        </option>
        {currentOption ? <option value={currentOption.id}>{currentOption.name}</option> : null}
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </select>
      {isError ? <p className="text-xs text-destructive">Stranke nisu učitane.</p> : null}
      {!isPending && !isSearching && !isError && search && options.length === 0 ? (
        <p className="text-xs text-muted-foreground">Nema rezultata pretrage.</p>
      ) : null}
    </div>
  );
}

function PartnerField(props: CounterpartyFieldProps) {
  const [search, setSearch] = useState('');
  const query = usePartners({
    page: 1,
    limit: 100,
    sortBy: 'type',
    sortOrder: 'asc',
    ...(search ? { search } : {}),
  });
  const options = (query.data?.partners ?? []).map((partner) => ({
    id: partner.id,
    name: partnerSelectLabel(partner),
  }));

  return (
    <CounterpartySelect
      {...props}
      search={search}
      onSearchChange={setSearch}
      options={options}
      isPending={query.isPending}
      isSearching={query.isFetching}
      isError={query.isError}
    />
  );
}

function SupplierField(props: CounterpartyFieldProps) {
  const [search, setSearch] = useState('');
  const query = useSuppliers({
    page: 1,
    limit: 100,
    sortBy: 'name',
    sortOrder: 'asc',
    ...(search ? { search } : {}),
  });
  const options = (query.data?.suppliers ?? []).map((supplier) => ({
    id: supplier.id,
    name: supplier.name,
  }));

  return (
    <CounterpartySelect
      {...props}
      search={search}
      onSearchChange={setSearch}
      options={options}
      isPending={query.isPending}
      isSearching={query.isFetching}
      isError={query.isError}
    />
  );
}

export function BankStatementCounterpartyField(props: CounterpartyFieldProps) {
  const [isEditing, setIsEditing] = useState(false);

  if (!isEditing) {
    return (
      <div className="space-y-1.5">
        <span className="block font-medium">
          {props.value
            ? props.value === props.row.counterpartyId
              ? (props.row.counterpartyName ?? 'Prepoznata stranka')
              : 'Ručno izabrana stranka'
            : 'Bez povezivanja'}
        </span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={props.disabled}
          onClick={() => setIsEditing(true)}
        >
          Promeni
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      {props.row.type === 'INCOME' ? <PartnerField {...props} /> : <SupplierField {...props} />}
      <Button type="button" size="sm" variant="ghost" onClick={() => setIsEditing(false)}>
        Završi izbor
      </Button>
    </div>
  );
}
