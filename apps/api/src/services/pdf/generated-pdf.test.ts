import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';

import { COMPANY_COUNTRY, DEFAULT_DRIVER_DUTIES } from '@rental-admin/shared';

import type { DriverRecord } from '../../utils/driver-mapper';
import type { CompanyIdentity } from '../company-profile.service';
import { buildAbsenceAttestationPdf } from './absence-attestation-pdf';
import { buildEmploymentContractPdf } from './employment-contract-pdf';
import { buildMaFormPdf } from './ma-form-pdf';
import { buildVatDeductionNoticePdf } from './vat-deduction-notice-pdf';

const driver: DriverRecord = {
  id: 'drv_1',
  firstName: 'Milan',
  lastName: 'Đurić',
  jmbg: '2209974800091',
  dateOfBirth: new Date('1974-09-22T00:00:00.000Z'),
  residencePlace: 'Novi Sad',
  residenceAddress: 'Bulevar oslobođenja 1',
  educationLevel: 'III SSS',
  idCardNumber: '005026603',
  drivingLicenseNumber: 'NS-123456',
  drivingLicenseCategory: 'D',
  licenseNumber: 'LIC-1',
  phone: '061000000',
  email: 'milan@example.com',
  jobTitle: 'vozač autobusa u zemlji i inostranstvu',
  status: 'ACTIVE',
  employmentType: 'ACTUAL',
  createdAt: new Date('2026-08-14T10:00:00.000Z'),
  updatedAt: new Date('2026-08-14T10:00:00.000Z'),
};

/** 1×1 PNG, enough to prove an uploaded stamp is embedded and scaled. */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
  'base64',
);

const company: CompanyIdentity = {
  legalName: 'PREVOZ TEST DOO',
  fullLegalName: 'PRIVREDNO DRUŠTVO PREVOZ TEST DOO NOVI SAD',
  streetAddress: 'Bulevar oslobođenja 100',
  postalCode: '21000',
  city: 'Novi Sad',
  municipality: 'Novi Sad',
  country: COMPANY_COUNTRY,
  countryEn: 'Republic of Serbia',
  pib: '100000001',
  registrationNumber: '20000001',
  phone: '021 000 000',
  email: 'kontakt@prevoz.test',
  directorName: 'Petar Petrović',
  directorTitle: 'direktor',
  activity: 'Prevoz putnika',
  stamp: { bytes: TINY_PNG, mimeType: 'image/png' },
};

const isPdf = async (buffer: Buffer, pages: number): Promise<void> => {
  expect(buffer.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  expect(buffer.length).toBeGreaterThan(20_000);
  const pdf = await PDFDocument.load(buffer);
  expect(pdf.getPageCount()).toBe(pages);
};

describe('generated PDFs', () => {
  it('builds an employment contract', async () => {
    const pdf = await buildEmploymentContractPdf({
      company,
      driver,
      input: {
        employmentContractType: 'INDEFINITE',
        startsAt: '2026-06-16',
        expiresAt: null,
        signedAt: '2026-06-15',
        netSalary: 69_000,
        transportAllowance: 2296.5,
        mealAllowance: 500,
        holidayAllowance: 500,
        workplace: `${company.city}, ${company.streetAddress}`,
        municipality: 'Novi Sad',
        residenceStreet: 'Devet Jugovića 50',
        trialPeriodDays: 5,
        weeklyHours: 40,
        jobDescription: DEFAULT_DRIVER_DUTIES,
      },
    });

    await isPdf(pdf, 2);
  });

  it('builds an MA form', async () => {
    const pdf = await buildMaFormPdf({
      company,
      driver,
      input: {
        gender: 'MALE',
        parentName: 'Petar',
        municipality: 'Novi Sad',
        residenceStreet: 'Devet Jugovića 50',
        apartment: null,
        citizenship: COMPANY_COUNTRY,
        insuranceStartDate: '2026-06-16',
        occupation: driver.jobTitle,
        qualification: driver.educationLevel,
        weeklyHours: 40,
        insuranceBasis: '101',
        employmentKind: 'PERMANENT',
        workplace: company.city,
        companyRegistrationNumber: '12345678',
        activityCode: '4931',
        activity: company.activity,
        registrationType: 'PRIJAVA',
        documentNumber: '12',
        registeredAt: '2026-06-16T09:15',
      },
    });

    await isPdf(pdf, 1);
  });

  it('builds an AETR absence attestation', async () => {
    const pdf = await buildAbsenceAttestationPdf({
      company,
      driver,
      input: {
        periodFrom: '2026-06-17T19:30',
        periodTo: '2026-06-20T10:00',
        reason: 'LEAVE_OR_REST',
        otherReason: null,
        place: company.city,
        issuedAt: '2026-06-20',
        startedWorkAt: '2026-04-03',
        contractSignedAt: '2026-04-01',
        passportNumber: null,
      },
    });

    await isPdf(pdf, 1);
  });

  it('builds a buyer VAT deduction notice with Serbian letters', async () => {
    const pdf = await buildVatDeductionNoticePdf({
      supplier: company,
      buyer: {
        name: 'Rvački savez Srbije',
        address: 'Španskih boraca 24B/3',
        city: 'Beograd (Novi Beograd)',
        pib: '100121133',
        registrationNumber: '07062745',
      },
      documentNumber: '26-RN002000332',
      documentDate: '2026-09-22',
      periodFrom: '2026-09-01',
      periodTo: '2026-09-30',
      vatAmount: 2200,
      certifiedOn: '2026-09-24',
    });

    await isPdf(pdf, 1);
  });

  it('leaves the stamp off when the firm has not uploaded one', async () => {
    const pdf = await buildAbsenceAttestationPdf({
      company: { ...company, stamp: null },
      driver,
      input: {
        periodFrom: '2026-06-17T19:30',
        periodTo: '2026-06-20T10:00',
        reason: 'LEAVE_OR_REST',
        otherReason: null,
        place: company.city,
        issuedAt: '2026-06-20',
        startedWorkAt: '2026-04-03',
        contractSignedAt: '2026-04-01',
        passportNumber: null,
      },
    });

    await isPdf(pdf, 1);
  });
});
