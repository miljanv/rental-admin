import { z } from 'zod';

import { PAGINATION_DEFAULTS } from '../constants';
import {
  CASH_TRIP_PAYMENT_STATUSES,
  MAX_TRIP_DRIVERS,
  MAX_TRIP_PERMITS,
  MAX_TRIP_VEHICLES,
  TRIP_STATUSES,
} from '../types/trip';
import { driverIdSchema, isoDateSchema } from './driver';
import { SORT_ORDERS } from './file';
import {
  currencySchema,
  optionalExchangeRateSchema,
  optionalPaymentMethodSchema,
  paymentMethodSchema,
} from './transaction';
import { vehicleIdSchema } from './vehicle';

export const tripStatusSchema = z.enum(TRIP_STATUSES);

export const tripIdSchema = z.string().trim().min(1, 'Vožnja je obavezna.').max(64);

export const tripIdParamsSchema = z.object({ id: tripIdSchema });

export type TripIdParams = z.infer<typeof tripIdParamsSchema>;

export const requiredText = (label: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, `${label} je obavezno.`)
    .max(max, `${label} sme imati najviše ${max} karaktera.`);

export const optionalText = (max: number) =>
  z
    .union([z.string().trim().max(max), z.literal(''), z.null()])
    .optional()
    .transform((value) => (value ? value : null));

export const optionalId = z
  .union([z.string().trim().min(1).max(64), z.literal(''), z.null()])
  .optional()
  .transform((value) => (value ? value : null));

export const optionalIsoDate = z
  .union([isoDateSchema, z.literal(''), z.null()])
  .optional()
  .transform((value) => (value ? value : null));

export const optionalNonNegative = (label: string, max: number) =>
  z.preprocess(
    (value) => {
      if (value === '' || value === undefined || value === null) {
        return null;
      }

      if (typeof value === 'number' && Number.isNaN(value)) {
        return null;
      }

      return value;
    },
    z
      .number()
      .min(0, `${label} ne može biti negativan.`)
      .max(max, `${label} ne može biti preko ${max.toLocaleString('sr-RS')}.`)
      .nullable(),
  );

export const optionalPositiveInt = (label: string, max: number) =>
  z.preprocess(
    (value) => {
      if (value === '' || value === undefined || value === null) {
        return null;
      }

      if (typeof value === 'number' && Number.isNaN(value)) {
        return null;
      }

      return value;
    },
    z
      .number()
      .int(`${label} mora biti ceo broj.`)
      .min(1, `${label} mora biti najmanje 1.`)
      .max(max, `${label} nije ispravan.`)
      .nullable(),
  );

const CLIENT_REQUIRED_MESSAGE = 'Izaberite kupca ili upišite naziv naručioca.';

/**
 * A trip without a customer cannot be invoiced or tracked in receivables, so either a registered
 * partner or a free-text client name is required. The issue is set on both fields because the
 * form shows only one of them at a time.
 */
export const refineClientRequired = (
  value: { partnerId: string | null; clientName: string | null },
  ctx: z.RefinementCtx,
): void => {
  if (value.partnerId || value.clientName) {
    return;
  }

  ctx.addIssue({ code: 'custom', path: ['partnerId'], message: CLIENT_REQUIRED_MESSAGE });
  ctx.addIssue({ code: 'custom', path: ['clientName'], message: CLIENT_REQUIRED_MESSAGE });
};

const PICKUP_ADDRESS_FIELDS = [
  ['pickupStreet', 'Unesite ulicu.'],
  ['pickupStreetNumber', 'Unesite broj.'],
  ['pickupCity', 'Unesite grad.'],
] as const;

/**
 * The pickup address is street, number and city together, or nothing; the driver's map link is
 * built from it. A place name alone ("ispred škole") is not enough to find the spot.
 */
export const refinePickupAddress = (
  value: {
    pickupLocation: string | null;
    pickupStreet: string | null;
    pickupStreetNumber: string | null;
    pickupCity: string | null;
  },
  ctx: z.RefinementCtx,
): void => {
  const started =
    Boolean(value.pickupLocation) || PICKUP_ADDRESS_FIELDS.some(([field]) => Boolean(value[field]));

  if (!started) {
    return;
  }

  for (const [field, message] of PICKUP_ADDRESS_FIELDS) {
    if (!value[field]) {
      ctx.addIssue({ code: 'custom', path: [field], message });
    }
  }
};

/** A phone number as people write it: digits with spaces, +, /, -, or parentheses. */
const optionalPhone = z
  .union([
    z
      .string()
      .trim()
      .max(40, 'Telefon sme imati najviše 40 karaktera.')
      .regex(/^\+?[\d\s/()-]{6,}$/, 'Unesite ispravan broj telefona, npr. +381 60 000 0000.'),
    z.literal(''),
    z.null(),
  ])
  .optional()
  .transform((value) => (value ? value : null));

/** "HH:mm" on a 24-hour clock, or null when not given. */
export const optionalTimeOfDay = z
  .union([
    z
      .string()
      .trim()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Vreme unesite kao SS:MM, npr. 07:30.'),
    z.literal(''),
    z.null(),
  ])
  .optional()
  .transform((value) => (value ? value : null));

