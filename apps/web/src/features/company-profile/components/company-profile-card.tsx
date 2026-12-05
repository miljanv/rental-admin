'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  COMPANY_PROFILE_FIELD_LABELS,
  COMPANY_STAMP_MIME_TYPES,
  companyProfileWriteSchema,
  isCompanyStampMimeType,
  missingCompanyProfileFields,
  type CompanyProfileDto,
  type CompanyProfileWriteInput,
  type CompanyProfileWriteRequest,
} from '@rental-admin/shared';
import { AlertTriangle, Stamp, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';

import { ErrorState } from '@/components/common/error-state';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import {
  useCompanyProfile,
  useCompanyStampPreview,
  useUpdateCompanyProfile,
} from '@/features/company-profile/hooks/use-company-profile';
import { useScanSelection } from '@/features/vehicles/hooks/use-scan-selection';
import { useUploadVehicleScan } from '@/features/vehicles/hooks/use-upload-vehicle-scan';

type TextField = Exclude<keyof CompanyProfileWriteRequest, 'stampFileId'>;

const FIELDS: {
  name: TextField;
  label: string;
  hint?: string;
  required?: boolean;
  wide?: boolean;
  inputMode?: 'numeric' | 'tel' | 'email';
}[] = [
  {
    name: 'legalName',
    label: 'Naziv firme',
    hint: 'Kako se ispisuje na dokumentima, npr. PREVOZ DOO.',
    required: true,
  },
  {
    name: 'fullLegalName',
    label: 'Pun poslovni naziv (APR)',
    hint: 'Za Obrazac M-A. Ako je prazno, koristi se naziv firme.',
  },
  { name: 'address', label: 'Ulica i broj', required: true, wide: true },
  { name: 'postalCode', label: 'Poštanski broj', required: true, inputMode: 'numeric' },
  { name: 'city', label: 'Mesto', required: true },
  { name: 'municipality', label: 'Opština', hint: 'Ako je prazno, koristi se mesto.' },
  { name: 'activity', label: 'Delatnost', hint: 'Npr. Prevoz putnika.' },
  { name: 'taxId', label: 'PIB', required: true, inputMode: 'numeric' },
  { name: 'registrationNumber', label: 'Matični broj', required: true, inputMode: 'numeric' },
  { name: 'phone', label: 'Telefon', inputMode: 'tel' },
  { name: 'email', label: 'E-mail', inputMode: 'email' },
  { name: 'directorName', label: 'Direktor (ime i prezime)', required: true },
  { name: 'directorTitle', label: 'Funkcija', hint: 'Ako je prazno, piše „direktor“.' },
];

const STAMP_ACCEPT = COMPANY_STAMP_MIME_TYPES.join(',');

const toFormValues = (profile: CompanyProfileDto): CompanyProfileWriteInput => ({
  legalName: profile.legalName ?? '',
  fullLegalName: profile.fullLegalName ?? '',
  address: profile.address ?? '',
  postalCode: profile.postalCode ?? '',
  city: profile.city ?? '',
  municipality: profile.municipality ?? '',
  taxId: profile.taxId ?? '',
  registrationNumber: profile.registrationNumber ?? '',
  phone: profile.phone ?? '',
  email: profile.email ?? '',
  directorName: profile.directorName ?? '',
  directorTitle: profile.directorTitle ?? '',
  activity: profile.activity ?? '',
  stampFileId: profile.stamp?.id ?? null,
});

/** Shows the chosen file before upload, or the stored stamp through a short-lived URL. */
function StampPreview({ file, storedFileId }: { file: File | null; storedFileId: string | null }) {
  const stored = useCompanyStampPreview(file ? null : storedFileId);
  const localUrl = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);

  useEffect(
    () => () => {
      if (localUrl) URL.revokeObjectURL(localUrl);
    },
    [localUrl],
  );

  const src = localUrl ?? stored.data ?? null;

  return (
    <div className="bg-muted/40 flex size-36 shrink-0 items-center justify-center overflow-hidden rounded-lg border">
      {src ? (
        // Private bucket: a presigned or local object URL, so next/image is not used.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="Pečat firme" className="max-h-full max-w-full object-contain p-2" />
      ) : storedFileId && stored.isPending ? (
        <Skeleton className="size-full" />
      ) : (
        <Stamp className="text-muted-foreground size-8" aria-hidden />
      )}
    </div>
  );
}

