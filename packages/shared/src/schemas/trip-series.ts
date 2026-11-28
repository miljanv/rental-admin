import { z } from 'zod';

import { MAX_TRIP_DRIVERS, MAX_TRIP_VEHICLES, TRIP_SERIES_FREQUENCIES } from '../types/trip';
import { driverIdSchema, isoDateSchema } from './driver';
import { optionalPaymentMethodSchema } from './transaction';
import {
  optionalId,
  optionalNonNegative,
  optionalPositiveInt,
  optionalText,
  refineClientRequired,
  refinePickupAddress,
  requiredText,
  tripAssignmentShape,
  tripStatusSchema,
} from './trip';
import { vehicleIdSchema } from './vehicle';

export const tripSeriesFrequencySchema = z.enum(TRIP_SERIES_FREQUENCIES);

export const tripSeriesIdSchema = z.string().trim().min(1, 'Serija je obavezna.').max(64);

export const tripSeriesIdParamsSchema = z.object({ id: tripSeriesIdSchema });

export type TripSeriesIdParams = z.infer<typeof tripSeriesIdParamsSchema>;

const weekdaySchema = z.number().int().min(0).max(6);

/** A date range within the series that generation skips — e.g. collective annual leave. */
const tripSeriesPauseSchema = z.object({
  startDate: isoDateSchema,
  endDate: isoDateSchema,
  reason: optionalText(200),
});

/**
 * Creates a TripSeries and generates one Trip (with the same vehicles/drivers)
 * per matching day in [startDate, endDate]. Rotation across instances isn't a
 * generation-time concept — assign the same set here, then adjust individual
 * instances afterward (or use the bulk-update endpoint from a given date).
 */
export const generateTripSeriesSchema = z
  .object({
    name: optionalText(200),
    frequency: tripSeriesFrequencySchema,
    daysOfWeek: z.array(weekdaySchema).max(7).default([]),
    startDate: isoDateSchema,
    endDate: isoDateSchema,
    // Assigned per invoiced trip afterward — left blank, every generated
    // instance is created without one.
    referenceNumber: optionalText(60),
    origin: requiredText('Polazište', 150),
    destination: requiredText('Odredište', 150),
    country: optionalText(80),
    passengerCount: optionalPositiveInt('Broj putnika', 500),
    partnerId: optionalId,
    clientName: optionalText(200),
    notes: optionalText(2000),
    ...tripAssignmentShape,
    price: optionalNonNegative('Cena', 100_000_000_000),
    paymentMethod: optionalPaymentMethodSchema,
    status: tripStatusSchema.default('PLANNED'),
    contractId: optionalId,
    vehicleCount: z.preprocess((value) => {
      if (value === '' || value === undefined || value === null) {
        return 1;
      }

      if (typeof value === 'number' && Number.isNaN(value)) {
        return 1;
      }

      return value;
    }, z.number().int().min(1).max(MAX_TRIP_VEHICLES)),
    vehicleIds: z
      .array(vehicleIdSchema)
      .max(MAX_TRIP_VEHICLES, `Najviše ${MAX_TRIP_VEHICLES} vozila po vožnji.`)
      .default([]),
    driverIds: z
      .array(driverIdSchema)
      .max(MAX_TRIP_DRIVERS, `Najviše ${MAX_TRIP_DRIVERS} vozača po vožnji.`)
      .default([]),
    // Days generation should skip within [startDate, endDate] — e.g. the
    // collective annual leave in an otherwise-daily series.
    pauses: z.array(tripSeriesPauseSchema).max(20, 'Najviše 20 pauza.').default([]),
  })
  .superRefine((value, ctx) => {
    refineClientRequired(value, ctx);
    refinePickupAddress(value, ctx);

    if (value.endDate < value.startDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['endDate'],
        message: 'Datum završetka ne može biti pre datuma početka.',
      });
    }

    if (value.frequency === 'WEEKLY' && value.daysOfWeek.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['daysOfWeek'],
        message: 'Izaberite bar jedan dan u nedelji.',
      });
    }

    value.pauses.forEach((pause, index) => {
      if (pause.startDate < value.startDate || pause.startDate > value.endDate) {
        ctx.addIssue({
          code: 'custom',
          path: ['pauses', index, 'startDate'],
          message: 'Pauza mora biti u periodu serije.',
        });
      }

      if (pause.endDate < pause.startDate) {
        ctx.addIssue({
          code: 'custom',
          path: ['pauses', index, 'endDate'],
          message: 'Kraj pauze ne može biti pre početka pauze.',
        });
      } else if (pause.endDate > value.endDate) {
        ctx.addIssue({
          code: 'custom',
          path: ['pauses', index, 'endDate'],
          message: 'Pauza mora biti u periodu serije.',
        });
      }
    });
  })
  .transform((value) => ({
    ...value,
    vehicleCount: Math.max(value.vehicleCount, value.vehicleIds.length, 1),
  }));

