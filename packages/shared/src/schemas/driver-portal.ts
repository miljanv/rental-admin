import { z } from 'zod';

import { PAGINATION_DEFAULTS } from '../constants';
import {
  DRIVER_EXPENSE_PAYMENT_METHODS,
  DRIVER_REPORT_STATUSES,
  MAX_DRIVER_REPORT_EXPENSES,
} from '../types/driver-portal';
import { FUEL_LOG_FUEL_TYPES } from '../types/fuel-log';
import { MAX_TRIP_VEHICLES } from '../types/trip';
import {
  refineTripVehicleKm,
  tripExpenseCategorySchema,
  tripExpensePaymentMethodSchema,
  tripVehicleKmSchema,
} from './trip-expense';
import { tripIdSchema } from './trip';
import { isoDateSchema } from './driver';
import { borderCrossingSchema } from './driver-per-diem';
import { optionalFileId } from './vehicle-document';

const optionalText = (max: number, label: string) =>
  z
    .union([
      z.string().trim().max(max, `${label} sme imati najviše ${max} karaktera.`),
      z.literal(''),
      z.null(),
    ])
    .optional()
    .transform((value) => (value ? value : null));

/** An empty form field (blank, or NaN from a number input) means "not given". */
const emptyAsNull = <T extends z.ZodType>(schema: T) =>
  z
    .preprocess(
      (value) =>
        value === '' ||
        value === undefined ||
        value === null ||
        (typeof value === 'number' && Number.isNaN(value))
          ? null
          : value,
      schema.nullable(),
    )
    .optional()
    .transform((value) => value ?? null);

/** Local wall-clock date and time from a datetime-local input, or null. */
const optionalLocalDateTime = z
  .union([
    z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'Datum i vreme nisu ispravni.'),
    z.literal(''),
    z.null(),
  ])
  .optional()
  .transform((value) => (value ? value : null));

export const MAX_DRIVER_BORDER_CROSSINGS = 10;

export const driverPortalTripParamsSchema = z.object({ id: tripIdSchema });

export type DriverPortalTripParams = z.infer<typeof driverPortalTripParamsSchema>;

export const driverReportExpenseSchema = z.object({
  /** Set when the driver edits an expense sent earlier. */
  id: z
    .union([z.string().trim().min(1).max(64), z.literal(''), z.null()])
    .optional()
    .transform((value) => (value ? value : null)),
  category: tripExpenseCategorySchema,
  amount: z
    .number({ error: 'Unesite iznos.' })
    .positive('Iznos mora biti veći od nule.')
    .max(100_000_000, 'Iznos nije ispravan.'),
  paymentMethod: z.enum(DRIVER_EXPENSE_PAYMENT_METHODS),
  /** Which company card paid; only kept for COMPANY_CARD. */
  paymentCardId: optionalFileId,
  note: optionalText(500, 'Napomena'),
  fileId: optionalFileId,
  /** Fill-up details; only kept for a FUEL expense. */
  vehicleId: optionalFileId,
  fuelLiters: emptyAsNull(
    z
      .number()
      .positive('Broj litara mora biti veći od nule.')
      .max(2_000, 'Broj litara nije ispravan.'),
  ),
  fuelType: emptyAsNull(z.enum(FUEL_LOG_FUEL_TYPES)),
  fuelOdometerKm: emptyAsNull(
    z
      .number()
      .int('Kilometraža na pumpi mora biti ceo broj.')
      .min(0, 'Kilometraža ne može biti negativna.')
      .max(100_000_000_000, 'Kilometraža nije ispravna.'),
  ),
  fuelStation: optionalText(120, 'Pumpa'),
});

export type DriverReportExpenseInput = z.input<typeof driverReportExpenseSchema>;
export type DriverReportExpenseRequest = z.output<typeof driverReportExpenseSchema>;

/** What the driver sends for one trip: odometer per vehicle, expenses and a note. */
export const driverReportWriteSchema = z
  .object({
    vehicles: z
      .array(tripVehicleKmSchema)
      .max(MAX_TRIP_VEHICLES, `Najviše ${MAX_TRIP_VEHICLES} vozila po vožnji.`)
      .default([]),
    expenses: z
      .array(driverReportExpenseSchema)
      .max(MAX_DRIVER_REPORT_EXPENSES, `Najviše ${MAX_DRIVER_REPORT_EXPENSES} troškova po vožnji.`)
      .default([]),
    note: optionalText(500, 'Napomena'),
    /** Trip start / end, local "yyyy-mm-ddTHH:mm"; feed the per-diem obračun. */
    startedAt: optionalLocalDateTime,
    finishedAt: optionalLocalDateTime,
    borderCrossings: z
      .array(borderCrossingSchema)
      .max(MAX_DRIVER_BORDER_CROSSINGS, `Najviše ${MAX_DRIVER_BORDER_CROSSINGS} prelazaka granice.`)
      .default([]),
  })
  .superRefine((value, ctx) => {
    refineTripVehicleKm(value.vehicles, ctx, ['vehicles']);

    if (value.startedAt && value.finishedAt && value.finishedAt <= value.startedAt) {
      ctx.addIssue({
        code: 'custom',
        path: ['finishedAt'],
        message: 'Završetak vožnje mora biti posle početka.',
      });
    }

    const ids = value.expenses.map((expense) => expense.id).filter(Boolean);

    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['expenses'],
        message: 'Isti trošak je poslat dva puta.',
      });
    }

    const fileIds = value.expenses.map((expense) => expense.fileId).filter(Boolean);

    if (new Set(fileIds).size !== fileIds.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['expenses'],
        message: 'Isti račun je priložen uz dva troška.',
      });
    }
  });

