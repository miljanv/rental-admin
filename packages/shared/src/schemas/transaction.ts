import { z } from 'zod';

import { PAGINATION_DEFAULTS } from '../constants';
import {
  CURRENCIES,
  FINANCE_EXPORT_FORMATS,
  PAYMENT_METHODS,
  SETTLEMENT_TARGET_TYPES,
  TRANSACTION_CATEGORIES,
  TRANSACTION_SOURCE_TYPES,
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES,
  type PaymentMethod,
} from '../types/transaction';
import { driverIdSchema, isoDateSchema } from './driver';
import { SORT_ORDERS } from './file';
import { partnerIdSchema } from './partner';
import { vehicleIdSchema } from './vehicle';

export const transactionTypeSchema = z.enum(TRANSACTION_TYPES);
export const transactionCategorySchema = z.enum(TRANSACTION_CATEGORIES);
export const paymentMethodSchema = z.enum(PAYMENT_METHODS);
export const transactionStatusSchema = z.enum(TRANSACTION_STATUSES);
export const transactionSourceTypeSchema = z.enum(TRANSACTION_SOURCE_TYPES);
export const settlementTargetTypeSchema = z.enum(SETTLEMENT_TARGET_TYPES);
export const currencySchema = z.enum(CURRENCIES);

const optionalPositive = (label: string, max: number) =>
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
      .positive(`${label} mora biti veći od nule.`)
      .max(max, `${label} nije ispravan.`)
      .nullable(),
  );

/** Dinars for one unit of foreign currency, as printed on the invoice or statement. */
export const optionalExchangeRateSchema = optionalPositive('Kurs', 100_000);

export const transactionIdSchema = z.string().trim().min(1).max(64);

export const transactionIdParamsSchema = z.object({ id: transactionIdSchema });

export type TransactionIdParams = z.infer<typeof transactionIdParamsSchema>;

const optionalText = (max: number) =>
  z
    .union([z.string().trim().max(max), z.literal(''), z.null()])
    .optional()
    .transform((value) => (value ? value : null));

const optionalId = z
  .union([z.string().trim().min(1).max(64), z.literal(''), z.null()])
  .optional()
  .transform((value) => (value ? value : null));

export const optionalCostSchema = z.preprocess((value) => {
  if (value === '' || value === undefined || value === null) {
    return null;
  }

  if (typeof value === 'number' && Number.isNaN(value)) {
    return null;
  }

  return value;
}, z.number().min(0, 'Iznos ne može biti negativan.').max(100_000_000_000, 'Iznos nije ispravan.').nullable());

export const optionalPaymentMethodSchema = z
  .union([paymentMethodSchema, z.literal(''), z.null()])
  .optional()
  .transform((value): PaymentMethod | null => (value ? value : null));

export const optionalSupplierSchema = z
  .union([z.string().trim().max(120), z.literal(''), z.null()])
  .optional()
  .transform((value) => (value ? value : null));

export const refineCostRequiresPaymentMethod = (
  value: { cost?: number | null; paymentMethod?: PaymentMethod | null },
  ctx: z.RefinementCtx,
): void => {
  if (value.cost != null && value.cost > 0 && !value.paymentMethod) {
    ctx.addIssue({
      code: 'custom',
      path: ['paymentMethod'],
      message: 'Način plaćanja je obavezan kada je unet iznos.',
    });
  }
};

export const TRANSACTION_SORT_FIELDS = ['occurredAt', 'amount', 'createdAt'] as const;

export type TransactionSortField = (typeof TRANSACTION_SORT_FIELDS)[number];

