import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock, storageMock, deleteAttachedFileMock } = vi.hoisted(() => ({
  prismaMock: {
    organization: { findUniqueOrThrow: vi.fn(), update: vi.fn() },
    fileObject: { findUnique: vi.fn() },
  },
  storageMock: { getObjectBytes: vi.fn() },
  deleteAttachedFileMock: vi.fn(),
}));

vi.mock('../config/prisma', () => ({ prisma: prismaMock, prismaUnscoped: prismaMock }));
vi.mock('../utils/tenant-context', () => ({ requireOrganizationId: () => 'org_1' }));
vi.mock('./storage.service', () => storageMock);
vi.mock('./file-attachment.service', () => ({ deleteAttachedFile: deleteAttachedFileMock }));

import { companyProfileWriteSchema } from '@rental-admin/shared';

import { loadCompanyIdentity, updateCompanyProfile } from './company-profile.service';

const profile = (overrides: Record<string, unknown> = {}) => ({
  legalName: 'PREVOZ DOO',
  fullLegalName: null,
  address: 'Bulevar oslobođenja 100',
  postalCode: '21000',
  city: 'Novi Sad',
  municipality: null,
  taxId: '100000001',
  registrationNumber: '20000001',
  phone: null,
  email: null,
  directorName: 'Petar Petrović',
  directorTitle: null,
  activity: 'Prevoz putnika',
  stampFileId: null,
  ...overrides,
});

const stampFile = (overrides: Record<string, unknown> = {}) => ({
  id: 'file_stamp',
  originalName: 'pecat.png',
  mimeType: 'image/png',
  status: 'UPLOADED',
  storageKey: 'uploads/pecat.png',
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('loadCompanyIdentity', () => {
  it('refuses to generate while required firm data is missing', async () => {
    prismaMock.organization.findUniqueOrThrow.mockResolvedValue(
      profile({ taxId: null, directorName: ' ' }),
    );

    await expect(loadCompanyIdentity()).rejects.toThrow(/PIB, ime direktora/);
  });

  it('fills fallbacks and loads the uploaded stamp', async () => {
    prismaMock.organization.findUniqueOrThrow.mockResolvedValue(
      profile({ stampFileId: 'file_stamp' }),
    );
    prismaMock.fileObject.findUnique.mockResolvedValue(stampFile());
    storageMock.getObjectBytes.mockResolvedValue(Buffer.from('png'));

    const company = await loadCompanyIdentity();

    expect(company.fullLegalName).toBe('PREVOZ DOO');
    expect(company.municipality).toBe('Novi Sad');
    expect(company.directorTitle).toBe('direktor');
    expect(company.stamp).toEqual({ bytes: Buffer.from('png'), mimeType: 'image/png' });
    expect(storageMock.getObjectBytes).toHaveBeenCalledWith('uploads/pecat.png');
  });

  it('leaves the stamp off when the stored file is not an image', async () => {
    prismaMock.organization.findUniqueOrThrow.mockResolvedValue(
      profile({ stampFileId: 'file_stamp' }),
    );
    prismaMock.fileObject.findUnique.mockResolvedValue(stampFile({ mimeType: 'application/pdf' }));

    expect((await loadCompanyIdentity()).stamp).toBeNull();
    expect(storageMock.getObjectBytes).not.toHaveBeenCalled();
  });
});

describe('updateCompanyProfile', () => {
  it('rejects a stamp that is not an uploaded PNG or JPG', async () => {
    prismaMock.organization.findUniqueOrThrow.mockResolvedValue(profile());
    prismaMock.fileObject.findUnique.mockResolvedValue(stampFile({ mimeType: 'application/pdf' }));

    await expect(
      updateCompanyProfile(companyProfileWriteSchema.parse({ stampFileId: 'file_pdf' })),
    ).rejects.toThrow(/PNG ili JPG/);
    expect(prismaMock.organization.update).not.toHaveBeenCalled();
  });

  it('deletes the previous stamp file when it is replaced', async () => {
    prismaMock.organization.findUniqueOrThrow.mockResolvedValue(
      profile({ stampFileId: 'file_old' }),
    );
    prismaMock.fileObject.findUnique.mockResolvedValue(stampFile({ id: 'file_new' }));
    prismaMock.organization.update.mockResolvedValue(profile({ stampFileId: 'file_new' }));

    const result = await updateCompanyProfile(
      companyProfileWriteSchema.parse({ ...profile(), stampFileId: 'file_new' }),
    );

    expect(prismaMock.organization.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'org_1' } }),
    );
    expect(deleteAttachedFileMock).toHaveBeenCalledWith('file_old');
    expect(result.stamp?.id).toBe('file_new');
  });
});
