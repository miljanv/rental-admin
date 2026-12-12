'use client';

import { Check, Copy, Landmark } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';

interface BankAccountsLineProps {
  accounts: ReadonlyArray<{ id: string; accountNumber: string }>;
  /** Where to add one, shown when there is none. */
  emptyHint?: string;
}

/** The party's bank accounts, each one copyable for a payment order. */
export function BankAccountsLine({ accounts, emptyHint }: BankAccountsLineProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const copy = async (id: string, accountNumber: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(accountNumber);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((current) => (current === id ? null : current)), 2000);
    } catch {
      toast.error('Račun nije kopiran. Označite ga i kopirajte ručno.');
    }
  };

  return (
    <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span className="flex items-center gap-1.5">
        <Landmark className="size-4" aria-hidden />
        {accounts.length > 1 ? 'Tekući računi:' : 'Tekući račun:'}
      </span>
      {accounts.length === 0 ? (
        <span>{emptyHint ?? 'nije upisan'}</span>
      ) : (
        accounts.map((account) => (
          <span key={account.id} className="text-foreground flex items-center gap-0.5">
            <span className="font-mono tabular-nums">{account.accountNumber}</span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7"
              aria-label={`Kopiraj račun ${account.accountNumber}`}
              onClick={() => void copy(account.id, account.accountNumber)}
            >
              {copiedId === account.id ? (
                <Check className="size-3.5" aria-hidden />
              ) : (
                <Copy className="size-3.5" aria-hidden />
              )}
            </Button>
          </span>
        ))
      )}
    </div>
  );
}
