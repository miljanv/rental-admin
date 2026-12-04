import {
  TRANSPORT_PERMIT_WARNING_DAYS,
  type TransportPermitDto,
  type TransportPermitWriteInput,
} from '@rental-admin/shared';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days from `today` to `deadline`; negative once it has passed. */
export const daysUntil = (deadline: string, today: string): number =>
  Math.round(
    (new Date(`${deadline}T00:00:00.000Z`).getTime() -
      new Date(`${today}T00:00:00.000Z`).getTime()) /
      DAY_MS,
  );

/** "Još 12 dana", "Ističe danas", "Kasni 3 dana" — for permits still held. */
export const deadlineLabel = (deadline: string, today: string): string => {
  const days = daysUntil(deadline, today);

  if (days === 0) {
    return 'Ističe danas';
  }

  if (days < 0) {
    return `Kasni ${-days} ${-days === 1 ? 'dan' : 'dana'}`;
  }

  return `Još ${days} ${days === 1 ? 'dan' : 'dana'}`;
};

export type DeadlineTone = 'ok' | 'soon' | 'late';

export const deadlineTone = (deadline: string, today: string): DeadlineTone => {
  const days = daysUntil(deadline, today);

  if (days < 0) {
    return 'late';
  }

  return days <= TRANSPORT_PERMIT_WARNING_DAYS ? 'soon' : 'ok';
};

const DOMESTIC_COUNTRIES = new Set(['srbija', 'republika srbija', 'rs', 'srb', 'serbia']);

/** A trip abroad needs a permit; an empty or domestic country does not. */
export const tripNeedsPermit = (country: string | null | undefined): boolean => {
  const normalized = (country ?? '').trim().toLowerCase();

  return normalized.length > 0 && !DOMESTIC_COUNTRIES.has(normalized);
};

export const transportPermitFormValues = (
  permit?: TransportPermitDto,
): TransportPermitWriteInput => ({
  number: permit?.number ?? '',
  country: permit?.country ?? '',
  assignedAt: permit?.assignedAt ?? '',
  returnedAt: permit?.returnedAt ?? '',
  note: permit?.note ?? '',
});

/** "123/26 · Austrija" */
export const transportPermitLabel = (permit: { number: string; country: string | null }): string =>
  permit.country ? `${permit.number} · ${permit.country}` : permit.number;