/**
 * What the driver sees and confirms before the trip: time and place of pickup, the organizer to
 * call, and the program. Shared by a single trip and a trip series.
 */
export const tripAssignmentShape = {
  departureTime: optionalTimeOfDay,
  pickupLocation: optionalText(200),
  pickupStreet: optionalText(150),
  pickupStreetNumber: optionalText(20),
  pickupCity: optionalText(100),
  organizerName: optionalText(120),
  organizerPhone: optionalPhone,
  itinerary: optionalText(5000),
};

export const tripWriteSchema = z
  .object({
    // Assigned once invoicing happens — not a condition for creating a trip.
    referenceNumber: optionalText(60),
    departureDate: isoDateSchema,
    returnDate: optionalIsoDate,
    country: optionalText(80),
    origin: requiredText('Polazište', 150),
    destination: requiredText('Odredište', 150),
    passengerCount: optionalPositiveInt('Broj putnika', 500),
    partnerId: optionalId,
    clientName: optionalText(200),
    notes: optionalText(2000),
    ...tripAssignmentShape,
    price: optionalNonNegative('Cena', 100_000_000_000_000),
    paymentMethod: optionalPaymentMethodSchema,
    status: tripStatusSchema,
    contractId: optionalId,
    distanceKm: optionalNonNegative('Kilometraža', 100_000),
    vehicleCount: z.preprocess(
      (value) => {
        if (value === '' || value === undefined || value === null) {
          return 1;
        }

        if (typeof value === 'number' && Number.isNaN(value)) {
          return 1;
        }

        return value;
      },
      z
        .number()
        .int('Broj vozila mora biti ceo broj.')
        .min(1, 'Broj vozila mora biti najmanje 1.')
        .max(MAX_TRIP_VEHICLES, `Najviše ${MAX_TRIP_VEHICLES} vozila po vožnji.`),
    ),
    vehicleIds: z
      .array(vehicleIdSchema)
      .max(MAX_TRIP_VEHICLES, `Najviše ${MAX_TRIP_VEHICLES} vozila po vožnji.`)
      .default([]),
    driverIds: z
      .array(driverIdSchema)
      .max(MAX_TRIP_DRIVERS, `Najviše ${MAX_TRIP_DRIVERS} vozača po vožnji.`)
      .default([]),
    /** Ministry permits used on this trip (usually one per bus on an international job). */
    permitIds: z
      .array(z.string().trim().min(1).max(64))
      .max(MAX_TRIP_PERMITS, `Najviše ${MAX_TRIP_PERMITS} dozvola po vožnji.`)
      .default([]),
  })
  .superRefine((value, ctx) => {
    refineClientRequired(value, ctx);
    refinePickupAddress(value, ctx);

    if (value.returnDate && value.returnDate < value.departureDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['returnDate'],
        message: 'Datum povratka ne može biti pre datuma polaska.',
      });
    }
  })
  .transform((value) => ({
    ...value,
    vehicleCount: Math.max(value.vehicleCount, value.vehicleIds.length, 1),
  }));

export type TripWriteInput = z.input<typeof tripWriteSchema>;
export type TripWriteRequest = z.output<typeof tripWriteSchema>;