export type GenerateTripSeriesInput = z.input<typeof generateTripSeriesSchema>;
export type GenerateTripSeriesRequest = z.output<typeof generateTripSeriesSchema>;

/**
 * Applied to every trip in the series with `departureDate >= fromDate`,
 * overwriting the listed fields unconditionally — a field left out of the
 * payload is left untouched on those trips.
 */
export const bulkUpdateTripSeriesSchema = z
  .object({
    fromDate: isoDateSchema,
    vehicleIds: z
      .array(vehicleIdSchema)
      .max(MAX_TRIP_VEHICLES, `Najviše ${MAX_TRIP_VEHICLES} vozila po vožnji.`)
      .optional(),
    vehicleCount: z
      .number()
      .int('Broj vozila mora biti ceo broj.')
      .min(1, 'Broj vozila mora biti najmanje 1.')
      .max(MAX_TRIP_VEHICLES, `Najviše ${MAX_TRIP_VEHICLES} vozila po vožnji.`)
      .optional(),
    driverIds: z
      .array(driverIdSchema)
      .max(MAX_TRIP_DRIVERS, `Najviše ${MAX_TRIP_DRIVERS} vozača po vožnji.`)
      .optional(),
    status: tripStatusSchema.optional(),
    price: optionalNonNegative('Cena', 100_000_000_000).optional(),
    paymentMethod: optionalPaymentMethodSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (
      value.vehicleIds === undefined &&
      value.vehicleCount === undefined &&
      value.driverIds === undefined &&
      value.status === undefined &&
      value.price === undefined &&
      value.paymentMethod === undefined
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['fromDate'],
        message: 'Izaberite bar jedno polje za izmenu.',
      });
    }
  });

export type BulkUpdateTripSeriesInput = z.input<typeof bulkUpdateTripSeriesSchema>;
export type BulkUpdateTripSeriesRequest = z.output<typeof bulkUpdateTripSeriesSchema>;

/**
 * Overwrites the shared job details on every day of the series. A new `startDate` moves every day,
 * its monthly invoice and the pauses by the same number of days; invoices and settlement stay.
 */
export const editTripSeriesSchema = z
  .object({
    name: optionalText(200),
    startDate: isoDateSchema.optional(),
    origin: requiredText('Polazište', 150),
    destination: requiredText('Odredište', 150),
    country: optionalText(80),
    passengerCount: optionalPositiveInt('Broj putnika', 500),
    partnerId: optionalId,
    clientName: optionalText(200),
    notes: optionalText(2000),
    ...tripAssignmentShape,
    price: optionalNonNegative('Cena', 100_000_000_000),
    paymentMethod: optionalPaymentMethodSchema,
    /** Same cash amount for each assigned driver, on every day. Null leaves existing amounts. */
    driverPay: optionalNonNegative('Plaćeno vozaču', 100_000_000_000),
    vehicleCount: z.preprocess((value) => {
      if (value === '' || value === undefined || value === null) {
        return 1;
      }

      if (typeof value === 'number' && Number.isNaN(value)) {
        return 1;
      }

      return value;
    }, z.number().int().min(1).max(MAX_TRIP_VEHICLES)),
    vehicleIds: z
      .array(vehicleIdSchema)
      .max(MAX_TRIP_VEHICLES, `Najviše ${MAX_TRIP_VEHICLES} vozila po vožnji.`)
      .default([]),
    driverIds: z
      .array(driverIdSchema)
      .max(MAX_TRIP_DRIVERS, `Najviše ${MAX_TRIP_DRIVERS} vozača po vožnji.`)
      .default([]),
  })
  .superRefine((value, ctx) => {
    refineClientRequired(value, ctx);
    refinePickupAddress(value, ctx);
  })
  .transform((value) => ({
    ...value,
    vehicleCount: Math.max(value.vehicleCount, value.vehicleIds.length, 1),
  }));

export type EditTripSeriesInput = z.input<typeof editTripSeriesSchema>;
export type EditTripSeriesRequest = z.output<typeof editTripSeriesSchema>;

/** Deletes every not-yet-happened trip in the series from `fromDate` onward and deactivates it. */
export const terminateTripSeriesSchema = z.object({
  fromDate: isoDateSchema,
});

export type TerminateTripSeriesRequest = z.output<typeof terminateTripSeriesSchema>;
