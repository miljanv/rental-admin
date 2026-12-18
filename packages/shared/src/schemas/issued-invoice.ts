import { z } from 'zod';

import { PAGINATION_DEFAULTS } from '../constants';
import { ISSUED_INVOICE_FILTERS, ISSUED_INVOICE_SEF_FILTERS } from '../types/issued-invoice';

export const issuedInvoiceListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.page),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(PAGINATION_DEFAULTS.maxLimit)
    .default(PAGINATION_DEFAULTS.limit),
  filter: z.enum(ISSUED_INVOICE_FILTERS).default('ALL'),
  /** On SEF or not; trips still to invoice ignore it. */
  sef: z.enum(ISSUED_INVOICE_SEF_FILTERS).default('ALL'),
  /** Invoice number, customer, description, route or amount. */
  search: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().trim().max(120).optional(),
  ),
});

export type IssuedInvoiceListQuery = z.output<typeof issuedInvoiceListQuerySchema>;
export type IssuedInvoiceListQueryInput = z.input<typeof issuedInvoiceListQuerySchema>;
