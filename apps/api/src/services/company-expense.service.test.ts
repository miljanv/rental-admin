import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock, findSupplierIdByName } = vi.hoisted(() => ({
  prismaMock: {
    companyExpense: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    vehicle: { findUnique: vi.fn(), findFirst: vi.fn() },
    vatReturn: { findFirst: vi.fn() },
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

import {
  createCompanyExpense,
  deleteCompanyExpense,
  updateCompanyExpense,
} from './company-expense.service';
import { parseSearchAmount } from '../utils/search-amount';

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
  prismaMock.vatReturn.findFirst.mockResolvedValue(null);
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

describe('filed VAT period', () => {
  const filedOctober = {
    year: 2026,
    month: 10,
    filedAt: new Date('2026-11-15T00:00:00.000Z'),
  };

  beforeEach(() => {
    prismaMock.companyExpense.findUnique.mockResolvedValue(record);
    prismaMock.vatReturn.findFirst.mockImplementation(
      async ({ where }: { where: { OR: { year: number; month: number }[] } }) =>
        where.OR.some((period) => period.year === 2026 && period.month === 10)
          ? filedOctober
          : null,
    );
  });

  it('refuses a new bill in a month whose VAT return was filed', async () => {
    await expect(createCompanyExpense(input)).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining('PDV prijava za 10/2026 je podneta 15.11.2026.'),
    });
    expect(prismaMock.companyExpense.create).not.toHaveBeenCalled();
  });

  it('lets a filed month keep bills paid in cash, which are not in the VAT report', async () => {
    await createCompanyExpense({ ...input, paymentMethod: 'CASH' });

    expect(prismaMock.companyExpense.create).toHaveBeenCalled();
  });

  it('allows an edit that leaves the VAT alone', async () => {
    await updateCompanyExpense('exp-1', { ...input, description: 'Filter vazduha' });

    expect(prismaMock.vatReturn.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.companyExpense.update).toHaveBeenCalled();
  });

  it('refuses a changed VAT amount or a move out of the filed month', async () => {
    await expect(
      updateCompanyExpense('exp-1', { ...input, vatAmount: 210, amountWithVat: 1_210 }),
    ).rejects.toMatchObject({ statusCode: 409 });
    await expect(
      updateCompanyExpense('exp-1', { ...input, supplyDate: '2026-11-02' }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.companyExpense.update).not.toHaveBeenCalled();
  });

  it('refuses deleting a bill of the filed month', async () => {
    await expect(deleteCompanyExpense('exp-1')).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.companyExpense.delete).not.toHaveBeenCalled();
  });
});

describe('parseSearchAmount', () => {
  it('reads amounts the way the office types them', () => {
    expect(parseSearchAmount('185.000,00')).toEqual({ gte: 184999.995, lt: 185000.005 });
    expect(parseSearchAmount('185.000')).toEqual({ gte: 185000, lt: 185001 });
    expect(parseSearchAmount('185000')).toEqual({ gte: 185000, lt: 185001 });
    expect(parseSearchAmount('7481,82 RSD')).toMatchObject({ gte: 7481.815 });
  });

  it('does not treat text or an invoice number with letters as an amount', () => {
    expect(parseSearchAmount('OMV')).toBeNull();
    expect(parseSearchAmount('DASH-T-001')).toBeNull();
  });
});
