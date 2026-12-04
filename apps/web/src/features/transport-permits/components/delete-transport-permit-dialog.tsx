'use client';

import type { TransportPermitDto } from '@rental-admin/shared';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useDeleteTransportPermit } from '@/features/transport-permits/hooks/use-transport-permits';

export function DeleteTransportPermitDialog({
  permit,
  onOpenChange,
}: {
  permit: TransportPermitDto | null;
  onOpenChange: (isOpen: boolean) => void;
}) {
  const mutation = useDeleteTransportPermit();

  const confirm = async () => {
    if (!permit) {
      return;
    }

    try {
      await mutation.mutateAsync(permit.id);
      onOpenChange(false);
    } catch {
      // The mutation shows a toast.
    }
  };

  return (
    <AlertDialog open={permit !== null} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Obrisati dozvolu {permit?.number}?</AlertDialogTitle>
          <AlertDialogDescription>
            Brišite samo pogrešno unetu dozvolu. Vraćenu dozvolu razdužite, da ostane u istoriji.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={mutation.isPending}>Otkaži</AlertDialogCancel>
          <AlertDialogAction
            onClick={(event) => {
              event.preventDefault();
              void confirm();
            }}
            disabled={mutation.isPending}
          >
            {mutation.isPending ? 'Brisanje…' : 'Obriši'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
