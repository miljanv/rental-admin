import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock, findSupplierIdByName } = vi.hoisted(() => ({
  prismaMock: {
    companyExpense: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    vehicle: { findUnique: vi.fn(), findFirst: vi.fn() },
  },
  findSupplierIdByName: vi.fn(),
}));

vi.mock('../config/prisma', () => ({ prisma: prismaMock }));
vi.mock('../utils/tenant-context', () => ({ requireOrganizationId: () => 'org-test' }));
vi.mock('../utils/settled-document', () => ({ assertDocumentHasNoAllocations: vi.fn() }));
vi.mock('../utils/opening-cutover', () => ({ assertAfterOpeningCutover: vi.fn() }));
vi.mock('./audit.service', () => ({ recordAuditEvent: vi.fn() }));
vi.mock('./supplier.service', () => ({
  findSupplierIdByName,
  listSupplierNames: vi.fn(),
  mergeSupplierNames: vi.fn(),
}));
vi.mock('./finance-posting.service', () => ({ deleteOperationalPosting: vi.fn() }));
vi.mock('./finance-reconciliation.service', () => ({ repostInvoiceCoveredSource: vi.fn() }));

import { createCompanyExpense, updateCompanyExpense } from './company-expense.service';

const input = {
  issuedAt: '2026-10-05',
  supplyDate: '2026-10-05',
  invoiceNumber: ' R-17 ',
  dueDate: '2026-11-04',
  supplier: 'Auto delovi',
  description: 'Filter ulja',
  amountWithoutVat: 1_000,
  vatAmount: 200,
  amountWithVat: 1_200,
  paymentMethod: 'ACCOUNT' as const,
  scope: 'COMMON' as const,
  vehicleId: null,
  odometerKm: null,
};

const record = {
  id: 'exp-1',
  issuedAt: new Date('2026-10-05T00:00:00.000Z'),
  supplyDate: new Date('2026-10-05T00:00:00.000Z'),
  invoiceNumber: 'R-17',
  supplier: 'Auto delovi',
  description: 'Filter ulja',
  amount: 1_200,
  amountWithoutVat: 1_000,
  vatAmount: 200,
  amountWithVat: 1_200,
  paymentMethod: 'ACCOUNT',
  scope: 'COMMON',
  vehicleId: null,
  vehicle: null,
  odometerKm: null,
  dueDate: new Date('2026-11-04T00:00:00.000Z'),
  sefPurchaseStatus: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

beforeEach(() => {
  vi.clearAllMocks();
  findSupplierIdByName.mockResolvedValue('sup-1');
  prismaMock.companyExpense.findFirst.mockResolvedValue(null);
  prismaMock.companyExpense.create.mockResolvedValue(record);
  prismaMock.companyExpense.update.mockResolvedValue(record);
});

describe('duplicate supplier invoice', () => {
  it('saves the due date and looks for the same number of that supplier in that year', async () => {
    const result = await createCompanyExpense(input);

    expect(result.dueDate).toBe('2026-11-04');
    expect(prismaMock.companyExpense.findFirst).toHaveBeenCalledWith({
      where: {
        invoiceNumber: { equals: 'R-17', mode: 'insensitive' },
        issuedAt: {
          gte: new Date('2026-01-01T00:00:00.000Z'),
          lte: new Date('2026-12-31T00:00:00.000Z'),
        },
        supplierId: 'sup-1',
      },
      select: { issuedAt: true, supplier: true },
    });
  });

  it('refuses the same bill entered twice', async () => {
    prismaMock.companyExpense.findFirst.mockResolvedValue({
      issuedAt: new Date('2026-10-01T00:00:00.000Z'),
      supplier: 'Auto delovi',
    });

    await expect(createCompanyExpense(input)).rejects.toMatchObject({
      statusCode: 409,
      message: 'Račun broj R-17 dobavljača Auto delovi je već unet (datum računa 2026-10-01).',
    });
    expect(prismaMock.companyExpense.create).not.toHaveBeenCalled();
  });

  it('does not check a bill without a number', async () => {
    await createCompanyExpense({ ...input, invoiceNumber: null });

    expect(prismaMock.companyExpense.findFirst).not.toHaveBeenCalled();
  });

  it('lets an existing bill be edited without re-checking its own number', async () => {
    prismaMock.companyExpense.findUnique.mockResolvedValue(record);

    await updateCompanyExpense('exp-1', { ...input, description: 'Filter vazduha' });

    expect(prismaMock.companyExpense.findFirst).not.toHaveBeenCalled();
  });

  it('checks a changed number, leaving the bill itself out', async () => {
    prismaMock.companyExpense.findUnique.mockResolvedValue(record);

    await updateCompanyExpense('exp-1', { ...input, invoiceNumber: 'R-18' });

    expect(prismaMock.companyExpense.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: { not: 'exp-1' },
          invoiceNumber: { equals: 'R-18', mode: 'insensitive' },
        }),
      }),
    );
  });
});
