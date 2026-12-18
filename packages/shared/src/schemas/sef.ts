import { z } from 'zod';

import { PAGINATION_DEFAULTS } from '../constants';
import {
  SEF_ENVIRONMENTS,
  SEF_PURCHASE_INVOICE_STATUS_FILTERS,
  SEF_SALES_INVOICE_FILTERS,
} from '../types/sef';
import {
  companyExpenseClassificationShape,
  companyExpenseDescriptionSchema,
  refineCompanyExpenseClassification,
} from './company-expense';

/**
 * Serbian account numbers are bank (3) + account (up to 13) + control (2) digits. Stored in the
 * long form with the account part padded to 13 digits, e.g. 160-0000000123456-78.
 */
export const normalizeBankAccount = (value: string): string => {
  const digits = value.replace(/\D/g, '');
  const bank = digits.slice(0, 3);
  const control = digits.slice(-2);
  const account = digits.slice(3, -2).padStart(13, '0');

  return `${bank}-${account}-${control}`;
};

/**
 * Saves the firm's SEF environment and, optionally, a new API key. A blank key keeps the saved
 * one, so changing only the environment does not require typing the key again.
 */
export const sefSettingsWriteSchema = z.object({
  environment: z.enum(SEF_ENVIRONMENTS, { message: 'Izaberite SEF okruženje.' }),
  apiKey: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    z
      .string()
      .trim()
      .min(20, 'API ključ je prekratak. Kopirajte ceo ključ iz SEF-a.')
      .max(200, 'API ključ je predugačak.')
      .regex(/^[A-Za-z0-9-]+$/, 'API ključ sme sadržati samo slova, brojeve i crtice.')
      .nullable()
      .default(null),
  ),
  bankAccount: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    z
      .string()
      .trim()
      .transform((value) => value.replace(/\s+/g, ''))
      .refine((value) => /^\d{3}-?\d{1,13}-?\d{2}$/.test(value), {
        message: 'Tekući račun upišite kao 160-0000000123456-78.',
      })
      .transform(normalizeBankAccount)
      .nullable()
      .default(null),
  ),
  paymentDays: z.coerce
    .number({ message: 'Unesite broj dana.' })
    .int('Unesite ceo broj dana.')
    .min(0, 'Rok ne može biti negativan.')
    .max(365, 'Rok može biti najviše 365 dana.')
    .default(15),
  invoiceSeries: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    z
      .string()
      .trim()
      .toUpperCase()
      .regex(
        /^[A-Z]{1,6}\d{0,4}$/,
        'Seriju upišite kao slova pa brojeve, npr. RN002 (broj računa 26-RN002000424).',
      )
      .nullable()
      .default(null),
  ),
});

export type SefSettingsWriteInput = z.input<typeof sefSettingsWriteSchema>;
export type SefSettingsWriteRequest = z.infer<typeof sefSettingsWriteSchema>;

/** Reason the office gives SEF when it cancels or storno an invoice. */
export const sefInvoiceCommentSchema = z.object({
  comment: z
    .string()
    .trim()
    .min(3, 'Upišite razlog (najmanje 3 slova).')
    .max(500, 'Razlog sme imati najviše 500 karaktera.'),
});

export type SefInvoiceCommentRequest = z.infer<typeof sefInvoiceCommentSchema>;

export const sefInvoiceIdParamsSchema = z.object({
  id: z.string().trim().min(1, 'SEF račun nije izabran.').max(64),
});

export type SefInvoiceIdParams = z.infer<typeof sefInvoiceIdParamsSchema>;

/** "Izlazni računi": invoices this firm sent to SEF, newest first. */
export const sefSalesInvoiceListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.page),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(PAGINATION_DEFAULTS.maxLimit)
    .default(PAGINATION_DEFAULTS.limit),
  filter: z.enum(SEF_SALES_INVOICE_FILTERS).default('ALL'),
  /** Part of the invoice number, e.g. "0007" or "RC-2026". */
  search: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().trim().max(50).optional(),
  ),
});

export type SefSalesInvoiceListQuery = z.output<typeof sefSalesInvoiceListQuerySchema>;
export type SefSalesInvoiceListQueryInput = z.input<typeof sefSalesInvoiceListQuerySchema>;

