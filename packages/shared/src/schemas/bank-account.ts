import { z } from 'zod';

/** Serbian domestic (with dashes) or a foreign IBAN. Spaces are dropped before the check. */
const DOMESTIC_ACCOUNT = /^\d{3}-\d{1,13}-\d{2}$/;
const IBAN = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;

export const isBankAccountNumber = (value: string): boolean =>
  DOMESTIC_ACCOUNT.test(value) || IBAN.test(value);

export const normalizeBankAccountInput = (value: string): string =>
  value.replace(/\s+/g, '').trim().toUpperCase();

export const canonicalBankAccountNumber = (value: string | null | undefined): string => {
  const text = value?.replace(/\s/g, '') ?? '';
  const domestic = /^(\d{3})-(\d{1,13})-(\d{2})$/.exec(text);
  return domestic
    ? `${domestic[1]}${domestic[2]!.padStart(13, '0')}${domestic[3]}`
    : text.replace(/-/g, '').toUpperCase();
};

/** "170003006937000260" → "170-30069370002-60"; anything else is returned as it is. */
export const formatBankAccountNumber = (canonical: string): string => {
  const match = /^(\d{3})0*(\d+)(\d{2})$/.exec(canonical);
  return match && canonical.length === 18 ? `${match[1]}-${match[2]}-${match[3]}` : canonical;
};

export const SHARED_TREASURY_ACCOUNT_NUMBER = '840-0000000001620-21';

export const isSharedTreasuryAccountNumber = (value: string | null | undefined): boolean =>
  canonicalBankAccountNumber(value) === canonicalBankAccountNumber(SHARED_TREASURY_ACCOUNT_NUMBER);

export const BANK_ACCOUNT_FORMAT_MESSAGE = 'Unesite domaći račun (000-0000000000000-00) ili IBAN.';

export const bankAccountNumberSchema = z
  .string()
  .trim()
  .max(40, 'Broj računa sme imati najviše 40 karaktera.')
  .transform(normalizeBankAccountInput)
  .refine(isBankAccountNumber, { message: BANK_ACCOUNT_FORMAT_MESSAGE });

export const bankAccountWriteSchema = z.object({
  accountNumber: bankAccountNumberSchema,
});
