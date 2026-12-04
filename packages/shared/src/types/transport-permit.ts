/** A permit has to be used or handed back to the ministry within this many months of assignment. */
export const TRANSPORT_PERMIT_VALID_MONTHS = 3;

/** Within this many days of the deadline a permit still not returned is flagged. */
export const TRANSPORT_PERMIT_WARNING_DAYS = 14;

export const TRANSPORT_PERMIT_STATES = ['AVAILABLE', 'USED', 'OVERDUE', 'RETURNED'] as const;
export type TransportPermitState = (typeof TRANSPORT_PERMIT_STATES)[number];

export const TRANSPORT_PERMIT_STATE_LABELS: Record<TransportPermitState, string> = {
  AVAILABLE: 'Slobodna',
  USED: 'Iskorišćena',
  OVERDUE: 'Rok istekao',
  RETURNED: 'Razdužena',
};

export const TRANSPORT_PERMIT_SCOPES = ['active', 'history', 'all'] as const;
export type TransportPermitScope = (typeof TRANSPORT_PERMIT_SCOPES)[number];

export interface TransportPermitTripDto {
  id: string;
  departureDate: string;
  origin: string;
  destination: string;
  country: string | null;
}

export interface TransportPermitDto {
  id: string;
  number: string;
  country: string | null;
  /** Datum zaduženja kod ministarstva. */
  assignedAt: string;
  /** Last day to use or return it: assignment + 3 months. */
  deadline: string;
  /** Datum razduženja; null while the company still holds it. */
  returnedAt: string | null;
  note: string | null;
  tripId: string | null;
  trip: TransportPermitTripDto | null;
  state: TransportPermitState;
  createdAt: string;
  updatedAt: string;
}

export interface TripTransportPermitDto {
  id: string;
  number: string;
  country: string | null;
  deadline: string;
}

export interface DeleteTransportPermitResult {
  id: string;
  deleted: true;
}

const pad = (value: number): string => String(value).padStart(2, '0');

/**
 * Assignment date plus three calendar months ("2026-01-15" → "2026-04-15"). A day the target
 * month does not have falls back to its last day ("2026-11-30" → "2027-02-28").
 */
export const transportPermitDeadline = (assignedAt: string): string => {
  const [year, month, day] = assignedAt.split('-').map(Number) as [number, number, number];
  const monthIndex = month - 1 + TRANSPORT_PERMIT_VALID_MONTHS;
  const targetYear = year + Math.floor(monthIndex / 12);
  const targetMonth = (monthIndex % 12) + 1;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();

  return `${targetYear}-${pad(targetMonth)}-${pad(Math.min(day, lastDay))}`;
};

/** Where a permit stands on `today` (ISO date). Returned wins, then a passed deadline. */
export const transportPermitState = (
  permit: { assignedAt: string; returnedAt: string | null; tripId: string | null },
  today: string,
): TransportPermitState => {
  if (permit.returnedAt) {
    return 'RETURNED';
  }

  if (today > transportPermitDeadline(permit.assignedAt)) {
    return 'OVERDUE';
  }

  return permit.tripId ? 'USED' : 'AVAILABLE';
};