export const tripInvoiceWriteSchema = z
  .object({
    referenceNumber: optionalText(60),
    invoicedAt: isoDateSchema,
    supplyDate: z
      .union([isoDateSchema, z.literal(''), z.null()])
      .optional()
      .transform((value) => (value ? value : null)),
    /**
     * Payment due date of an account invoice. Empty: the invoice date plus the firm's payment
     * days (Podešavanja → SEF).
     */
    dueDate: z
      .union([isoDateSchema, z.literal(''), z.null()])
      .optional()
      .transform((value) => (value ? value : null)),
    description: optionalText(2000),
    /**
     * Domestic fare. Daily amount when `billSeriesMonth` is set.
     * Net, unless `priceIncludesVat` says this figure already includes 10% VAT.
     */
    domesticPrice: optionalNonNegative('Cena u zemlji', 100_000_000_000_000),
    /** Foreign fare, always without VAT. Daily amount when `billSeriesMonth` is set. */
    foreignPrice: optionalNonNegative('Cena u inostranstvu', 100_000_000_000_000),
    /** When true, `domesticPrice` was typed already including 10% VAT. */
    priceIncludesVat: z.boolean().default(false),
    /** Tolls and similar costs passed on to the customer: in the amount due, outside VAT. */
    extraAmount: optionalNonNegative('Dodatni troškovi', 100_000_000_000),
    extraDescription: optionalText(200),
    /** Worker transport: both prices are per day, and every trip of this series in the departure month is one invoice. */
    billSeriesMonth: z.boolean().default(false),
    /** "Fakturiši ponovo": replaces the trip's stornoed invoice. Refused for any other trip. */
    reissueStornoed: z.boolean().default(false),
    paymentMethod: paymentMethodSchema,
    cashRecipient: optionalText(120),
    /** EUR invoices: both prices are typed in EUR and converted at `exchangeRate`. */
    currency: currencySchema.default('RSD'),
    exchangeRate: optionalExchangeRateSchema,
  })
  .superRefine((value, ctx) => {
    if (value.currency !== 'RSD') {
      if (value.exchangeRate == null) {
        ctx.addIssue({
          code: 'custom',
          path: ['exchangeRate'],
          message: 'Unesite kurs sa fakture.',
        });
      }

      if (value.paymentMethod !== 'ACCOUNT') {
        ctx.addIssue({
          code: 'custom',
          path: ['currency'],
          message: 'Faktura u EUR se plaća samo preko računa.',
        });
      }

      if (value.billSeriesMonth) {
        ctx.addIssue({
          code: 'custom',
          path: ['currency'],
          message: 'Mesečna faktura serije se izdaje samo u dinarima.',
        });
      }
    }

    if (value.billSeriesMonth && (value.extraAmount ?? 0) > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['extraAmount'],
        message: 'Dodatni troškovi se unose na pojedinačnu fakturu, ne na mesečnu fakturu serije.',
      });
    }

    if ((value.domesticPrice ?? 0) <= 0 && (value.foreignPrice ?? 0) <= 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['domesticPrice'],
        message: 'Unesite cenu u zemlji ili cenu u inostranstvu.',
      });
    }

    if (value.paymentMethod === 'CASH' && !value.cashRecipient) {
      ctx.addIssue({
        code: 'custom',
        path: ['cashRecipient'],
        message: 'Unesite osobu kod koje ide keš.',
      });
    }

    if (value.paymentMethod === 'ACCOUNT' && !value.supplyDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['supplyDate'],
        message: 'Datum prometa je obavezan za fakturu.',
      });
    }

    if (value.dueDate && value.dueDate < value.invoicedAt) {
      ctx.addIssue({
        code: 'custom',
        path: ['dueDate'],
        message: 'Rok plaćanja ne može biti pre datuma fakture.',
      });
    }

    if (value.paymentMethod === 'CASH' && value.billSeriesMonth) {
      ctx.addIssue({
        code: 'custom',
        path: ['billSeriesMonth'],
        message: 'Keš vožnje se evidentiraju pojedinačno, ne kao mesečna faktura.',
      });
    }
  });

export type TripInvoiceWriteInput = z.input<typeof tripInvoiceWriteSchema>;
export type TripInvoiceWriteRequest = z.output<typeof tripInvoiceWriteSchema>;

export const cashTripLedgerQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.page),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(PAGINATION_DEFAULTS.maxLimit)
    .default(PAGINATION_DEFAULTS.limit),
  search: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((value) => (value ? value : undefined)),
  status: z.enum(CASH_TRIP_PAYMENT_STATUSES).optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
});

export type CashTripLedgerQuery = z.output<typeof cashTripLedgerQuerySchema>;

export const tripCashPaymentWriteSchema = z.object({
  amount: z.coerce
    .number()
    .positive('Iznos mora biti veći od nule.')
    .max(100_000_000_000, 'Iznos nije ispravan.'),
  paidAt: isoDateSchema,
  note: optionalText(500),
});

export type TripCashPaymentWriteInput = z.input<typeof tripCashPaymentWriteSchema>;
export type TripCashPaymentWriteRequest = z.output<typeof tripCashPaymentWriteSchema>;

export const tripCashPaymentParamsSchema = tripIdParamsSchema.extend({
  paymentId: z.string().trim().min(1).max(64),
});

export type TripCashPaymentParams = z.infer<typeof tripCashPaymentParamsSchema>;

export const TRIP_SORT_FIELDS = [
  'departureDate',
  'createdAt',
  'status',
  'referenceNumber',
] as const;

export type TripSortField = (typeof TRIP_SORT_FIELDS)[number];

export const listTripsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.page),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(PAGINATION_DEFAULTS.maxLimit)
    .default(PAGINATION_DEFAULTS.limit),
  search: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((value) => (value ? value : undefined)),
  status: tripStatusSchema.optional(),
  vehicleId: vehicleIdSchema.optional(),
  driverId: driverIdSchema.optional(),
  partnerId: z.string().trim().min(1).max(64).optional(),
  country: z
    .string()
    .trim()
    .max(80)
    .optional()
    .transform((value) => (value ? value : undefined)),
  paymentMethod: paymentMethodSchema.optional(),
  seriesId: z.string().trim().min(1).max(64).optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  sortBy: z.enum(TRIP_SORT_FIELDS).default('departureDate'),
  sortOrder: z.enum(SORT_ORDERS).default('desc'),
});

export type ListTripsQuery = z.output<typeof listTripsQuerySchema>;
export type ListTripsQueryInput = z.input<typeof listTripsQuerySchema>;

export const tripStatsQuerySchema = z
  .object({
    from: isoDateSchema.optional(),
    to: isoDateSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.from && value.to && value.from > value.to) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: 'Datum „do“ mora biti isti ili posle datuma „od“.',
      });
    }
  });

export type TripStatsQueryInput = z.input<typeof tripStatsQuerySchema>;
export type TripStatsQueryRequest = z.output<typeof tripStatsQuerySchema>;
