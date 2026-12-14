'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  SEF_ENVIRONMENT_LABELS,
  SEF_ENVIRONMENTS,
  sefSettingsWriteSchema,
  type SefSettingsDto,
  type SefSettingsWriteInput,
  type SefSettingsWriteRequest,
} from '@rental-admin/shared';
import { KeyRound, PlugZap, Trash2 } from 'lucide-react';
import { useEffect } from 'react';
import { Controller, useForm } from 'react-hook-form';

import { ErrorState } from '@/components/common/error-state';
import { Badge } from '@/components/ui/badge';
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
import { Skeleton } from '@/components/ui/skeleton';
import { useOrganizationUsage } from '@/features/auth/hooks/use-organization-usage';
import {
  useDeleteSefApiKey,
  useSefSettings,
  useTestSefConnection,
  useUpdateSefSettings,
} from '@/features/sef/hooks/use-sef-settings';
import { formatDateTime } from '@/lib/format';

const toFormValues = (settings: SefSettingsDto): SefSettingsWriteInput => ({
  environment: settings.environment,
  apiKey: '',
  bankAccount: settings.bankAccount ?? '',
  paymentDays: settings.paymentDays,
  invoiceSeries: settings.invoiceSeries ?? '',
});

function SefSettingsForm({ settings }: { settings: SefSettingsDto }) {
  const update = useUpdateSefSettings();
  const remove = useDeleteSefApiKey();
  const test = useTestSefConnection();
  const form = useForm<SefSettingsWriteInput, unknown, SefSettingsWriteRequest>({
    resolver: zodResolver(sefSettingsWriteSchema),
    defaultValues: toFormValues(settings),
  });
  const errors = form.formState.errors;
  const isPending = update.isPending || remove.isPending || test.isPending;

  useEffect(() => {
    form.reset(toFormValues(settings));
  }, [form, settings]);

  const onSubmit = form.handleSubmit((values) => {
    if (!values.apiKey && !settings.apiKeyConfigured) {
      form.setError('apiKey', { message: 'Unesite API ključ iz SEF-a.' });
      return;
    }

    update.mutate(values);
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <KeyRound className="text-muted-foreground size-4" aria-hidden />
        {settings.apiKeyConfigured ? (
          <>
            <span>API ključ je sačuvan</span>
            {settings.apiKeyHint ? (
              <Badge variant="outline" className="font-mono">
                {settings.apiKeyHint}
              </Badge>
            ) : (
              <Badge variant="destructive">ne može da se pročita, unesite ga ponovo</Badge>
            )}
            {settings.apiKeyUpdatedAt ? (
              <span className="text-muted-foreground">
                · {formatDateTime(settings.apiKeyUpdatedAt)}
              </span>
            ) : null}
          </>
        ) : (
          <span className="text-muted-foreground">API ključ još nije unet.</span>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Controller
          control={form.control}
          name="environment"
          render={({ field }) => (
            <div className="space-y-1.5">
              <Label htmlFor="sef-environment">Okruženje</Label>
              <Select value={field.value} onValueChange={field.onChange} disabled={isPending}>
                <SelectTrigger id="sef-environment" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SEF_ENVIRONMENTS.map((environment) => (
                    <SelectItem key={environment} value={environment}>
                      {SEF_ENVIRONMENT_LABELS[environment]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-muted-foreground text-xs">
                Ključ iz demo SEF-a ne radi na produkciji i obrnuto.
              </p>
            </div>
          )}
        />

        <div className="space-y-1.5">
          <Label htmlFor="sef-api-key">
            {settings.apiKeyConfigured ? 'Novi API ključ' : 'API ključ'}
          </Label>
          <Input
            id="sef-api-key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder={settings.apiKeyConfigured ? 'Ostavite prazno da zadržite sačuvani' : ''}
            disabled={isPending}
            aria-invalid={Boolean(errors.apiKey)}
            {...form.register('apiKey')}
          />
          {errors.apiKey ? (
            <p className="text-destructive text-xs">{errors.apiKey.message}</p>
          ) : (
            <p className="text-muted-foreground text-xs">
              SEF → Podešavanja → API upravljanje. Ključ se čuva šifrovan i više se ne prikazuje.
            </p>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="sef-bank-account">Tekući račun za uplatu</Label>
          <Input
            id="sef-bank-account"
            autoComplete="off"
            inputMode="numeric"
            placeholder="160-0000000123456-78"
            disabled={isPending}
            aria-invalid={Boolean(errors.bankAccount)}
            {...form.register('bankAccount')}
          />
          {errors.bankAccount ? (
            <p className="text-destructive text-xs">{errors.bankAccount.message}</p>
          ) : (
            <p className="text-muted-foreground text-xs">Ispisuje se na računu koji ide na SEF.</p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sef-payment-days">Rok plaćanja (dana)</Label>
          <Input
            id="sef-payment-days"
            type="number"
            min={0}
            max={365}
            inputMode="numeric"
            disabled={isPending}
            aria-invalid={Boolean(errors.paymentDays)}
            {...form.register('paymentDays')}
          />
          {errors.paymentDays ? (
            <p className="text-destructive text-xs">{errors.paymentDays.message}</p>
          ) : (
            <p className="text-muted-foreground text-xs">
              Datum dospeća = dan slanja na SEF + ovaj broj dana. Isti rok važi za fakture vožnji
              kojima rok nije upisan ručno.
            </p>
          )}
        </div>
      </div>

      <div className="space-y-1.5 sm:max-w-[calc(50%-0.5rem)]">
        <Label htmlFor="sef-invoice-series">Serija računa</Label>
        <Input
          id="sef-invoice-series"
          autoComplete="off"
          placeholder="RN002"
          disabled={isPending}
          aria-invalid={Boolean(errors.invoiceSeries)}
          {...form.register('invoiceSeries')}
        />
        {errors.invoiceSeries ? (
          <p className="text-destructive text-xs">{errors.invoiceSeries.message}</p>
        ) : (
          <p className="text-muted-foreground text-xs">
            Sa serijom RN002 računi dobijaju brojeve 26-RN002000424, redom, od 1 svake godine.
            Aplikacija nastavlja od najvećeg broja te serije upisanog kao RN broj vožnje. Prazno:
            brojevi RC-GGGG-NNNN.
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={isPending}>
          {update.isPending ? 'Čuvanje…' : 'Sačuvaj'}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={isPending || !settings.apiKeyConfigured || form.formState.isDirty}
          title={form.formState.isDirty ? 'Prvo sačuvajte izmene.' : undefined}
          onClick={() => test.mutate()}
        >
          <PlugZap className="size-4" aria-hidden />
          {test.isPending ? 'Proveravam…' : 'Proveri vezu'}
        </Button>
        {settings.apiKeyConfigured ? (
          <Button
            type="button"
            variant="ghost"
            disabled={isPending}
            onClick={() => remove.mutate()}
          >
            <Trash2 className="size-4" aria-hidden />
            Ukloni ključ
          </Button>
        ) : null}
      </div>
    </form>
  );
}

/**
 * SEF (Sistem e-faktura) connection of the firm. Shown only when the superadmin has switched the
 * paid SEF option on; each firm enters its own API key.
 */
export function SefSettingsCard() {
  const usage = useOrganizationUsage();
  const enabled = Boolean(usage.data?.features.sef);
  const query = useSefSettings(enabled);

  if (!enabled) {
    return null;
  }

  return (
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle>SEF (Sistem e-faktura)</CardTitle>
        <CardDescription>
          API ključ vaše firme sa portala efaktura.mfin.gov.rs. Bez njega aplikacija ne može da
          šalje račune na SEF.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {query.isError ? (
          <ErrorState
            error={query.error}
            title="SEF podešavanja nisu učitana"
            retryLabel="Pokušaj ponovo"
            retryingLabel="Učitavanje…"
            onRetry={() => void query.refetch()}
            isRetrying={query.isFetching}
          />
        ) : !query.data ? (
          <div className="space-y-4">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : (
          <SefSettingsForm settings={query.data} />
        )}
      </CardContent>
    </Card>
  );
}
