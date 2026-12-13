import { z } from 'zod';

import { PAGINATION_DEFAULTS } from '../constants';
import {
  DRIVER_STATUSES,
  EMPLOYMENT_TYPES,
  ID_CARD_NUMBER_LENGTH,
  isMechanicOnlyJobTitle,
  JOB_TITLE_MAX_LENGTH,
} from '../types/driver';
import { SORT_ORDERS } from './file';

export const DRIVER_LIST_KINDS = ['all', 'employees', 'mechanics'] as const;
export type DriverListKind = (typeof DRIVER_LIST_KINDS)[number];

export const driverStatusSchema = z.enum(DRIVER_STATUSES);
export const employmentTypeSchema = z.enum(EMPLOYMENT_TYPES);

export const driverIdSchema = z.string().trim().min(1).max(64);

export const driverIdParamsSchema = z.object({ id: driverIdSchema });

export type DriverIdParams = z.infer<typeof driverIdParamsSchema>;

const requiredText = (label: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, `${label} je obavezno.`)
    .max(max, `${label} sme imati najviše ${max} karaktera.`);

const optionalText = (max: number) =>
  z
    .union([z.string().trim().max(max), z.literal(''), z.null()])
    .optional()
    .transform((value) => (value ? value : null));

export const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum mora biti u formatu dd.mm.gggg.')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Unesite ispravan datum.');

/**
 * JMBG, date of birth, ID card: may be empty for a mechanic. Accepts null too, because the form
 * sends the already-parsed output (empty becomes null) and the API parses it again.
 */
const emptyableText = z
  .union([z.string(), z.null()])
  .optional()
  .transform((value) => value?.trim() ?? '');

/** Text that may stay empty for a mechanic; required for everyone else (checked below). */
const textForDriversOnly = (label: string, max: number) =>
  z.string().trim().max(max, `${label} sme imati najviše ${max} karaktera.`);

export const driverWriteSchema = z
  .object({
    firstName: requiredText('Ime', 80),
    lastName: requiredText('Prezime', 80),
    // jmbg, dateOfBirth, education, ID card, licences: required for everyone except an employee
    // who is only the mechanic (see `isMechanicOnlyJobTitle` and the refinement below).
    jmbg: emptyableText,
    dateOfBirth: emptyableText,
    residencePlace: requiredText('Mesto prebivališta', 120),
    // Optional — not every driver's street address is on hand yet, but once
    // saved it auto-fills the Ugovor o radu / Obrazac MA generators.
    residenceAddress: optionalText(160),
    educationLevel: textForDriversOnly('Stručna sprema', 80),
    idCardNumber: emptyableText,
    // No strict format enforced — sources disagree on the exact pattern, so
    // this only guards against obviously-wrong input (empty or absurdly long).
    drivingLicenseNumber: textForDriversOnly('Broj vozačke dozvole', 15),
    // Stored as one comma-separated string (e.g. "B, C, CE"). 120 covers every
    // known category selected at once with room to spare — see driver.ts types.
    drivingLicenseCategory: textForDriversOnly('Kategorija vozačke dozvole', 120),
    licenseNumber: textForDriversOnly('Broj licence', 40),
    phone: requiredText('Telefon', 40),
    // Optional — most drivers don't have or use one. Format is only enforced
    // when something is actually entered.
    email: z
      .union([
        z
          .string()
          .trim()
          .max(120, 'Email sme imati najviše 120 karaktera.')
          .email('Unesite ispravan email.')
          .transform((value) => value.toLowerCase()),
        z.literal(''),
        z.null(),
      ])
      .optional()
      .transform((value) => (value ? value : null)),
    // Stored as one comma-separated string (e.g. two driver posts at once).
    jobTitle: requiredText('Radno mesto', JOB_TITLE_MAX_LENGTH),
    status: driverStatusSchema,
    employmentType: employmentTypeSchema,
  })
  .superRefine((value, ctx) => {
    const optional = isMechanicOnlyJobTitle(value.jobTitle);
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });

    // A value that was entered must be valid even when the field is optional.
    if (value.jmbg ? !/^\d{13}$/.test(value.jmbg) : !optional) {
      issue('jmbg', 'JMBG mora imati tačno 13 cifara.');
    }

    if (value.dateOfBirth ? !isoDateSchema.safeParse(value.dateOfBirth).success : !optional) {
      issue('dateOfBirth', 'Unesite ispravan datum rođenja.');
    }

    if (
      value.idCardNumber
        ? !new RegExp(`^\\d{${ID_CARD_NUMBER_LENGTH}}$`).test(value.idCardNumber)
        : !optional
    ) {
      issue('idCardNumber', `Broj lične karte mora imati tačno ${ID_CARD_NUMBER_LENGTH} cifara.`);
    }

    if (!optional) {
      const required: Array<[keyof typeof value, string]> = [
        ['educationLevel', 'Stručna sprema je obavezno.'],
        ['drivingLicenseNumber', 'Broj vozačke dozvole je obavezno.'],
        ['drivingLicenseCategory', 'Kategorija vozačke dozvole je obavezno.'],
        ['licenseNumber', 'Broj licence je obavezno.'],
      ];

      for (const [field, message] of required) {
        if (!value[field]) {
          issue(field, message);
        }
      }
    }
  })
  .transform((value) => ({
    ...value,
    jmbg: value.jmbg || null,
    dateOfBirth: value.dateOfBirth || null,
  }));

export type DriverWriteInput = z.input<typeof driverWriteSchema>;
export type DriverWriteRequest = z.output<typeof driverWriteSchema>;

export const DRIVER_SORT_FIELDS = ['lastName', 'createdAt', 'status'] as const;

export type DriverSortField = (typeof DRIVER_SORT_FIELDS)[number];

export const listDriversQuerySchema = z.object({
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
  sortBy: z.enum(DRIVER_SORT_FIELDS).default('lastName'),
  sortOrder: z.enum(SORT_ORDERS).default('asc'),
  status: driverStatusSchema.optional(),
  /**
   * `employees`: everyone except mechanics who do not drive (they live in the Majstori tab).
   * `mechanics`: only those with the mechanic's job title. `all` by default.
   */
  kind: z.enum(DRIVER_LIST_KINDS).default('all'),
});

export type ListDriversQuery = z.output<typeof listDriversQuerySchema>;
export type ListDriversQueryInput = z.input<typeof listDriversQuerySchema>;

/** Filters for the unpaged picker list (`GET /drivers/options`). */
export const driverOptionsQuerySchema = listDriversQuerySchema.pick({ status: true, kind: true });

export type DriverOptionsQuery = z.output<typeof driverOptionsQuerySchema>;
export type DriverOptionsQueryInput = z.input<typeof driverOptionsQuerySchema>;