export type DriverReportWriteInput = z.input<typeof driverReportWriteSchema>;
export type DriverReportWriteRequest = z.output<typeof driverReportWriteSchema>;

const reportIdSchema = z.string().trim().min(1, 'Unos je obavezan.').max(64);

export const driverReportParamsSchema = z.object({ id: reportIdSchema });

export type DriverReportParams = z.infer<typeof driverReportParamsSchema>;

export const listDriverReportsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.page),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(PAGINATION_DEFAULTS.maxLimit)
      .default(PAGINATION_DEFAULTS.limit),
    status: z.enum(DRIVER_REPORT_STATUSES).optional(),
    driverId: z.string().trim().min(1).max(64).optional(),
    tripId: z.string().trim().min(1).max(64).optional(),
    /** Inclusive range on the trip's departure date. */
    from: isoDateSchema.optional(),
    to: isoDateSchema.optional(),
  })
  .refine((value) => !value.from || !value.to || value.from <= value.to, {
    path: ['to'],
    message: 'Krajnji datum ne može biti pre početnog.',
  });

export type ListDriverReportsQuery = z.output<typeof listDriverReportsQuerySchema>;
export type ListDriverReportsQueryInput = z.input<typeof listDriverReportsQuerySchema>;

/** The office's decision on each pending expense; it may correct one before accepting it. */
export const acceptDriverReportSchema = z.object({
  expenses: z
    .array(
      z.object({
        id: reportIdSchema,
        accept: z.boolean(),
        category: tripExpenseCategorySchema.optional(),
        amount: z
          .number({ error: 'Unesite iznos.' })
          .positive('Iznos mora biti veći od nule.')
          .max(100_000_000, 'Iznos nije ispravan.')
          .optional(),
        paymentMethod: tripExpensePaymentMethodSchema.optional(),
        /** Further corrections; a field left out stays as the driver sent it. */
        paymentCardId: z.string().trim().min(1).max(64).nullable().optional(),
        note: z
          .string()
          .trim()
          .max(500, 'Napomena sme imati najviše 500 karaktera.')
          .nullable()
          .optional(),
        vehicleId: z.string().trim().min(1).max(64).nullable().optional(),
        fuelLiters: z
          .number()
          .positive('Broj litara mora biti veći od nule.')
          .max(2_000, 'Broj litara nije ispravan.')
          .nullable()
          .optional(),
        fuelType: z.enum(FUEL_LOG_FUEL_TYPES).nullable().optional(),
        fuelOdometerKm: z
          .number()
          .int('Kilometraža na pumpi mora biti ceo broj.')
          .min(0, 'Kilometraža ne može biti negativna.')
          .max(9_999_999, 'Kilometraža nije ispravna.')
          .nullable()
          .optional(),
        fuelStation: z
          .string()
          .trim()
          .max(120, 'Pumpa sme imati najviše 120 karaktera.')
          .nullable()
          .optional(),
        /** Also record the fill-up in the fuel log (FUEL expenses with liters and km only). */
        addFuelLog: z.boolean().optional(),
        /** Why a rejected expense was rejected; the driver sees it. */
        rejectionReason: optionalText(300, 'Razlog odbijanja').optional(),
      }),
    )
    .max(MAX_DRIVER_REPORT_EXPENSES)
    .default([]),
  comment: optionalText(500, 'Komentar'),
});

/** Shape of `DriverTripReportExpense.originalValues`. */
export const driverReportExpenseOriginalSchema = z.object({
  category: tripExpenseCategorySchema,
  amount: z.number(),
  payment: z.string(),
  note: z.string().nullable(),
  licensePlate: z.string().nullable(),
  fuelLiters: z.number().nullable(),
  fuelType: z.enum(FUEL_LOG_FUEL_TYPES).nullable(),
  fuelOdometerKm: z.number().nullable(),
  fuelStation: z.string().nullable(),
});

export type AcceptDriverReportInput = z.input<typeof acceptDriverReportSchema>;
export type AcceptDriverReportRequest = z.output<typeof acceptDriverReportSchema>;

export const returnDriverReportSchema = z.object({
  comment: z
    .string()
    .trim()
    .min(3, 'Napišite vozaču šta treba da ispravi.')
    .max(500, 'Komentar sme imati najviše 500 karaktera.'),
});

export type ReturnDriverReportRequest = z.output<typeof returnDriverReportSchema>;
