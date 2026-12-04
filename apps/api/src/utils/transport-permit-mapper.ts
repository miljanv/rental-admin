import {
  transportPermitDeadline,
  transportPermitState,
  type TransportPermitDto,
  type TripTransportPermitDto,
} from '@rental-admin/shared';

export interface TransportPermitRecord {
  id: string;
  number: string;
  country: string | null;
  assignedAt: Date;
  returnedAt: Date | null;
  tripId: string | null;
  note: string | null;
  createdAt: Date;
  updatedAt: Date;
  trip: {
    id: string;
    departureDate: Date;
    origin: string;
    destination: string;
    country: string | null;
  } | null;
}

const toIsoDate = (value: Date): string => value.toISOString().slice(0, 10);

/** Today's date in Serbia, where the ministry deadline is counted. */
export const permitToday = (now: Date = new Date()): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Belgrade' }).format(now);

export const toTransportPermitDto = (
  record: TransportPermitRecord,
  today: string = permitToday(),
): TransportPermitDto => {
  const assignedAt = toIsoDate(record.assignedAt);
  const returnedAt = record.returnedAt ? toIsoDate(record.returnedAt) : null;

  return {
    id: record.id,
    number: record.number,
    country: record.country,
    assignedAt,
    deadline: transportPermitDeadline(assignedAt),
    returnedAt,
    note: record.note,
    tripId: record.tripId,
    trip: record.trip
      ? {
          id: record.trip.id,
          departureDate: toIsoDate(record.trip.departureDate),
          origin: record.trip.origin,
          destination: record.trip.destination,
          country: record.trip.country,
        }
      : null,
    state: transportPermitState({ assignedAt, returnedAt, tripId: record.tripId }, today),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
};

export const toTripTransportPermitDto = (record: {
  id: string;
  number: string;
  country: string | null;
  assignedAt: Date;
}): TripTransportPermitDto => ({
  id: record.id,
  number: record.number,
  country: record.country,
  deadline: transportPermitDeadline(toIsoDate(record.assignedAt)),
});
