'use client';

import type { TripDto } from '@rental-admin/shared';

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

interface ReissueInvoiceDialogProps {
  trip: TripDto;
  open: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onConfirm: () => void;
}

/** Says what "Fakturiši ponovo" does before the invoice form opens; nothing is saved here. */
export function ReissueInvoiceDialog({
  trip,
  open,
  onOpenChange,
  onConfirm,
}: ReissueInvoiceDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Ponovo fakturisati?</AlertDialogTitle>
          <AlertDialogDescription>
            {trip.invoiceGroupId
              ? 'Pravi se nova faktura za ceo mesec ove serije, umesto stornirane.'
              : 'Pravi se nova faktura za ovu vožnju, umesto stornirane.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ul className="text-muted-foreground list-disc space-y-1.5 pl-5 text-sm">
          <li>Stornirana faktura ostaje na SEF-u i u istoriji, zajedno sa izjavom o PDV-u.</li>
          <li>Nova faktura dobija nov broj i ponovo ulazi u dug kupca, prihod i PDV.</li>
          <li>Vožnje ostaju iste, ne pravite novu vožnju ni seriju.</li>
          <li>
            Na SEF se ništa ne šalje samo. Kad sačuvate fakturu, proverite je i kliknite „Pošalji
            novi račun“.
          </li>
        </ul>
        <AlertDialogFooter>
          <AlertDialogCancel>Odustani</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>Nastavi na fakturu</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
