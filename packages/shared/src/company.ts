/**
 * Employer identity used on generated employment contracts, MA forms and AETR
 * attestations. This is company data, not a driver's personal record.
 */
export const COMPANY = {
  legalName: 'PANONIJA PREVOZ DOO',
  streetAddress: 'Bulevar oslobođenja 100',
  streetAddressShort: 'Bulevar oslobođenja 100',
  postalCode: '21000',
  city: 'Novi Sad',
  country: 'Republika Srbija',
  countryEn: 'Republic of Serbia',
  pib: '100000001',
  registrationNumber: '20000001',
  phoneIntl: '00381 21 000 000',
  email: 'kontakt@panonijaprevoz.rs',
  directorName: 'Petar Petrović',
  directorTitle: 'direktor',
  activity: 'Prevoz putnika',
} as const;

export const DEFAULT_DRIVER_DUTIES =
  'što podrazumeva prevoz putnika i robe sa jednog odredišta na drugo, većinom vozilom koje je u vlasništvu firme. Odgovornost vozača je da pripremi vozila, praćenje potrebe servisiranja, utovar/istovar robe, kontrola robe i putnika, izveštavanje o prevozu, prevoz ljudi, naplata vožnje.';
