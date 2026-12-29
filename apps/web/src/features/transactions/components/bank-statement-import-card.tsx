'use client';

import { Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import type {
  BankStatementPreviewResult,
  BankStatementXmlImportRequest,
} from '@rental-admin/shared';

import { Button } from '@/components/ui/button';
import { useImportBankStatementXml } from '@/features/transactions/hooks/use-import-bank-statement-xml';
import { usePreviewBankStatementXml } from '@/features/transactions/hooks/use-preview-bank-statement-xml';
import { readStatementFile } from '@/features/transactions/lib/read-statement-file';
import { StatementFileError } from '@/features/transactions/lib/unicredit-statement';
import { BankStatementPreviewSheet } from '@/features/transactions/components/bank-statement-preview-sheet';

interface PendingImport {
  fileName: string;
  body: BankStatementXmlImportRequest;
  preview: BankStatementPreviewResult;
}

/** "Uvezi izvod": reads an XML or UniCredit PDF statement, previews it, imports what was confirmed. */
export function BankStatementImportButton() {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const [isReading, setIsReading] = useState(false);
  const previewMutation = usePreviewBankStatementXml();
  const importMutation = useImportBankStatementXml();
  const isPending = isReading || importMutation.isPending;

  const onFileChange = async (file: File | undefined) => {
    if (!file) {
      return;
    }

    setIsReading(true);
    try {
      const xml = await readStatementFile(file);
      const body: BankStatementXmlImportRequest = {
        xml,
        rememberMatchedAccounts: false,
        decisions: [],
      };
      const preview = await previewMutation.mutateAsync(body);
      setPendingImport({ fileName: file.name, body, preview });
    } catch (error) {
      // The preview mutation reports its own failures.
      if (error instanceof StatementFileError) {
        toast.error('Izvod nije pročitan.', { description: error.message });
      }
    } finally {
      setIsReading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const confirmImport = async () => {
    if (!pendingImport) return;

    try {
      await importMutation.mutateAsync(pendingImport.body);
      setPendingImport(null);
    } catch {
      // The import mutation reports failures and keeps the preview open.
    }
  };

  return (
    <>
      {/* No `accept`: UniCredit saves its PDF statements without an extension. */}
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        onChange={(event) => void onFileChange(event.target.files?.[0])}
      />
      <Button type="button" disabled={isPending} onClick={() => inputRef.current?.click()}>
        <Upload className="size-4" aria-hidden />
        {isReading ? 'Analiza izvoda…' : 'Uvezi izvod'}
      </Button>
      <BankStatementPreviewSheet
        fileName={pendingImport?.fileName ?? null}
        preview={pendingImport?.preview ?? null}
        isImporting={importMutation.isPending}
        decisions={pendingImport?.body.decisions ?? []}
        onOpenChange={(open) => {
          if (!open && !importMutation.isPending) setPendingImport(null);
        }}
        onDecisionChange={(decision) =>
          setPendingImport((current) => {
            if (!current) return current;
            const decisions = current.body.decisions.filter(
              (candidate) => candidate.rowId !== decision.rowId,
            );
            return {
              ...current,
              body: { ...current.body, decisions: [...decisions, decision] },
            };
          })
        }
        onConfirm={() => void confirmImport()}
      />
    </>
  );
}
