import { z } from 'zod';

import { SEF_ENVIRONMENTS } from '../types/sef';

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
