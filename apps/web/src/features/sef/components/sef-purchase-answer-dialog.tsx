'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  sefPurchaseInvoiceAnswerSchema,
  type SefPurchaseInvoiceAnswerInput,
  type SefPurchaseInvoiceAnswerRequest,
  type SefPurchaseInvoiceDto,
} from '@rental-admin/shared';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useAnswerSefPurchaseInvoice } from '@/features/sef/hooks/use-sef-purchase-invoices';
import { formatMoney } from '@/lib/format';

export interface SefPurchaseAnswer {
  invoice: SefPurchaseInvoiceDto;
  accepted: boolean;
}

interface SefPurchaseAnswerDialogProps {
  answer: SefPurchaseAnswer | null;
  onClose: () => void;
}

/** Accept (optional note) or reject (reason required) an incoming invoice on SEF. */
export function SefPurchaseAnswerDialog({ answer, onClose }: SefPurchaseAnswerDialogProps) {
  const mutation = useAnswerSefPurchaseInvoice();
  const form = useForm<SefPurchaseInvoiceAnswerInput, unknown, SefPurchaseInvoiceAnswerRequest>({
    resolver: zodResolver(sefPurchaseInvoiceAnswerSchema),
    defaultValues: { accepted: true, comment: '' },
  });

  useEffect(() => {
    if (answer) {
      form.reset({ accepted: answer.accepted, comment: '' });
    }
  }, [answer, form]);

  const onSubmit = form.handleSubmit((body) => {
    if (!answer) {
      return;
    }

    mutation.mutate({ invoiceId: answer.invoice.id, body }, { onSuccess: onClose });
  });

  const accepted = answer?.accepted ?? true;
  const error = form.formState.errors.comment?.message;

  return (
    <Dialog
      open={answer !== null}
      onOpenChange={(open) => !open && !mutation.isPending && onClose()}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{accepted ? 'Prihvatiti račun?' : 'Odbiti račun?'}</DialogTitle>
          <DialogDescription>
            {answer
              ? `${answer.invoice.supplierName}, račun ${answer.invoice.documentNumber}, ${formatMoney(answer.invoice.grossAmount)}.`
              : null}{' '}
            {accepted
              ? 'Prihvatanje se ne može povući na SEF-u.'
              : 'Dobavljač vidi razlog i može da pošalje ispravljen račun.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="space-y-4 px-6 pb-6">
          <div className="space-y-1.5">
            <Label htmlFor="sef-purchase-comment">
              {accepted ? 'Napomena (opciono)' : 'Razlog odbijanja'}
            </Label>
            <Textarea
              id="sef-purchase-comment"
              rows={3}
              disabled={mutation.isPending}
              aria-invalid={Boolean(error)}
              {...form.register('comment')}
            />
            {error ? <p className="text-destructive text-xs">{error}</p> : null}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" disabled={mutation.isPending} onClick={onClose}>
              Odustani
            </Button>
            <Button
              type="submit"
              variant={accepted ? 'default' : 'destructive'}
              disabled={mutation.isPending}
            >
              {mutation.isPending ? 'Šaljem…' : accepted ? 'Prihvati račun' : 'Odbij račun'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