function CompanyProfileForm({ profile }: { profile: CompanyProfileDto }) {
  const mutation = useUpdateCompanyProfile();
  const stampUpload = useUploadVehicleScan();
  const { selectedFile, fileError, selectFile, clearFile } = useScanSelection();
  const [stampError, setStampError] = useState<string | null>(null);
  const form = useForm<CompanyProfileWriteInput, unknown, CompanyProfileWriteRequest>({
    resolver: zodResolver(companyProfileWriteSchema),
    defaultValues: toFormValues(profile),
  });
  const errors = form.formState.errors;
  const stampFileId = useWatch({ control: form.control, name: 'stampFileId' }) ?? null;
  const isPending = mutation.isPending || stampUpload.isUploading;
  const missing = missingCompanyProfileFields(profile);

  useEffect(() => {
    form.reset(toFormValues(profile));
  }, [form, profile]);

  const chooseStamp = (file: File | undefined) => {
    if (file && !isCompanyStampMimeType(file.type)) {
      setStampError('Pečat mora biti PNG ili JPG slika.');
      return;
    }

    setStampError(null);
    selectFile(file);
  };

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      let nextStampId = values.stampFileId;

      if (selectedFile) {
        nextStampId = (await stampUpload.upload(selectedFile)).id;
      }

      await mutation.mutateAsync({ ...values, stampFileId: nextStampId });
      clearFile();
    } catch {
      // Upload and save failures are reported as toasts.
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6">
      {missing.length > 0 ? (
        <div className="flex gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
          <p>
            Ugovori, računi, M-A i ostali dokumenti ne mogu se generisati dok ne unesete:{' '}
            <span className="font-medium">
              {missing.map((field) => COMPANY_PROFILE_FIELD_LABELS[field]).join(', ')}
            </span>
            .
          </p>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        {FIELDS.map((field) => (
          <div
            key={field.name}
            className={field.wide ? 'space-y-1.5 sm:col-span-2' : 'space-y-1.5'}
          >
            <Label htmlFor={`company-${field.name}`}>
              {field.label}
              {field.required ? <span className="text-destructive">*</span> : null}
            </Label>
            <Input
              id={`company-${field.name}`}
              autoComplete="off"
              inputMode={field.inputMode}
              disabled={isPending}
              aria-invalid={Boolean(errors[field.name])}
              {...form.register(field.name)}
            />
            {errors[field.name] ? (
              <p className="text-destructive text-xs">{errors[field.name]?.message}</p>
            ) : field.hint ? (
              <p className="text-muted-foreground text-xs">{field.hint}</p>
            ) : null}
          </div>
        ))}
      </div>

      <div className="space-y-2">
        <Label htmlFor="company-stamp">Pečat</Label>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <StampPreview file={selectedFile} storedFileId={stampFileId} />
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-muted-foreground text-sm">
              Slika pečata (PNG ili JPG, najbolje sa providnom pozadinom) ide na ugovore, račune i
              AETR potvrde. Bez pečata dokumenti se generišu bez njega.
            </p>
            <Input
              id="company-stamp"
              type="file"
              accept={STAMP_ACCEPT}
              disabled={isPending}
              onChange={(event) => {
                chooseStamp(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
            {selectedFile ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={clearFile}
                disabled={isPending}
              >
                <X className="size-4" aria-hidden />
                Odustani od nove slike
              </Button>
            ) : stampFileId ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isPending}
                onClick={() => form.setValue('stampFileId', null, { shouldDirty: true })}
              >
                <X className="size-4" aria-hidden />
                Ukloni pečat
              </Button>
            ) : null}
            {stampError || fileError ? (
              <p className="text-destructive text-xs">{stampError ?? fileError}</p>
            ) : null}
            {stampUpload.isUploading ? <Progress value={stampUpload.progress} /> : null}
          </div>
        </div>
      </div>

      <div className="flex justify-end">
        <Button type="submit" disabled={isPending}>
          {isPending ? 'Čuvanje…' : 'Sačuvaj podatke firme'}
        </Button>
      </div>
    </form>
  );
}

/** Podaci firme: the identity and stamp every generated document of this firm uses. */
export function CompanyProfileCard() {
  const query = useCompanyProfile();

  return (
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle>Podaci firme</CardTitle>
        <CardDescription>
          Ispisuju se na ugovorima, računima, Obrascu M-A, AETR potvrdama i putnim nalozima.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {query.isError ? (
          <ErrorState
            error={query.error}
            title="Podaci firme nisu učitani"
            retryLabel="Pokušaj ponovo"
            retryingLabel="Učitavanje…"
            onRetry={() => void query.refetch()}
            isRetrying={query.isFetching}
          />
        ) : !query.data ? (
          <div className="space-y-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-36 w-36" />
          </div>
        ) : (
          <CompanyProfileForm profile={query.data} />
        )}
      </CardContent>
    </Card>
  );
}