export const transactionWriteSchema = z
  .object({
    type: transactionTypeSchema,
    category: transactionCategorySchema,
    amount: z
      .number()
      .positive('Iznos mora biti veći od nule.')
      .max(100_000_000_000, 'Iznos nije ispravan.'),
    occurredAt: isoDateSchema,
    paymentMethod: paymentMethodSchema,
    note: optionalText(500),
    supplier: optionalSupplierSchema,
    partner: optionalSupplierSchema,
    partnerId: optionalId,
    route: optionalSupplierSchema,
    vehicleId: optionalId,
    driverId: optionalId,
    contractId: optionalId,
    isAdvance: z.boolean().default(false),
    /** For EUR, `amount` is the dinar value; the API recomputes it from these two fields. */
    currency: currencySchema.default('RSD'),
    currencyAmount: optionalPositive('Iznos u EUR', 100_000_000),
    exchangeRate: optionalExchangeRateSchema,
  })
  .superRefine((value, ctx) => {
    if (value.currency !== 'RSD') {
      if (value.currencyAmount == null) {
        ctx.addIssue({
          code: 'custom',
          path: ['currencyAmount'],
          message: 'Unesite iznos u EUR.',
        });
      }

      if (value.exchangeRate == null) {
        ctx.addIssue({
          code: 'custom',
          path: ['exchangeRate'],
          message: 'Unesite kurs na dan uplate.',
        });
      }

      if (value.paymentMethod !== 'ACCOUNT') {
        ctx.addIssue({
          code: 'custom',
          path: ['paymentMethod'],
          message: 'Uplata u EUR ide samo preko računa.',
        });
      }

      if (value.isAdvance) {
        ctx.addIssue({
          code: 'custom',
          path: ['isAdvance'],
          message: 'Avans se vodi samo u dinarima.',
        });
      }
    }

    if (value.isAdvance && value.type !== 'EXPENSE') {
      ctx.addIssue({
        code: 'custom',
        path: ['type'],
        message: 'Avans se knjiži kao rashod (uplata dobavljaču).',
      });
    }

    if (value.isAdvance && !value.supplier) {
      ctx.addIssue({
        code: 'custom',
        path: ['supplier'],
        message: 'Dobavljač je obavezan za avansnu uplatu.',
      });
    }
  });

export type TransactionWriteInput = z.input<typeof transactionWriteSchema>;
export type TransactionWriteRequest = z.output<typeof transactionWriteSchema>;

export const bankStatementEntryWriteSchema = z.object({
  type: transactionTypeSchema,
  category: transactionCategorySchema,
  amount: z
    .number()
    .positive('Iznos mora biti veći od nule.')
    .max(100_000_000_000, 'Iznos nije ispravan.'),
  occurredAt: isoDateSchema,
  statementNumber: optionalText(80),
  bankReference: optionalText(120),
  note: optionalText(500),
  supplier: optionalSupplierSchema,
  partner: optionalSupplierSchema,
  partnerId: optionalId,
  route: optionalSupplierSchema,
  vehicleId: optionalId,
  driverId: optionalId,
  contractId: optionalId,
});

export type BankStatementEntryWriteInput = z.input<typeof bankStatementEntryWriteSchema>;
export type BankStatementEntryWriteRequest = z.output<typeof bankStatementEntryWriteSchema>;

const bankStatementImportDecisionSchema = z.object({
  rowId: z.string().trim().min(1).max(200),
  action: z.enum(['IMPORT', 'SKIP']).default('IMPORT'),
  /** Undefined keeps automatic matching; null explicitly imports without a linked counterparty. */
  counterpartyId: z.string().trim().min(1).max(64).nullable().optional(),
  /** Remembering a name match is always an explicit decision for this row. */
  rememberAccount: z.boolean().default(false),
  /** False imports the row with its counterparty but closes no invoices (left unallocated). */
  allocate: z.boolean().default(true),
});

export const bankStatementXmlImportSchema = z
  .object({
    xml: z.string().min(1, 'XML fajl je obavezan.').max(2_000_000, 'XML fajl je prevelik.'),
    /** Kept for request compatibility; account learning is confirmed per row in decisions. */
    rememberMatchedAccounts: z.boolean().default(false),
    decisions: z.array(bankStatementImportDecisionSchema).max(5_000).default([]),
  })
  .superRefine((value, ctx) => {
    const seen = new Set<string>();

    for (const [index, decision] of value.decisions.entries()) {
      if (seen.has(decision.rowId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['decisions', index, 'rowId'],
          message: 'Odluka za stavku izvoda je poslata više puta.',
        });
      }
      seen.add(decision.rowId);

      if (decision.rememberAccount && !decision.counterpartyId) {
        ctx.addIssue({
          code: 'custom',
          path: ['decisions', index, 'rememberAccount'],
          message: 'Izaberite stranku pre pamćenja bankovnog računa.',
        });
      }
    }
  });

export type BankStatementXmlImportInput = z.input<typeof bankStatementXmlImportSchema>;
export type BankStatementXmlImportRequest = z.output<typeof bankStatementXmlImportSchema>;

export const listTransactionsQuerySchema = z.object({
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
  type: transactionTypeSchema.optional(),
  category: transactionCategorySchema.optional(),
  paymentMethod: paymentMethodSchema.optional(),
  sourceType: transactionSourceTypeSchema.optional(),
  status: transactionStatusSchema.optional(),
  unallocatedOnly: z
    .union([z.literal('true'), z.literal('false'), z.boolean()])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === true || value === 'true')),
  isAdvance: z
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
  partnerId: partnerIdSchema.optional(),
  vehicleId: vehicleIdSchema.optional(),
  driverId: driverIdSchema.optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  sortBy: z.enum(TRANSACTION_SORT_FIELDS).default('occurredAt'),
  sortOrder: z.enum(SORT_ORDERS).default('desc'),
});

