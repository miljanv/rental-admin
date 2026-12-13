'use client';

import { defaultFinanceReportRange } from '@rental-admin/shared';
import { Building2, MapPin, RefreshCw, Store, Bus } from 'lucide-react';
import { useMemo, useState } from 'react';

import { DateField } from '@/components/common/date-field';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ExpenseCategoryPie } from '@/features/transactions/components/expense-category-pie';
import { FinanceExportMenu } from '@/features/transactions/components/finance-export-menu';
import { FinanceReconciliationCard } from '@/features/transactions/components/finance-reconciliation-card';
import { MonthlyIncomeExpenseChart } from '@/features/transactions/components/monthly-income-expense-chart';
import { OpenItemsSummary } from '@/features/transactions/components/open-items-summary';
import { PaymentMethodBreakdown } from '@/features/transactions/components/payment-method-breakdown';
import { ProfitTable } from '@/features/transactions/components/profit-table';
import { ReceivablesAgingCard } from '@/features/transactions/components/receivables-aging-card';
import { UnsettledAdvancesCard } from '@/features/transactions/components/unsettled-advances-card';
import { useFinanceReport } from '@/features/transactions/hooks/use-finance-report';
import { vehicleLabel } from '@/features/vehicles/lib/vehicle';
import { formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';

interface FinanceOverviewProps {
  onSettleAdvance: Parameters<typeof UnsettledAdvancesCard>[0]['onSettle'];
}

export function FinanceOverview({ onSettleAdvance }: FinanceOverviewProps) {
  const defaults = useMemo(() => defaultFinanceReportRange(), []);
  const [from, setFrom] = useState(defaults.from);
  const [to, setTo] = useState(defaults.to);
  const query = useFinanceReport(from, to, 'ACCOUNT');
  const report = query.data;
  // The rest of the overview is account-only; this card compares both, so it needs the unfiltered report.
  const methodsQuery = useFinanceReport(from, to);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="space-y-1.5 sm:w-40">
          <Label htmlFor="report-from" className="text-xs">
            Od
          </Label>
          <DateField id="report-from" value={from} onChange={setFrom} />
        </div>
        <div className="space-y-1.5 sm:w-40">
          <Label htmlFor="report-to" className="text-xs">
            Do
          </Label>
          <DateField id="report-to" value={to} onChange={setTo} />
        </div>
        <Button
          variant="outline"
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
          aria-label="Osveži izveštaj"
        >
          <RefreshCw className={cn('size-4', query.isFetching && 'animate-spin')} aria-hidden />
          Osveži
        </Button>
        <FinanceExportMenu params={{ from, to, paymentMethod: 'ACCOUNT' }} />
      </div>

      {query.isError ? (
        <ErrorState
          error={query.error}
          title="Izveštaj nije učitan"
          retryLabel="Pokušaj ponovo"
          retryingLabel="Učitavanje…"
          onRetry={() => void query.refetch()}
          isRetrying={query.isFetching}
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <SummaryCard
              title="Poslovni rezultat"
              value={report?.businessResult.result}
              loading={query.isPending}
              emphasize
              hint={
                report
                  ? `Izdate fakture i ostali prihodi ${formatMoney(report.businessResult.income)} − računi i ostali troškovi ${formatMoney(report.businessResult.expense)}, po datumu prometa. Uplata ili isplata koja još nije povezana sa fakturom ulazi kao ostali prihod ili trošak, dok se izvod ne rasknjiži.`
                  : undefined
              }
            />
            <SummaryCard
              title="Novčani tok"
              value={report?.cashFlow.net}
              loading={query.isPending}
              emphasize
              hint={
                report
                  ? `Uplate ${formatMoney(report.cashFlow.inflow)} − isplate ${formatMoney(report.cashFlow.outflow)} sa uvezenih izvoda.`
                  : undefined
              }
            />
          </div>

          <OpenItemsSummary />

          <ReceivablesAgingCard />

          <FinanceReconciliationCard />

          <Card className="shadow-none">
            <CardHeader>
              <CardTitle>Prihod i rashod po mesecima</CardTitle>
              <CardDescription>
                Prihod po datumu uplate, rashod po datumu prometa računa (stariji bez njega na datum
                izdavanja); uplata iz izvoda zatvara račun bez dupliranja. Keš je izdvojen u poseban
                tab.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {query.isPending ? (
                <p className="text-muted-foreground text-sm">Učitavanje grafikona…</p>
              ) : (
                <MonthlyIncomeExpenseChart monthly={report?.monthly ?? []} />
              )}
            </CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="shadow-none">
              <CardHeader>
                <CardTitle>Rashodi po kategoriji</CardTitle>
                <CardDescription>
                  Gorivo, delovi, podizvođači, banka i ostalo u izabranom periodu.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {query.isPending ? (
                  <p className="text-muted-foreground text-sm">Učitavanje…</p>
                ) : (
                  <ExpenseCategoryPie byCategory={report?.byCategory ?? []} />
                )}
              </CardContent>
            </Card>

            <Card className="shadow-none">
              <CardHeader>
                <CardTitle>Račun vs. keš</CardTitle>
                <CardDescription>
                  Ostatak pregleda prikazuje samo račun. Ovde se za isti period vidi i keš, koji se
                  detaljno vodi u tabu Keš vožnje.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {methodsQuery.isError ? (
                  <p className="text-destructive text-sm">Podela račun / keš nije učitana.</p>
                ) : methodsQuery.isPending ? (
                  <p className="text-muted-foreground text-sm">Učitavanje…</p>
                ) : (
                  <PaymentMethodBreakdown
                    byPaymentMethod={methodsQuery.data?.byPaymentMethod ?? []}
                  />
                )}
              </CardContent>
            </Card>
          </div>

          <UnsettledAdvancesCard onSettle={onSettleAdvance} />

          <Card className="shadow-none">
            <CardHeader>
              <CardTitle>Profit po vozilu</CardTitle>
              <CardDescription>
                Sortirajte kolone. Red bez vozila skuplja knjiženja koja nisu vezana.
              </CardDescription>
            </CardHeader>
            <CardContent className="px-0">
              {query.isPending ? (
                <p className="text-muted-foreground px-6 text-sm">Učitavanje…</p>
              ) : (
                <ProfitTable
                  labelHeader="Vozilo"
                  emptyIcon={Bus}
                  emptyTitle="Nema knjiženja po vozilu"
                  emptyDescription="Povežite transakcije sa vozilom da biste videli profitabilnost flote."
                  rows={(report?.byVehicle ?? []).map((item) => ({
                    id: item.vehicle?.id ?? 'none',
                    label: item.vehicle ? vehicleLabel(item.vehicle) : 'Bez vozila',
                    income: item.income,
                    expense: item.expense,
                    profit: item.profit,
                    count: item.count,
                  }))}
                />
              )}
            </CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="shadow-none">
              <CardHeader>
                <CardTitle>Prihod po kupcu</CardTitle>
                <CardDescription>Uplate i naplate povezane sa kupcem / partnerom.</CardDescription>
              </CardHeader>
              <CardContent className="px-0">
                {query.isPending ? (
                  <p className="text-muted-foreground px-6 text-sm">Učitavanje…</p>
                ) : (
                  <ProfitTable
                    labelHeader="Partner"
                    emptyIcon={Building2}
                    emptyTitle="Nema kupaca"
                    emptyDescription="Povežite prihod iz izvoda ili ručnog unosa sa kupcem."
                    rows={(report?.byPartner ?? []).map((item) => ({
                      id: item.partner,
                      label: item.partner,
                      income: item.income,
                      expense: item.expense,
                      profit: item.profit,
                      count: item.count,
                    }))}
                  />
                )}
              </CardContent>
            </Card>

            <Card className="shadow-none">
              <CardHeader>
                <CardTitle>Rashod po dobavljaču</CardTitle>
                <CardDescription>
                  Isplate sa izvoda, ručni rashodi i povezani troškovi.
                </CardDescription>
              </CardHeader>
              <CardContent className="px-0">
                {query.isPending ? (
                  <p className="text-muted-foreground px-6 text-sm">Učitavanje…</p>
                ) : (
                  <SupplierExpenseTable rows={report?.bySupplier ?? []} />
                )}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="shadow-none">
              <CardHeader>
                <CardTitle>Profit po relaciji</CardTitle>
                <CardDescription>
                  Ruta ili lokalni prevoz, ako je uneta na transakciji.
                </CardDescription>
              </CardHeader>
              <CardContent className="px-0">
                {query.isPending ? (
                  <p className="text-muted-foreground px-6 text-sm">Učitavanje…</p>
                ) : (
                  <ProfitTable
                    labelHeader="Relacija"
                    emptyIcon={MapPin}
                    emptyTitle="Nema relacija"
                    emptyDescription="Unesite relaciju na transakciji da biste videli profit po ruti."
                    rows={(report?.byRoute ?? []).map((item) => ({
                      id: item.route,
                      label: item.route,
                      income: item.income,
                      expense: item.expense,
                      profit: item.profit,
                      count: item.count,
                    }))}
                  />
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

interface SupplierExpenseTableProps {
  rows: Array<{ supplier: string; expense: number; count: number }>;
}

function SupplierExpenseTable({ rows }: SupplierExpenseTableProps) {
  if (rows.length === 0) {
    return (
      <EmptyState
        icon={Store}
        title="Nema dobavljača"
        description="Povežite rashode sa dobavljačem da biste videli plaćanja po dobavljaču."
      />
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Dobavljač</TableHead>
          <TableHead className="text-right">Rashod</TableHead>
          <TableHead className="w-[110px] text-right">Knjiženja</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.supplier}>
            <TableCell className="max-w-[260px] truncate font-medium">{row.supplier}</TableCell>
            <TableCell className="text-right">{formatMoney(row.expense)}</TableCell>
            <TableCell className="text-right">{row.count}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

interface SummaryCardProps {
  title: string;
  value: number | undefined;
  loading: boolean;
  emphasize?: boolean;
  hint?: string;
}

function SummaryCard({ title, value, loading, emphasize, hint }: SummaryCardProps) {
  return (
    <Card className="shadow-none">
      <CardHeader className="pb-2">
        <CardDescription>{title}</CardDescription>
        <CardTitle
          className={cn(
            'text-2xl',
            emphasize && value != null && value < 0 && 'text-rose-700 dark:text-rose-300',
            emphasize && value != null && value >= 0 && 'text-emerald-700 dark:text-emerald-300',
          )}
        >
          {loading ? '…' : formatMoney(value)}
        </CardTitle>
      </CardHeader>
      {hint ? <CardContent className="text-muted-foreground text-sm">{hint}</CardContent> : null}
    </Card>
  );
}