const optionalReference = (label: string) =>
  z
    .union([z.string(), z.null()])
    .optional()
    .transform((value) => value?.trim() || null)
    .refine((value) => value === null || value.length <= 100, {
      message: `${label} sme imati najviše 100 karaktera.`,
    });

/** What the office adds when sending: the buyer's contract and/or order number. */
export const sefInvoiceSendSchema = z.object({
  contractNumber: optionalReference('Broj ugovora'),
  orderNumber: optionalReference('Broj narudžbenice'),
});

export type SefInvoiceSendInput = z.input<typeof sefInvoiceSendSchema>;
export type SefInvoiceSendRequest = z.output<typeof sefInvoiceSendSchema>;

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum mora biti u formatu YYYY-MM-DD.');

/** Incoming invoices SEF delivered in a period (by sending date), at most a year at a time. */
export const sefPurchaseInvoiceListQuerySchema = z
  .object({
    from: isoDay,
    to: isoDay,
    status: z.enum(SEF_PURCHASE_INVOICE_STATUS_FILTERS).optional(),
  })
  .refine((value) => value.from <= value.to, {
    path: ['to'],
    message: 'Datum do mora biti nakon datuma od.',
  })
  .refine(
    (value) =>
      new Date(`${value.to}T00:00:00Z`).getTime() - new Date(`${value.from}T00:00:00Z`).getTime() <=
      366 * 24 * 60 * 60 * 1000,
    { path: ['from'], message: 'Izaberite period do godinu dana.' },
  );

export type SefPurchaseInvoiceListQuery = z.infer<typeof sefPurchaseInvoiceListQuerySchema>;

export const sefPurchaseInvoiceIdParamsSchema = z.object({
  id: z
    .string()
    .trim()
    .regex(/^\d{1,18}$/, 'Ulazni račun nije izabran.'),
});

export type SefPurchaseInvoiceIdParams = z.infer<typeof sefPurchaseInvoiceIdParamsSchema>;

/** Accepting may carry a note; rejecting needs the reason, which the supplier sees. */
export const sefPurchaseInvoiceAnswerSchema = z
  .object({
    accepted: z.boolean(),
    comment: z
      .union([z.string(), z.null()])
      .optional()
      .transform((value) => value?.trim() || null)
      .refine((value) => value === null || value.length <= 500, {
        message: 'Komentar sme imati najviše 500 karaktera.',
      }),
  })
  .superRefine((value, ctx) => {
    if (!value.accepted && (!value.comment || value.comment.length < 3)) {
      ctx.addIssue({
        code: 'custom',
        path: ['comment'],
        message: 'Upišite razlog odbijanja (najmanje 3 slova).',
      });
    }
  });

export type SefPurchaseInvoiceAnswerInput = z.input<typeof sefPurchaseInvoiceAnswerSchema>;
export type SefPurchaseInvoiceAnswerRequest = z.output<typeof sefPurchaseInvoiceAnswerSchema>;

/** The office's part of "Prebaci u troškove"; supplier, number, dates and amounts come from SEF. */
export const sefPurchaseInvoiceExpenseSchema = z
  .object({
    description: companyExpenseDescriptionSchema,
    ...companyExpenseClassificationShape,
    /** A vehicle bill for the whole fleet: no single vehicle and no km. */
    allVehicles: z.boolean().default(false),
  })
  .superRefine((value, ctx) => {
    if (!value.allVehicles) {
      refineCompanyExpenseClassification(value, ctx);
      return;
    }

    if (value.scope !== 'VEHICLE') {
      ctx.addIssue({
        code: 'custom',
        path: ['allVehicles'],
        message: 'Sva vozila se biraju samo za trošak vozila.',
      });
    }

    if (value.vehicleId || value.odometerKm !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['vehicleId'],
        message: 'Trošak za sva vozila nema pojedinačno vozilo ni kilometražu.',
      });
    }
  });

export type SefPurchaseInvoiceExpenseInput = z.input<typeof sefPurchaseInvoiceExpenseSchema>;
export type SefPurchaseInvoiceExpenseRequest = z.output<typeof sefPurchaseInvoiceExpenseSchema>;
