import { describe, expect, it } from 'vitest';

import { missingCompanyProfileFields, type CompanyProfileDto } from '../types/company-profile';
import { companyProfileWriteSchema } from './company-profile';

describe('companyProfileWriteSchema', () => {
  it('stores blank fields as null', () => {
    const result = companyProfileWriteSchema.parse({ legalName: '  ', city: ' Novi Sad ' });

    expect(result.legalName).toBeNull();
    expect(result.city).toBe('Novi Sad');
    expect(result.stampFileId).toBeNull();
  });

  it('checks PIB, matični broj and postal code formats', () => {
    const result = companyProfileWriteSchema.safeParse({
      taxId: '12345',
      registrationNumber: '1234567',
      postalCode: '210',
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual([
      'postalCode',
      'taxId',
      'registrationNumber',
    ]);
  });
});

describe('missingCompanyProfileFields', () => {
  const complete: CompanyProfileDto = {
    legalName: 'PREVOZ DOO',
    fullLegalName: null,
    address: 'Bulevar 1',
    postalCode: '21000',
    city: 'Novi Sad',
    municipality: null,
    taxId: '100000001',
    registrationNumber: '20000001',
    phone: null,
    email: null,
    directorName: 'Petar Petrović',
    directorTitle: 'direktor',
    activity: null,
    stamp: null,
  };

  it('is empty for a complete profile', () => {
    expect(missingCompanyProfileFields(complete)).toEqual([]);
  });

  it('lists blank required fields', () => {
    expect(missingCompanyProfileFields({ ...complete, taxId: null, city: ' ' })).toEqual([
      'city',
      'taxId',
    ]);
  });
});
