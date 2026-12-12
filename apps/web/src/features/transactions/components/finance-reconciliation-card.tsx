'use client';

import { TRANSACTION_SOURCE_TYPE_LABELS } from '@rental-admin/shared';
import { AlertTriangle, CheckCircle2, RefreshCw, Wrench } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  useFinanceReconciliation,
  useLinkDuplicateCompanyExpense,
  useRepairFinancePostings,
} from '@/features/transactions/hooks/use-finance-reconciliation';

export function FinanceReconciliationCard() {
  const query = useFinanceReconciliation();
  const repair = useRepairFinancePostings();
  const linkDuplicate = useLinkDuplicateCompanyExpense();
  const report = query.data;
  const repairable =
    (report?.summary.missingPostings ?? 0) + (report?.summary.mismatchedPostings ?? 0);

  return (
    <Card className="shadow-none">
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="space-y-1.5">
          <CardTitle className="flex items-center gap-2">
            {report && report.summary.totalIssues === 0 ? (
              <CheckCircle2 className="text-success size-5" aria-hidden />
            ) : (
              <AlertTriangle className="text-warning size-5" aria-hidden />
            )}
            Kontrola finansijskih veza
          </CardTitle>
          <CardDescription>
            Upoređuje operativne troškove, akontacije i finansijska knjiženja. Mogući duplikati se
            samo prijavljuju: „Poveži” potvrđuje da su račun dobavljača i gorivo ili servis isti
            trošak, pa se on računa jednom, kao račun.
          </CardDescription>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Ponovo proveri"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw className={query.isFetching ? 'size-4 animate-spin' : 'size-4'} aria-hidden />
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {query.isPending ? (
          <p className="text-muted-foreground text-sm">Provera veza…</p>
        ) : query.isError ? (
          <p className="text-destructive text-sm">Kontrola trenutno nije dostupna.</p>
        ) : report ? (
          <>
            <div className="grid gap-3 sm:grid-cols-4">
              <Metric label="Provereno" value={report.summary.checkedSources} />
              <Metric label="Greške" value={report.summary.errors} />
              <Metric label="Upozorenja" value={report.summary.warnings} />
              <Metric label="Mogući duplikati" value={report.summary.possibleDuplicateExpenses} />
            </div>

            {report.issues.length > 0 ? (
              <ul className="divide-border divide-y rounded-md border px-3 text-sm">
                {report.issues.slice(0, 8).map((issue) => (
                  <li
                    key={`${issue.code}:${issue.sourceType}:${issue.sourceId}:${issue.relatedSourceId ?? ''}`}
                    className="flex items-center justify-between gap-3 py-2"
                  >
                    <span>
                      <span className="font-medium">
                        {TRANSACTION_SOURCE_TYPE_LABELS[issue.sourceType]}
                      </span>
                      <span className="text-muted-foreground"> · {issue.message}</span>
                    </span>
                    {issue.code === 'POSSIBLE_DUPLICATE_EXPENSE' &&
                    issue.relatedSourceType &&
                    issue.relatedSourceId ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={linkDuplicate.isPending}
                        onClick={() =>
                          linkDuplicate.mutate({
                            companyExpenseId: issue.sourceId,
                            sourceType: issue.relatedSourceType!,
                            sourceId: issue.relatedSourceId!,
                          })
                        }
                      >
                        Poveži
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-success text-sm">Sve proverene veze su usklađene.</p>
            )}

            {repairable > 0 ? (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-muted-foreground text-xs">
                  Popravka menja samo nedostajuća ili neusaglašena knjiženja i može se ponoviti.
                  Zatvorena knjiženja i mogući duplikati ostaju za ručnu proveru.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  disabled={repair.isPending}
                  onClick={() => repair.mutate()}
                >
                  <Wrench className="size-4" aria-hidden />
                  {repair.isPending ? 'Popravka…' : `Popravi ${repairable}`}
                </Button>
              </div>
            ) : null}
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="bg-muted/40 rounded-md p-3">
      <p className="text-muted-foreground text-xs">{label}</p>
      <p className="text-lg font-semibold">{value}</p>
    </div>
  );
}
