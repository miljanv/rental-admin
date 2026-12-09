'use client';

import { ExternalLink, FileText } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useFilePreviewUrl } from '@/features/files/hooks/use-file-preview-url';

const isImageName = (name: string): boolean => /\.(jpe?g|png|webp|gif)$/i.test(name);

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-muted/40 flex h-64 items-center justify-center overflow-hidden rounded-lg border">
      {children}
    </div>
  );
}

/** A photo the user just picked, shown before it is uploaded. */
function SelectedFilePreview({ file }: { file: File }) {
  const url = useMemo(() => URL.createObjectURL(file), [file]);

  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  if (!file.type.startsWith('image/')) {
    return null;
  }

  return (
    <Frame>
      {/* eslint-disable-next-line @next/next/no-img-element -- local object URL, not a remote image */}
      <img src={url} alt="Nova slika" className="max-h-full max-w-full object-contain" />
    </Frame>
  );
}

/** The receipt or fault photo already attached to the entry, from a short-lived presigned URL. */
function AttachedFilePreview({ file }: { file: { id: string; originalName: string } }) {
  const preview = useFilePreviewUrl(file.id);
  const [broken, setBroken] = useState(false);
  const url = preview.data?.previewUrl ?? null;
  const showImage = isImageName(file.originalName) && !broken;

  return (
    <div className="space-y-2">
      {showImage ? (
        <Frame>
          {url ? (
            // eslint-disable-next-line @next/next/no-img-element -- private S3 object via presigned GET
            <img
              src={url}
              alt={file.originalName}
              className="max-h-full max-w-full object-contain"
              onError={() => setBroken(true)}
            />
          ) : preview.isError ? (
            <p className="text-muted-foreground text-sm">Slika nije učitana.</p>
          ) : (
            <Skeleton className="size-full" />
          )}
        </Frame>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {!showImage ? <FileText className="text-muted-foreground size-4" aria-hidden /> : null}
        <span className="text-muted-foreground min-w-0 flex-1 truncate text-xs">
          {file.originalName}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!url}
          onClick={() => {
            if (url) {
              window.open(url, '_blank', 'noopener,noreferrer');
            }
          }}
        >
          <ExternalLink className="size-4" aria-hidden />
          Otvori u novom tabu
        </Button>
      </div>
    </div>
  );
}

/** Shows the newly picked photo, or else the one already attached. */
export function ScanPreview({
  file,
  selectedFile,
}: {
  file: { id: string; originalName: string } | null;
  selectedFile: File | null;
}) {
  if (selectedFile) {
    return <SelectedFilePreview file={selectedFile} />;
  }

  return file ? <AttachedFilePreview file={file} /> : null;
}
