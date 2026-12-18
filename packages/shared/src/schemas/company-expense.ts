import { z } from 'zod';

import { isoDateSchema } from './driver';
import { SORT_ORDERS } from './file';
import type { PaymentMethod } from '../types/transaction';
import { paymentMethodSchema } from './transaction';
import { vehicleIdSchema } from './vehicle';
import { COMPANY_EXPENSE_SCOPES } from '../types/company-expense';

export const companyExpenseIdSchema = z.string().trim().min(1).max(64);
export const companyExpenseScopeSchema = z.enum(COMPANY_EXPENSE_SCOPES);

export const companyExpenseIdParamsSchema = z.object({ id: companyExpenseIdSchema });

export type CompanyExpenseIdParams = z.infer<typeof companyExpenseIdParamsSchema>;

export const companyExpenseParamsSchema = z.object({
  id: vehicleIdSchema,
  expenseId: companyExpenseIdSchema,
});

export type CompanyExpenseParams = z.infer<typeof companyExpenseParamsSchema>;

const requiredText = (label: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, `${label} je obavezan.`)
    .max(max, `${label} sme imati najviše ${max} karaktera.`);

const optionalId = z
  .union([z.string().trim().min(1).max(64), z.literal(''), z.null()])
  .optional()
  .transform((value) => (value ? value : null));

const optionalText = (max: number) =>
  z
    .union([z.string().trim().max(max), z.literal(''), z.null()])
    .optional()
    .transform((value) => (value ? value : null));

const toNullableNumber = (value: unknown): unknown => {
  if (value === '' || value === undefined || value === null) {
    return null;
  }

  if (typeof value === 'number' && Number.isNaN(value)) {
    return null;
  }

  return value;
};

const optionalOdometerKm = z.preprocess(
  toNullableNumber,
  z
    .number()
    .int('Km mora biti ceo broj.')
    .min(0, 'Km ne može biti negativno.')
    .max(100_000_000_000, 'Km nije ispravno.')
    .nullable(),
);

const moneyAmount = (label: string, minimum: 'positive' | 'nonnegative') =>
  z.preprocess(
    toNullableNumber,
    (minimum === 'positive'
      ? z.number().positive(`${label} mora biti veći od nule.`)
      : z.number().min(0, `${label} ne može biti negativan.`)
    ).max(100_000_000_000, `${label} nije ispravan.`),
  );

const requiredPaymentMethod = z
  .union([paymentMethodSchema, z.literal(''), z.null()])
  .optional()
  .superRefine((value, ctx) => {
    if (!value) {
      ctx.addIssue({
        code: 'custom',
        message: 'Način plaćanja je obavezan.',
      });
    }
  })
  .transform((value): PaymentMethod => value as PaymentMethod);

/** How a bill is booked: on whom, on which vehicle, how it is paid. */
export const companyExpenseClassificationShape = {
  paymentMethod: requiredPaymentMethod,
  scope: companyExpenseScopeSchema,
  vehicleId: optionalId,
  odometerKm: optionalOdometerKm,
};

/** A vehicle bill names the vehicle and its km; any other bill names neither. */
export const refineCompanyExpenseClassification = (
  value: {
    scope: (typeof COMPANY_EXPENSE_SCOPES)[number];
    vehicleId: string | null;
    odometerKm: number | null;
  },
  ctx: z.RefinementCtx,
): void => {
  if (value.scope === 'VEHICLE' && !value.vehicleId) {
    ctx.addIssue({
      code: 'custom',
      path: ['vehicleId'],
      message: 'Vozilo je obavezno za trošak vozila.',
    });
  }

  if (value.scope !== 'VEHICLE' && value.vehicleId) {
    ctx.addIssue({
      code: 'custom',
      path: ['vehicleId'],
      message: 'Vozilo se bira samo za trošak vozila.',
    });
  }

  if (value.scope === 'VEHICLE' && value.odometerKm === null) {
    ctx.addIssue({
      code: 'custom',
      path: ['odometerKm'],
      message: 'Km je obavezan za trošak vezan za vozilo.',
    });
  }

  if (value.scope !== 'VEHICLE' && value.odometerKm !== null) {
    ctx.addIssue({
      code: 'custom',
      path: ['odometerKm'],
      message: 'Km se unosi samo za trošak vezan za vozilo.',
    });
  }
};

export const companyExpenseDescriptionSchema = requiredText('Opis troška', 500);

const optionalDueDate = z
  .union([isoDateSchema, z.literal(''), z.null()])
  .optional()
  .transform((value) => (value ? value : null));

