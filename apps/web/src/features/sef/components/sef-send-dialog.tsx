'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  SEF_ENVIRONMENT_LABELS,
  sefInvoiceSendSchema,
  type SefInvoicePreviewDto,
  type SefInvoiceSendInput,
  type SefInvoiceSendRequest,
} from '@rental-admin/shared';
import { AlertTriangle, Info, Landmark, Send } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';

import { ErrorState } from '@/components/common/error-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useSefInvoicePreview, useSendTripSefInvoice } from '@/features/sef/hooks/use-trip-sef';
import { formatDate, formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';

const CATEGORY_LABEL = { S: 'PDV 10%', O: 'Bez PDV-a (ino)', OE: 'Van osnovice' } as const;

function PreviewBody({ preview }: { preview: SefInvoicePreviewDto }) {
  const production = preview.environment === 'PRODUCTION';

  return (
    <div className="space-y-4 text-sm">
      <div
        className={cn(
          'flex items-center gap-2 rounded-lg border px-3 py-2',
          production
            ? 'border-destructive/40 bg-destructive/10 text-destructive font-medium'
            : 'border-amber-500/40 bg-amber-500/10',
        )}
      >
        <Info className="size-4 shrink-0" aria-hidden />
        {production
          ? 'PRODUKCIJA: ovo je pravi račun koji kupac dobija na SEF-u.'
          : `${SEF_ENVIRONMENT_LABELS.DEMO}: račun ide samo na probni SEF.`}
      </div>

      <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground text-xs">Kupac</dt>
          <dd className="font-medium">{preview.buyer.name || '—'}</dd>
          <dd className="text-muted-foreground text-xs">
            PIB {preview.buyer.taxId ?? '—'} · MB {preview.buyer.registrationNumber ?? '—'}
            {preview.buyer.registeredOnSef === true ? ' · na SEF-u' : null}
          </dd>
          {preview.buyer.budgetUser ? (
            <dd className="text-muted-foreground flex items-center gap-1 text-xs">
              <Landmark className="size-3.5 shrink-0" aria-hidden />
              Javna ustanova
              {preview.buyer.jbkjs ? ` · JBKJS ${preview.buyer.jbkjs}` : null} · prijava u CRF
            </dd>
          ) : null}
        </div>
        <div>
          <dt className="text-muted-foreground text-xs">Broj računa</dt>
          <dd className="font-medium">{preview.invoiceNumber ?? 'Dodeljuje se pri slanju (RC)'}</dd>
          {preview.targetType === 'TRIP_SERIES_MONTH' ? (
            <dd className="text-muted-foreground text-xs">
              Mesečni račun serije, {preview.tripCount} vožnji
            </dd>
          ) : null}
        </div>
        <div>
          <dt className="text-muted-foreground text-xs">Datum izdavanja / prometa</dt>
          <dd>
            {formatDate(preview.issueDate)} / {formatDate(preview.supplyDate)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-xs">Rok plaćanja</dt>
          <dd>{formatDate(preview.dueDate)}</dd>
        </div>
      </dl>

      {preview.lines.length > 0 ? (
        <div className="max-h-56 overflow-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Stavka</TableHead>
                <TableHead>PDV</TableHead>
                <TableHead className="text-right">Osnovica</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {preview.lines.map((line, index) => (
                <TableRow key={`${line.name}-${index}`}>
                  <TableCell className="whitespace-normal">{line.name}</TableCell>
                  <TableCell className="text-muted-foreground text-xs">
                    {CATEGORY_LABEL[line.taxCategory]}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatMoney(line.netAmount)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : null}

      <dl className="ml-auto grid w-full max-w-xs grid-cols-2 gap-y-1 tabular-nums">
        <dt className="text-muted-foreground">Osnovica</dt>
        <dd className="text-right">{formatMoney(preview.totals.netAmount)}</dd>
        <dt className="text-muted-foreground">PDV</dt>
        <dd className="text-right">{formatMoney(preview.totals.vatAmount)}</dd>
        <dt className="font-medium">Za uplatu</dt>
        <dd className="text-right font-medium">{formatMoney(preview.totals.grossAmount)}</dd>
      </dl>

      {preview.warnings.length > 0 ? (
        <ul className="space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2">
          {preview.warnings.map((warning) => (
            <li key={warning} className="flex gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
              {warning}
            </li>
          ))}
        </ul>
      ) : null}

      {preview.problems.length > 0 ? (
        <div className="border-destructive/40 bg-destructive/10 space-y-1 rounded-lg border px-3 py-2">
          <p className="text-destructive font-medium">Račun još ne može na SEF:</p>
          <ul className="list-disc space-y-1 pl-5">
            {preview.problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

const EMPTY_REFERENCES: SefInvoiceSendInput = { contractNumber: '', orderNumber: '' };

interface ReferenceFieldsProps {
  form: ReturnType<typeof useForm<SefInvoiceSendInput, unknown, SefInvoiceSendRequest>>;
  required: boolean;
  missing: boolean;
  disabled: boolean;
}

/** The buyer's contract and order numbers; a public institution needs at least one. */
function ReferenceFields({ form, required, missing, disabled }: ReferenceFieldsProps) {
  const { errors } = form.formState;

  return (
    <div className="space-y-2 text-sm">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="sef-contract-number">Broj ugovora</Label>
          <Input
            id="sef-contract-number"
            disabled={disabled}
            aria-invalid={Boolean(errors.contractNumber) || missing}
            {...form.register('contractNumber')}
          />
          {errors.contractNumber ? (
            <p className="text-destructive text-xs">{errors.contractNumber.message}</p>
          ) : null}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sef-order-number">Broj narudžbenice</Label>
          <Input
            id="sef-order-number"
            disabled={disabled}
            aria-invalid={Boolean(errors.orderNumber) || missing}
            {...form.register('orderNumber')}
          />
          {errors.orderNumber ? (
            <p className="text-destructive text-xs">{errors.orderNumber.message}</p>
          ) : null}
        </div>
      </div>
      <p className={cn('text-xs', missing ? 'text-destructive' : 'text-muted-foreground')}>
        {required
          ? 'Kupac je javna ustanova: SEF traži broj ugovora ili broj narudžbenice (dovoljan je jedan).'
          : 'Opciono. Upišite ih ako ih kupac traži na računu.'}
      </p>
    </div>
  );
}

interface SefSendDialogProps {
  tripId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Shows exactly what goes to SEF and every reason it cannot go yet, then sends on confirm. */
export function SefSendDialog({ tripId, open, onOpenChange }: SefSendDialogProps) {
  const preview = useSefInvoicePreview(tripId, open);
  const send = useSendTripSefInvoice();
  const form = useForm<SefInvoiceSendInput, unknown, SefInvoiceSendRequest>({
    resolver: zodResolver(sefInvoiceSendSchema),
    defaultValues: EMPTY_REFERENCES,
    // Prefilled with the numbers last sent to this buyer; what the office typed stays.
    values: preview.data
      ? {
          contractNumber: preview.data.references.contractNumber ?? '',
          orderNumber: preview.data.references.orderNumber ?? '',
        }
      : undefined,
    resetOptions: { keepDirtyValues: true },
  });
  const [contractNumber, orderNumber] = useWatch({
    control: form.control,
    name: ['contractNumber', 'orderNumber'],
  });
  const referencesRequired = preview.data?.buyer.budgetUser ?? false;
  const referencesMissing = referencesRequired && !contractNumber?.trim() && !orderNumber?.trim();
  const canSend =
    preview.data !== undefined && preview.data.problems.length === 0 && !referencesMissing;

  const onSubmit = form.handleSubmit((references) =>
    send.mutate({ tripId, references }, { onSuccess: () => onOpenChange(false) }),
  );

  return (
    <Dialog open={open} onOpenChange={(next) => !send.isPending && onOpenChange(next)}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            Slanje računa na SEF
            {preview.data ? (
              <Badge
                variant={preview.data.environment === 'PRODUCTION' ? 'destructive' : 'outline'}
              >
                {preview.data.environment === 'PRODUCTION' ? 'Produkcija' : 'Demo'}
              </Badge>
            ) : null}
          </DialogTitle>
          <DialogDescription>
            Proverite kupca i iznose. Posle slanja vožnja se ne može menjati dok se račun ne otkaže
            ili ne stornira.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 overflow-y-auto px-6 pb-6">
          {preview.isError ? (
            <ErrorState
              error={preview.error}
              title="Pregled računa nije učitan"
              retryLabel="Pokušaj ponovo"
              retryingLabel="Učitavanje…"
              onRetry={() => void preview.refetch()}
              isRetrying={preview.isFetching}
            />
          ) : !preview.data ? (
            <div className="space-y-3">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-16 w-1/2" />
            </div>
          ) : (
            <>
              <PreviewBody preview={preview.data} />
              <div className="border-t pt-4">
                <ReferenceFields
                  form={form}
                  required={referencesRequired}
                  missing={referencesMissing}
                  disabled={send.isPending}
                />
              </div>
            </>
          )}

          <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              disabled={send.isPending}
              onClick={() => onOpenChange(false)}
            >
              Zatvori
            </Button>
            <Button
              type="button"
              disabled={!canSend || send.isPending}
              variant={preview.data?.environment === 'PRODUCTION' ? 'destructive' : 'default'}
              onClick={() => void onSubmit()}
            >
              <Send className="size-4" aria-hidden />
              {send.isPending ? 'Slanje…' : 'Pošalji na SEF'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