export type ListTransactionsQuery = z.output<typeof listTransactionsQuerySchema>;
export type ListTransactionsQueryInput = z.input<typeof listTransactionsQuerySchema>;

export const unsettledAdvancesQuerySchema = z.object({
  supplier: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((value) => (value ? value : undefined)),
});

export type UnsettledAdvancesQuery = z.output<typeof unsettledAdvancesQuerySchema>;
export type UnsettledAdvancesQueryInput = z.input<typeof unsettledAdvancesQuerySchema>;

export const settleAdvancesSchema = z
  .object({
    supplier: z
      .string()
      .trim()
      .min(1, 'Dobavljač je obavezan.')
      .max(120, 'Dobavljač sme imati najviše 120 karaktera.'),
    occurredAt: isoDateSchema,
    paymentMethod: paymentMethodSchema,
    from: isoDateSchema.optional(),
    to: isoDateSchema.optional(),
    advanceIds: z.array(transactionIdSchema).min(1).max(200).optional(),
    amount: z
      .number()
      .positive('Iznos mora biti veći od nule.')
      .max(100_000_000_000, 'Iznos nije ispravan.')
      .optional(),
    note: optionalText(500),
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

export type SettleAdvancesInput = z.input<typeof settleAdvancesSchema>;
export type SettleAdvancesRequest = z.output<typeof settleAdvancesSchema>;

export const financeReportQuerySchema = z
  .object({
    from: isoDateSchema.optional(),
    to: isoDateSchema.optional(),
    paymentMethod: paymentMethodSchema.optional(),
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

export type FinanceReportQueryInput = z.input<typeof financeReportQuerySchema>;
export type FinanceReportQueryRequest = z.output<typeof financeReportQuerySchema>;

export const listSettlementTargetsQuerySchema = z.object({
  transactionId: transactionIdSchema.optional(),
  type: transactionTypeSchema.optional(),
  search: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((value) => (value ? value : undefined)),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type ListSettlementTargetsQueryInput = z.input<typeof listSettlementTargetsQuerySchema>;
export type ListSettlementTargetsQuery = z.output<typeof listSettlementTargetsQuerySchema>;

export const paymentAllocationWriteSchema = z.object({
  targetType: settlementTargetTypeSchema,
  targetId: z.string().trim().min(1).max(120),
  amount: z
    .number()
    .positive('Iznos mora biti veći od nule.')
    .max(100_000_000_000, 'Iznos nije ispravan.'),
  /** Required when an EUR payment closes an EUR invoice; the API then derives `amount`. */
  currencyAmount: optionalPositive('Iznos u EUR', 100_000_000).optional(),
  note: optionalText(500),
});

export type PaymentAllocationWriteInput = z.input<typeof paymentAllocationWriteSchema>;
export type PaymentAllocationWriteRequest = z.output<typeof paymentAllocationWriteSchema>;

export const financeExportQuerySchema = listTransactionsQuerySchema
  .omit({ page: true, limit: true, sortBy: true, sortOrder: true })
  .extend({
    format: z.enum(FINANCE_EXPORT_FORMATS),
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

export type FinanceExportQueryInput = z.input<typeof financeExportQuerySchema>;
export type FinanceExportQueryRequest = z.output<typeof financeExportQuerySchema>;

export const financeReconciliationRunSchema = z.object({
  mode: z.enum(['DRY_RUN', 'APPLY']).default('DRY_RUN'),
});

export type FinanceReconciliationRunInput = z.input<typeof financeReconciliationRunSchema>;
export type FinanceReconciliationRunRequest = z.output<typeof financeReconciliationRunSchema>;

export const financeDuplicateExpenseLinkSchema = z.object({
  companyExpenseId: z.string().trim().min(1).max(64),
  sourceType: z.enum(['FUEL_LOG', 'MAINTENANCE']),
  sourceId: z.string().trim().min(1).max(64),
});

export type FinanceDuplicateExpenseLinkInput = z.input<
  typeof financeDuplicateExpenseLinkSchema
>;
export type FinanceDuplicateExpenseLinkRequest = z.output<
  typeof financeDuplicateExpenseLinkSchema
>;
