/** Stamp image formats pdf-lib can embed. */
export const COMPANY_STAMP_MIME_TYPES = ['image/png', 'image/jpeg'] as const;

export type CompanyStampMimeType = (typeof COMPANY_STAMP_MIME_TYPES)[number];

export const isCompanyStampMimeType = (value: string): value is CompanyStampMimeType =>
  (COMPANY_STAMP_MIME_TYPES as readonly string[]).includes(value);

/**
 * The firm's identity as printed on its documents (contracts, MA form, AETR attestation,
 * invoices, travel orders). Each organization enters its own in Podešavanja.
 */
export interface CompanyProfileDto {
  /** Short name on documents, e.g. "PREVOZ DOO". Required before documents can be generated. */
  legalName: string | null;
  /** Full registered name (APR) for Obrazac M-A; falls back to `legalName`. */
  fullLegalName: string | null;
  /** Street and number. */
  address: string | null;
  postalCode: string | null;
  city: string | null;
  municipality: string | null;
  taxId: string | null;
  registrationNumber: string | null;
  phone: string | null;
  email: string | null;
  directorName: string | null;
  directorTitle: string | null;
  activity: string | null;
  stamp: { id: string; originalName: string; mimeType: string } | null;
}

/** Fields every generated document needs; the API refuses to generate until they are set. */
export const COMPANY_PROFILE_REQUIRED_FIELDS = [
  'legalName',
  'address',
  'postalCode',
  'city',
  'taxId',
  'registrationNumber',
  'directorName',
] as const satisfies readonly (keyof CompanyProfileDto)[];

export const COMPANY_PROFILE_FIELD_LABELS: Record<
  (typeof COMPANY_PROFILE_REQUIRED_FIELDS)[number],
  string
> = {
  legalName: 'naziv firme',
  address: 'adresa',
  postalCode: 'poštanski broj',
  city: 'mesto',
  taxId: 'PIB',
  registrationNumber: 'matični broj',
  directorName: 'ime direktora',
};

export const missingCompanyProfileFields = (
  profile: CompanyProfileDto,
): (typeof COMPANY_PROFILE_REQUIRED_FIELDS)[number][] =>
  COMPANY_PROFILE_REQUIRED_FIELDS.filter((field) => !profile[field]?.trim());
