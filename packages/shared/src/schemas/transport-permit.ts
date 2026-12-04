import { z } from 'zod';

import { PAGINATION_DEFAULTS } from '../constants';
import { TRANSPORT_PERMIT_SCOPES } from '../types/transport-permit';
import { isoDateSchema } from './driver';

export const transportPermitIdSchema = z.string().trim().min(1).max(64);

export const transportPermitIdParamsSchema = z.object({ id: transportPermitIdSchema });

export type TransportPermitIdParams = z.infer<typeof transportPermitIdParamsSchema>;

const optionalText = (max: number) =>
  z
    .union([z.string().trim().max(max, `Najviše ${max} karaktera.`), z.literal(''), z.null()])
    .optional()
    .transform((value) => (value ? value : null));

const optionalDate = z
  .union([isoDateSchema, z.literal(''), z.null()])
  .optional()
  .transform((value) => (value ? value : null));

export const transportPermitWriteSchema = z
  .object({
    number: z
      .string()
      .trim()
      .min(1, 'Broj dozvole je obavezan.')
      .max(60, 'Broj dozvole sme imati najviše 60 karaktera.'),
    country: optionalText(80),
    assignedAt: isoDateSchema,
    returnedAt: optionalDate,
    note: optionalText(1000),
  })
  .superRefine((value, ctx) => {
    if (value.returnedAt && value.returnedAt < value.assignedAt) {
      ctx.addIssue({
        code: 'custom',
        path: ['returnedAt'],
        message: 'Datum razduženja ne može biti pre datuma zaduženja.',
      });
    }
  });

export type TransportPermitWriteInput = z.input<typeof transportPermitWriteSchema>;
export type TransportPermitWriteRequest = z.output<typeof transportPermitWriteSchema>;

export const transportPermitReturnSchema = z.object({ returnedAt: isoDateSchema });

export type TransportPermitReturnRequest = z.output<typeof transportPermitReturnSchema>;

export const listTransportPermitsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.page),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(PAGINATION_DEFAULTS.maxLimit)
    .default(PAGINATION_DEFAULTS.limit),
  scope: z.enum(TRANSPORT_PERMIT_SCOPES).default('active'),
  search: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((value) => (value ? value : undefined)),
});

export type ListTransportPermitsQuery = z.output<typeof listTransportPermitsQuerySchema>;
export type ListTransportPermitsQueryInput = z.input<typeof listTransportPermitsQuerySchema>;

/** Permits the trip form may offer: not returned, deadline not before the departure. */
export const availableTransportPermitsQuerySchema = z.object({
  departureDate: isoDateSchema.optional(),
  /** Editing a trip keeps the permits it already holds on the list. */
  tripId: z.string().trim().min(1).max(64).optional(),
});

export type AvailableTransportPermitsQuery = z.output<typeof availableTransportPermitsQuerySchema>;
