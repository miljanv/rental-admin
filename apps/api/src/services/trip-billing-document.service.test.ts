import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock, txMock, unscopedMock } = vi.hoisted(() => {
  const txMock = {
    $queryRaw: vi.fn(),
    tripBillingDocument: {
      create: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
    },
    trip: { findUnique: vi.fn(), update: vi.fn() },
  };

  return {
    txMock,
    prismaMock: {
      $transaction: vi.fn(async (run: (tx: typeof txMock) => unknown) => run(txMock)),
      tripBillingDocument: { findFirst: vi.fn() },
    },
    unscopedMock: { organization: { findUnique: vi.fn() } },
  };
});

vi.mock('../config/prisma', () => ({ prisma: prismaMock, prismaUnscoped: unscopedMock }));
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
  unscopedMock.organization.findUnique.mockResolvedValue({ sefInvoiceSeries: null });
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

describe('ensureRacunNumber with a firm invoice series', () => {
  const createdNumber = () =>
    (txMock.tripBillingDocument.create.mock.calls[0]![0] as { data: { documentNumber: string } })
      .data.documentNumber;

  beforeEach(() => {
    unscopedMock.organization.findUnique.mockResolvedValue({ sefInvoiceSeries: 'RN002' });
    txMock.tripBillingDocument.create.mockImplementation(async ({ data }) => ({
      id: 'doc-new',
      documentNumber: data.documentNumber,
    }));
  });

  it('uses the series number the office typed as RN broj', async () => {
    txMock.trip.findUnique.mockResolvedValue({ referenceNumber: '26-RN002000423' });
    txMock.tripBillingDocument.findFirst.mockResolvedValue(null);

    await expect(ensureRacunNumber('trip-1', issuedAt)).resolves.toBe('26-RN002000423');
    expect(txMock.$queryRaw).not.toHaveBeenCalled();
    expect(txMock.trip.update).not.toHaveBeenCalled();
  });

  it('continues after the highest number in use and writes it as RN broj', async () => {
    txMock.trip.findUnique.mockResolvedValue({ referenceNumber: null });
    txMock.$queryRaw
      .mockResolvedValueOnce([{ highest: 423 }])
      .mockResolvedValueOnce([{ lastNumber: 424 }]);

    await expect(ensureRacunNumber('trip-1', issuedAt)).resolves.toBe('26-RN002000424');
    expect(createdNumber()).toBe('26-RN002000424');
    // Only this year's numbers of the series count; the counter never goes below them.
    const [, ...highestValues] = txMock.$queryRaw.mock.calls[0] as [TemplateStringsArray];
    expect(highestValues).toContain('^26-RN002([0-9]{6})$');
    const [counterSql, ...counterValues] = txMock.$queryRaw.mock.calls[1] as [
      TemplateStringsArray,
      ...unknown[],
    ];
    expect(counterSql.join('?')).toContain('GREATEST');
    expect(counterValues).toEqual(['org-test', 2026, 424]);
    expect(txMock.trip.update).toHaveBeenCalledWith({
      where: { id: 'trip-1' },
      data: { referenceNumber: '26-RN002000424' },
    });
  });

  it('keeps an RN broj outside the series and does not reuse a number another document has', async () => {
    txMock.trip.findUnique.mockResolvedValue({ referenceNumber: '358-2026' });
    txMock.$queryRaw
      .mockResolvedValueOnce([{ highest: null }])
      .mockResolvedValueOnce([{ lastNumber: 1 }]);

    await expect(ensureRacunNumber('trip-1', issuedAt)).resolves.toBe('26-RN002000001');
    expect(txMock.trip.update).not.toHaveBeenCalled();

    vi.clearAllMocks();
    unscopedMock.organization.findUnique.mockResolvedValue({ sefInvoiceSeries: 'RN002' });
    prismaMock.tripBillingDocument.findFirst.mockResolvedValue(null);
    txMock.trip.findUnique.mockResolvedValue({ referenceNumber: '26-RN002000423' });
    txMock.tripBillingDocument.findFirst.mockResolvedValue({ id: 'doc-other' });
    txMock.$queryRaw
      .mockResolvedValueOnce([{ highest: 423 }])
      .mockResolvedValueOnce([{ lastNumber: 424 }]);

    await expect(ensureRacunNumber('trip-1', issuedAt)).resolves.toBe('26-RN002000424');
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
