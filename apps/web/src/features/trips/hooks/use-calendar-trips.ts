'use client';

import type { TripDto } from '@rental-admin/shared';
import { useQuery } from '@tanstack/react-query';

import { fetchTrips } from '@/features/trips/api/trips-api';
import { queryKeys, type TripListQueryParams } from '@/lib/query-keys';

/** The API serves at most 100 trips a page; a busy month is read page by page. */
const PAGE_SIZE = 100;
/** Safety stop: 20 pages = 2,000 trips in one calendar view. */
const MAX_PAGES = 20;

export type CalendarTripsParams = Pick<TripListQueryParams, 'from' | 'to' | 'status'>;

/** Every trip departing in the calendar's period, not only the first page. */
export const useCalendarTrips = (params: CalendarTripsParams) =>
  useQuery({
    queryKey: queryKeys.trips.calendar(params),
    queryFn: async ({ signal }): Promise<TripDto[]> => {
      const trips: TripDto[] = [];

      for (let page = 1; page <= MAX_PAGES; page += 1) {
        const result = await fetchTrips(
          { ...params, page, limit: PAGE_SIZE, sortBy: 'departureDate', sortOrder: 'asc' },
          signal,
        );
        trips.push(...result.trips);

        if (page >= result.pagination.totalPages) {
          break;
        }
      }

      return trips;
    },
    placeholderData: (previous) => previous,
  });
