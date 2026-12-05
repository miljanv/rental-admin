import { z } from 'zod';

/** Blank means "not entered"; stored as null. */
const optionalText = (schema: z.ZodString) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    schema.nullable().default(null),
  );

const text = (label: string, max: number) =>
  optionalText(z.string().trim().max(max, `${label} sme imati najviše ${max} karaktera.`));

export const companyProfileWriteSchema = z.object({
  legalName: text('Naziv firme', 120),
  fullLegalName: text('Pun poslovni naziv', 250),
  address: text('Adresa', 200),
  postalCode: optionalText(
    z
      .string()
      .trim()
      .regex(/^\d{5}$/, 'Poštanski broj mora imati 5 cifara.'),
  ),
  city: text('Mesto', 80),
  municipality: text('Opština', 80),
  taxId: optionalText(
    z
      .string()
      .trim()
      .regex(/^\d{9}$/, 'PIB mora imati tačno 9 cifara.'),
  ),
  registrationNumber: optionalText(
    z
      .string()
      .trim()
      .regex(/^\d{8}$/, 'Matični broj mora imati tačno 8 cifara.'),
  ),
  phone: optionalText(
    z
      .string()
      .trim()
      .max(40, 'Telefon sme imati najviše 40 karaktera.')
      .regex(/^[+\d\s/()-]+$/, 'Telefon sme sadržati samo cifre, razmake i + / ( ) -.'),
  ),
  email: optionalText(z.string().trim().max(254).email('Unesite ispravnu e-mail adresu.')),
  directorName: text('Ime direktora', 120),
  directorTitle: text('Funkcija', 60),
  activity: text('Delatnost', 120),
  /** Uploaded stamp image (PNG/JPEG); null removes the stamp. */
  stampFileId: z.string().trim().min(1).max(64).nullable().default(null),
});

export type CompanyProfileWriteInput = z.input<typeof companyProfileWriteSchema>;
export type CompanyProfileWriteRequest = z.output<typeof companyProfileWriteSchema>;
