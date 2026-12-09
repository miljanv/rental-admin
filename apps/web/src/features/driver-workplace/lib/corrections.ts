import {
  FUEL_LOG_FUEL_TYPE_LABELS,
  TRIP_EXPENSE_PAYMENT_METHOD_LABELS,
  type DriverFuelEntryDto,
  type VehicleFaultDto,
} from '@rental-admin/shared';

import { formatDate, formatDateTimeSr, formatKilometers, formatMoney } from '@/lib/format';

/** One field the office changed: what the driver sent and what stands now. */
export interface Correction {
  label: string;
  from: string;
  to: string;
}

const litersFormatter = new Intl.NumberFormat('sr-Latn', { maximumFractionDigits: 2 });

export const formatLiters = (liters: number): string => `${litersFormatter.format(liters)} l`;

/** "Gotovina" or the name of the card, as the cards and the portal show it. */
export const fuelEntryPaymentLabel = (
  entry: Pick<DriverFuelEntryDto, 'paymentMethod' | 'paymentCard'>,
): string =>
  entry.paymentMethod === 'CASH'
    ? TRIP_EXPENSE_PAYMENT_METHOD_LABELS.CASH
    : (entry.paymentCard?.name ?? TRIP_EXPENSE_PAYMENT_METHOD_LABELS.COMPANY_CARD);

const changedOnly = (rows: Correction[]): Correction[] => rows.filter((row) => row.from !== row.to);

/** What the office changed on a free diesel entry; empty when it was never corrected. */
export const fuelEntryCorrections = (entry: DriverFuelEntryDto): Correction[] => {
  const original = entry.original;

  if (!original) {
    return [];
  }

  return changedOnly([
    { label: 'Vozač', from: original.driverName, to: entry.driver.name },
    { label: 'Vozilo', from: original.licensePlate, to: entry.vehicle.licensePlate },
    {
      label: 'Datum i vreme',
      from: formatDateTimeSr(original.fueledAt),
      to: formatDateTimeSr(entry.fueledAt),
    },
    {
      label: 'Stanje km',
      from: formatKilometers(original.odometerKm),
      to: formatKilometers(entry.odometerKm),
    },
    { label: 'Litara', from: formatLiters(original.liters), to: formatLiters(entry.liters) },
    { label: 'Iznos', from: formatMoney(original.amount), to: formatMoney(entry.amount) },
    {
      label: 'Gorivo',
      from: FUEL_LOG_FUEL_TYPE_LABELS[original.fuelType],
      to: FUEL_LOG_FUEL_TYPE_LABELS[entry.fuelType],
    },
    { label: 'Plaćeno', from: original.payment, to: fuelEntryPaymentLabel(entry) },
    { label: 'Napomena', from: original.note ?? '—', to: entry.note ?? '—' },
    {
      label: 'Račun',
      from: original.receiptName ?? 'bez računa',
      to: entry.file?.originalName ?? 'bez računa',
    },
  ]);
};

/** What the office changed on a fault report; empty when it was never corrected. */
export const faultCorrections = (fault: VehicleFaultDto): Correction[] => {
  const original = fault.original;

  if (!original) {
    return [];
  }

  return changedOnly([
    {
      label: 'Vozač',
      from: original.driverName ?? 'Nepoznat vozač',
      to: fault.driver?.name ?? 'Nepoznat vozač',
    },
    { label: 'Vozilo', from: original.licensePlate, to: fault.vehicle.licensePlate },
    { label: 'Datum', from: formatDate(original.reportedAt), to: formatDate(fault.reportedAt) },
    {
      label: 'Stanje km',
      from: formatKilometers(original.odometerKm),
      to: formatKilometers(fault.odometerKm),
    },
    { label: 'Opis', from: original.description, to: fault.description },
  ]);
};
