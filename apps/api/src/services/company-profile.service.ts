import {
  COMPANY_COUNTRY,
  COMPANY_COUNTRY_EN,
  COMPANY_PROFILE_FIELD_LABELS,
  isCompanyStampMimeType,
  missingCompanyProfileFields,
  type CompanyProfileDto,
  type CompanyProfileWriteRequest,
  type CompanyStampMimeType,
} from '@rental-admin/shared';

import { prisma } from '../config/prisma';
import { badRequest } from '../utils/app-error';
import { logger } from '../utils/logger';
import { requireOrganizationId } from '../utils/tenant-context';
import { deleteAttachedFile } from './file-attachment.service';
import * as storage from './storage.service';

const profileSelect = {
  legalName: true,
  fullLegalName: true,
  address: true,
  postalCode: true,
  city: true,
  municipality: true,
  taxId: true,
  registrationNumber: true,
  phone: true,
  email: true,
  directorName: true,
  directorTitle: true,
  activity: true,
  stampFileId: true,
} as const;

type ProfileRecord = Awaited<ReturnType<typeof loadProfileRecord>>;

const loadProfileRecord = async () =>
  prisma.organization.findUniqueOrThrow({
    where: { id: requireOrganizationId() },
    select: profileSelect,
  });

/** The stamp row, only while it is an uploaded image of this organization. */
const findStampFile = async (fileId: string | null) => {
  if (!fileId) {
    return null;
  }

  const file = await prisma.fileObject.findUnique({ where: { id: fileId } });

  return file && file.status === 'UPLOADED' && isCompanyStampMimeType(file.mimeType) ? file : null;
};

const toCompanyProfileDto = async (record: ProfileRecord): Promise<CompanyProfileDto> => {
  const { stampFileId, ...fields } = record;
  const stamp = await findStampFile(stampFileId);

  return {
    ...fields,
    stamp: stamp
      ? { id: stamp.id, originalName: stamp.originalName, mimeType: stamp.mimeType }
      : null,
  };
};

export const getCompanyProfile = async (): Promise<CompanyProfileDto> =>
  toCompanyProfileDto(await loadProfileRecord());

export const updateCompanyProfile = async (
  input: CompanyProfileWriteRequest,
): Promise<CompanyProfileDto> => {
  const current = await loadProfileRecord();

  if (input.stampFileId && input.stampFileId !== current.stampFileId) {
    // The tenant scope already limits this lookup to the caller's organization.
    if (!(await findStampFile(input.stampFileId))) {
      throw badRequest('Pečat mora biti otpremljena PNG ili JPG slika.');
    }
  }

  const record = await prisma.organization.update({
    where: { id: requireOrganizationId() },
    data: input,
    select: profileSelect,
  });

  if (current.stampFileId && current.stampFileId !== record.stampFileId) {
    await deleteAttachedFile(current.stampFileId);
  }

  logger.info('Company profile updated', { organizationId: requireOrganizationId() });

  return toCompanyProfileDto(record);
};

/** Name for report headers: the document name when entered, otherwise the firm's account name. */
export const getCompanyDisplayName = async (): Promise<string> => {
  const organization = await prisma.organization.findUniqueOrThrow({
    where: { id: requireOrganizationId() },
    select: { name: true, legalName: true },
  });

  return organization.legalName?.trim() || organization.name;
};

/** Everything a generated document prints about the firm that issues it. */
export interface CompanyIdentity {
  legalName: string;
  fullLegalName: string;
  streetAddress: string;
  postalCode: string;
  city: string;
  municipality: string;
  country: string;
  countryEn: string;
  pib: string;
  registrationNumber: string;
  phone: string;
  email: string;
  directorName: string;
  directorTitle: string;
  activity: string;
  stamp: { bytes: Buffer; mimeType: CompanyStampMimeType } | null;
}

const loadStamp = async (fileId: string | null): Promise<CompanyIdentity['stamp']> => {
  const file = await findStampFile(fileId);

  if (!file || !isCompanyStampMimeType(file.mimeType)) {
    return null;
  }

  const bytes = await storage.getObjectBytes(file.storageKey);

  if (!bytes) {
    logger.warn('Company stamp object is missing', { fileId: file.id });
    return null;
  }

  return { bytes, mimeType: file.mimeType };
};

/**
 * Loads the issuing firm for a document. Refuses while required fields are blank, so no
 * document goes out with an empty or foreign identity. A missing stamp only leaves it off.
 */
export const loadCompanyIdentity = async (): Promise<CompanyIdentity> => {
  const record = await loadProfileRecord();
  const profile = await toCompanyProfileDto(record);
  const missing = missingCompanyProfileFields(profile);

  if (missing.length > 0) {
    throw badRequest(
      `Podaci firme nisu potpuni (${missing
        .map((field) => COMPANY_PROFILE_FIELD_LABELS[field])
        .join(', ')}). Unesite ih u Podešavanja → Podaci firme.`,
    );
  }

  const text = (value: string | null): string => value?.trim() ?? '';

  return {
    legalName: text(record.legalName),
    fullLegalName: text(record.fullLegalName) || text(record.legalName),
    streetAddress: text(record.address),
    postalCode: text(record.postalCode),
    city: text(record.city),
    municipality: text(record.municipality) || text(record.city),
    country: COMPANY_COUNTRY,
    countryEn: COMPANY_COUNTRY_EN,
    pib: text(record.taxId),
    registrationNumber: text(record.registrationNumber),
    phone: text(record.phone),
    email: text(record.email),
    directorName: text(record.directorName),
    directorTitle: text(record.directorTitle) || 'direktor',
    activity: text(record.activity),
    stamp: await loadStamp(record.stampFileId),
  };
};
