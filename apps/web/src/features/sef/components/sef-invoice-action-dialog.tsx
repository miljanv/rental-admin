'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  sefInvoiceCommentSchema,
  type SefInvoiceCommentRequest,
  type SefInvoiceDto,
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
import { useSefInvoiceAction, type SefInvoiceAction } from '@/features/sef/hooks/use-trip-sef';

interface SefInvoiceActionDialogProps {
  invoice: SefInvoiceDto;
  action: SefInvoiceAction | null;
  onClose: () => void;
}

const COPY: Record<SefInvoiceAction, { title: string; description: string; submit: string }> = {
  cancel: {
    title: 'Otkazati račun na SEF-u?',
    description:
      'Kupac još nije odgovorio, pa se račun otkazuje. Posle toga vožnja može da se ispravi i pošalje ponovo pod novim brojem.',
    submit: 'Otkaži račun',
  },
  storno: {
    title: 'Stornirati račun na SEF-u?',
    description:
      'Kupac je račun prihvatio, pa se on stornira. Storno se ne može poništiti. Posle toga na vožnji kliknite „Fakturiši ponovo“ za novu fakturu pod novim brojem.',
    submit: 'Storniraj račun',
  },
};

/** Cancel or storno with the reason SEF requires. */
export function SefInvoiceActionDialog({ invoice, action, onClose }: SefInvoiceActionDialogProps) {
  const mutation = useSefInvoiceAction();
  const form = useForm<SefInvoiceCommentRequest>({
    resolver: zodResolver(sefInvoiceCommentSchema),
    defaultValues: { comment: '' },
  });

  useEffect(() => {
    if (action) {
      form.reset({ comment: '' });
    }
  }, [action, form]);

  const copy = action ? COPY[action] : null;
  const onSubmit = form.handleSubmit(({ comment }) => {
    if (!action) {
      return;
    }

    mutation.mutate({ invoice, action, comment }, { onSuccess: onClose });
  });

  return (
    <Dialog
      open={action !== null}
      onOpenChange={(open) => !open && !mutation.isPending && onClose()}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{copy?.title}</DialogTitle>
          <DialogDescription>
            Račun {invoice.invoiceNumber}. {copy?.description}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="space-y-4 px-6 pb-6">
          <div className="space-y-1.5">
            <Label htmlFor="sef-action-comment">Razlog</Label>
            <Textarea
              id="sef-action-comment"
              rows={3}
              disabled={mutation.isPending}
              aria-invalid={Boolean(form.formState.errors.comment)}
              {...form.register('comment')}
            />
            {form.formState.errors.comment ? (
              <p className="text-destructive text-xs">{form.formState.errors.comment.message}</p>
            ) : (
              <p className="text-muted-foreground text-xs">Kupac vidi ovaj razlog na SEF-u.</p>
            )}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" disabled={mutation.isPending} onClick={onClose}>
              Odustani
            </Button>
            <Button type="submit" variant="destructive" disabled={mutation.isPending}>
              {mutation.isPending ? 'Šaljem…' : copy?.submit}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