export const companyExpenseWriteSchema = z
  .object({
    issuedAt: isoDateSchema,
    supplyDate: isoDateSchema,
    invoiceNumber: optionalText(80),
    /** When the bill must be paid; optional. */
    dueDate: optionalDueDate,
    supplier: requiredText('Dobavljač', 120),
    description: companyExpenseDescriptionSchema,
    amountWithoutVat: moneyAmount('Iznos bez PDV-a', 'positive'),
    vatAmount: moneyAmount('PDV', 'nonnegative'),
    amountWithVat: moneyAmount('Ukupno sa PDV-om', 'positive'),
    ...companyExpenseClassificationShape,
  })
  .superRefine(refineCompanyExpenseClassification)
  .superRefine((value, ctx) => {
    if (value.dueDate && value.dueDate < value.issuedAt) {
      ctx.addIssue({
        code: 'custom',
        path: ['dueDate'],
        message: 'Rok plaćanja ne može biti pre datuma računa.',
      });
    }

    if (value.paymentMethod === 'CASH' && value.vatAmount > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['vatAmount'],
        message: 'Keš trošak se vodi bez PDV-a.',
      });
    }
  });

export type CompanyExpenseWriteInput = z.input<typeof companyExpenseWriteSchema>;
export type CompanyExpenseWriteRequest = z.output<typeof companyExpenseWriteSchema>;

export const COMPANY_EXPENSE_SORT_FIELDS = [
  'issuedAt',
  'supplyDate',
  'amount',
  'createdAt',
] as const;

/** Which date the period filter uses: the invoice date, or the supply date used for VAT. */
export const COMPANY_EXPENSE_DATE_FIELDS = ['issuedAt', 'supplyDate'] as const;

export type CompanyExpenseDateField = (typeof COMPANY_EXPENSE_DATE_FIELDS)[number];

export type CompanyExpenseSortField = (typeof COMPANY_EXPENSE_SORT_FIELDS)[number];

const companyExpenseQueryBaseSchema = z.object({
  vehicleId: vehicleIdSchema.optional(),
  scope: companyExpenseScopeSchema.optional(),
  commonOnly: z
    .union([z.literal('true'), z.literal('false'), z.boolean()])
    .optional()
    .transform((value) => {
      if (value === undefined) {
        return undefined;
      }

      return value === true || value === 'true';
    }),
  supplier: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((value) => (value ? value : undefined)),
  /** Supplier, description, invoice number, or an amount ("185.000,00", "185000"). */
  search: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((value) => (value ? value : undefined)),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  /** Supply date falls back to the invoice date for older bills that have none, as in VAT. */
  dateField: z.enum(COMPANY_EXPENSE_DATE_FIELDS).default('issuedAt'),
  /** Only bills still missing a supply date, so they can be filled in. */
  missingSupplyDate: z
    .union([z.literal('true'), z.literal('false'), z.boolean()])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === true || value === 'true')),
  paymentMethod: paymentMethodSchema.optional(),
});

const refineCompanyExpenseQuery = (
  value: z.output<typeof companyExpenseQueryBaseSchema>,
  ctx: z.RefinementCtx,
): void => {
  if (value.vehicleId && (value.commonOnly || value.scope)) {
    ctx.addIssue({
      code: 'custom',
      path: ['commonOnly'],
      message: 'Filter vozila i zajednički troškovi ne mogu zajedno.',
    });
  }

  if (value.commonOnly && value.scope && value.scope !== 'COMMON') {
    ctx.addIssue({
      code: 'custom',
      path: ['scope'],
      message: 'Filteri mesta troška nisu usklađeni.',
    });
  }

  if (value.from && value.to && value.from > value.to) {
    ctx.addIssue({
      code: 'custom',
      path: ['to'],
      message: 'Datum „do“ mora biti isti ili posle datuma „od“.',
    });
  }
};

export const listCompanyExpensesQuerySchema = companyExpenseQueryBaseSchema
  .extend({
    sortBy: z.enum(COMPANY_EXPENSE_SORT_FIELDS).default('issuedAt'),
    sortOrder: z.enum(SORT_ORDERS).default('desc'),
  })
  .superRefine(refineCompanyExpenseQuery);

export type ListCompanyExpensesQuery = z.output<typeof listCompanyExpensesQuerySchema>;
export type ListCompanyExpensesQueryInput = z.input<typeof listCompanyExpensesQuerySchema>;

export const companyExpenseSummaryQuerySchema =
  companyExpenseQueryBaseSchema.superRefine(refineCompanyExpenseQuery);

export type CompanyExpenseSummaryQuery = z.output<typeof companyExpenseSummaryQuerySchema>;
export type CompanyExpenseSummaryQueryInput = z.input<typeof companyExpenseSummaryQuerySchema>;

export type CompanyExpensePaymentMethod = PaymentMethod;
