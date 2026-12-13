import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock, txMock } = vi.hoisted(() => {
  const txMock = {
    $queryRaw: vi.fn(),
    tripBillingDocument: { create: vi.fn(), findMany: vi.fn(), update: vi.fn() },
  };

  return {
    txMock,
    prismaMock: {
      $transaction: vi.fn(async (run: (tx: typeof txMock) => unknown) => run(txMock)),
      tripBillingDocument: { findFirst: vi.fn() },
    },
  };
});

vi.mock('../config/prisma', () => ({ prisma: prismaMock }));
vi.mock('../utils/tenant-context', () => ({ requireOrganizationId: () => 'org-test' }));
vi.mock('./audit.service', () => ({ recordAuditEvent: vi.fn() }));
vi.mock('./company-profile.service', () => ({ loadCompanyIdentity: vi.fn() }));
vi.mock('./pdf/trip-billing-document-pdf', () => ({ buildTripBillingDocumentPdf: vi.fn() }));
vi.mock('./file.service', () => ({}));

import { ensureRacunNumber, voidTripDocuments } from './trip-billing-document.service';

const issuedAt = new Date('2026-12-13T00:00:00.000Z');

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.tripBillingDocument.findFirst.mockResolvedValue(null);
});

describe('ensureRacunNumber', () => {
  it('keeps the number a trip already has', async () => {
    prismaMock.tripBillingDocument.findFirst.mockResolvedValue({
      id: 'doc-1',
      documentNumber: 'RC-2026-0004',
    });

    await expect(ensureRacunNumber('trip-1', issuedAt)).resolves.toBe('RC-2026-0004');
    expect(txMock.$queryRaw).not.toHaveBeenCalled();
  });

  it("takes the next number from the firm's counter and saves it in the same transaction", async () => {
    txMock.$queryRaw.mockResolvedValue([{ lastNumber: 9 }]);
    txMock.tripBillingDocument.create.mockImplementation(async ({ data }) => ({
      id: 'doc-new',
      documentNumber: data.documentNumber,
    }));

    await expect(ensureRacunNumber('trip-1', issuedAt)).resolves.toBe('RC-2026-0009');
    expect(txMock.tripBillingDocument.create).toHaveBeenCalledWith({
      data: {
        organizationId: 'org-test',
        tripId: 'trip-1',
        type: 'RACUN',
        documentNumber: 'RC-2026-0009',
        issuedAt,
      },
      select: { id: true, documentNumber: true },
    });
    // The counter is bumped for this firm, type and year, starting after any number already used.
    const [sql, ...values] = txMock.$queryRaw.mock.calls[0] as [TemplateStringsArray, ...unknown[]];
    expect(sql.join('?')).toContain('ON CONFLICT ("organizationId", "type", "year")');
    expect(values).toEqual(['org-test', 'RACUN', 2026, 'org-test', 'RC-2026-%']);
  });

  it('hands back the winning row when two requests number the same trip at once', async () => {
    txMock.$queryRaw.mockResolvedValue([{ lastNumber: 10 }]);
    txMock.tripBillingDocument.create.mockRejectedValue({ code: 'P2002' });
    prismaMock.tripBillingDocument.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'doc-other', documentNumber: 'RC-2026-0009' });

    await expect(ensureRacunNumber('trip-1', issuedAt)).resolves.toBe('RC-2026-0009');
  });
});

describe('voidTripDocuments', () => {
  it("keeps the documents with the buyer's name and returns the Račun numbers", async () => {
    txMock.tripBillingDocument.findMany.mockResolvedValue([
      {
        id: 'doc-pr',
        tripId: 'trip-1',
        type: 'PREDRACUN',
        documentNumber: 'PR-2026-0002',
        trip: { clientName: 'Ivana Ilić', partner: null },
      },
      {
        id: 'doc-rc',
        tripId: 'trip-1',
        type: 'RACUN',
        documentNumber: 'RC-2026-0005',
        trip: { clientName: null, partner: { type: 'COMPANY', companyName: 'Alfa d.o.o.' } },
      },
    ]);

    const voided = await voidTripDocuments(txMock as never, ['trip-1']);

    expect(txMock.tripBillingDocument.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tripId: { in: ['trip-1'] }, voidedAt: null } }),
    );
    expect(txMock.tripBillingDocument.update).toHaveBeenCalledWith({
      where: { id: 'doc-pr' },
      data: { voidedAt: expect.any(Date), customerName: 'Ivana Ilić' },
    });
    expect(txMock.tripBillingDocument.update).toHaveBeenCalledWith({
      where: { id: 'doc-rc' },
      data: { voidedAt: expect.any(Date), customerName: 'Alfa d.o.o.' },
    });
    expect(voided).toEqual([{ id: 'doc-rc', tripId: 'trip-1', documentNumber: 'RC-2026-0005' }]);
  });

  it('does nothing without trips', async () => {
    await expect(voidTripDocuments(txMock as never, [])).resolves.toEqual([]);
    expect(txMock.tripBillingDocument.findMany).not.toHaveBeenCalled();
  });
});
