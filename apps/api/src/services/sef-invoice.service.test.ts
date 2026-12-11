import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  prisma: {
    trip: { findUnique: vi.fn(), findMany: vi.fn() },
    partner: { findUnique: vi.fn(), update: vi.fn() },
    tripBillingDocument: { findFirst: vi.fn() },
    sefInvoice: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  },
  client: {
    uploadSalesInvoiceUbl: vi.fn(),
    getSalesInvoice: vi.fn(),
    cancelSalesInvoice: vi.fn(),
    stornoSalesInvoice: vi.fn(),
    checkSefCompany: vi.fn(),
  },
  findJbkjs: vi.fn(),
  loadSefConfiguration: vi.fn(),
  getCompanyProfile: vi.fn(),
  ensureRacunNumber: vi.fn(),
}));

vi.mock('../config/prisma', () => ({ prisma: mocks.prisma, prismaUnscoped: mocks.prisma }));
vi.mock('./audit.service', () => ({ recordAuditEvent: vi.fn() }));
vi.mock('./sef.service', () => ({ loadSefConfiguration: mocks.loadSefConfiguration }));
vi.mock('./company-profile.service', () => ({ getCompanyProfile: mocks.getCompanyProfile }));
vi.mock('./sef-budget-register', () => ({ findJbkjs: mocks.findJbkjs }));
vi.mock('./trip-billing-document.service', () => ({ ensureRacunNumber: mocks.ensureRacunNumber }));
vi.mock('./sef-client', async (importOriginal) => ({
  ...(await importOriginal<typeof SefClientModule>()),
  ...mocks.client,
}));

import { runWithTenant } from '../utils/tenant-context';
import type * as SefClientModule from './sef-client';
import { recordAuditEvent } from './audit.service';
import { SefApiError } from './sef-client';
import {
  belgradeToday,
  cancelSefInvoice,
  previewTripSefInvoice,
  sendTripSefInvoice,
  toSefInvoiceStatus,
} from './sef-invoice.service';

const asFirm = <T>(work: () => Promise<T>): Promise<T> =>
  runWithTenant({ userId: 'usr_1', organizationId: 'org_1' }, work);

const day = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);

const trip = {
  id: 'trip-1',
  departureDate: day('2026-12-08'),
  returnDate: null,
  origin: 'Novi Sad',
  destination: 'Beograd',
  status: 'COMPLETED',
  paymentMethod: 'ACCOUNT',
  invoicedAt: day('2026-12-10'),
  invoiceSupplyDate: day('2026-12-08'),
  invoiceDescription: null,
  priceIncludesVat: false,
  invoiceDomesticAmount: 10000,
  invoiceForeignAmount: null,
  invoiceExtraAmount: null,
  invoiceExtraDescription: null,
  invoiceNetAmount: 10000,
  invoiceVatAmount: 1000,
  invoiceGrossAmount: 11000,
  invoiceCurrency: 'RSD',
  invoiceGroupId: null,
  partnerId: 'partner-1',
};

const row = (overrides: Record<string, unknown> = {}) => ({
  id: 'sef-1',
  targetType: 'TRIP',
  targetId: 'trip-1',
  invoiceNumber: 'RC-2026-0007',
  environment: 'DEMO',
  requestId: 'req-old',
  status: 'PENDING',
  sefSalesInvoiceId: null,
  lastError: null,
  netAmount: 10000,
  vatAmount: 1000,
  grossAmount: 11000,
  sentAt: null,
  statusCheckedAt: null,
  cancelComment: null,
  stornoNumber: null,
  stornoComment: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  sentBy: null,
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.prisma.trip.findUnique.mockResolvedValue({ id: 'trip-1', invoiceGroupId: null });
  mocks.prisma.trip.findMany.mockResolvedValue([trip]);
  mocks.prisma.partner.findUnique.mockResolvedValue({
    id: 'partner-1',
    type: 'FACTORY',
    companyName: 'OMV Srbija doo',
    firstName: null,
    lastName: null,
    address: 'Omladinskih brigada 90a',
    city: 'Novi Beograd',
    pib: '101987198',
    registrationNumber: '17321480',
    jbkjs: null,
  });
  mocks.prisma.partner.update.mockResolvedValue({});
  mocks.prisma.sefInvoice.findFirst.mockResolvedValue(null);
  mocks.prisma.sefInvoice.findMany.mockResolvedValue([]);
  mocks.prisma.sefInvoice.create.mockImplementation(({ data }) => Promise.resolve(row(data)));
  mocks.prisma.sefInvoice.update.mockImplementation(({ data }) => Promise.resolve(row(data)));
  mocks.loadSefConfiguration.mockResolvedValue({
    environment: 'DEMO',
    apiKey: 'key-1',
    keyProblem: null,
    bankAccount: '160-0000000123456-78',
    paymentDays: 15,
  });
  mocks.getCompanyProfile.mockResolvedValue({
    legalName: 'RENTAL TRAVEL DOO',
    fullLegalName: 'RENTAL TRAVEL DOO NOVI SAD',
    address: 'Mornarska 57',
    postalCode: '21000',
    city: 'Novi Sad',
    municipality: null,
    taxId: '114113688',
    registrationNumber: '21973181',
    phone: null,
    email: null,
    directorName: 'Petar Petrović',
    directorTitle: null,
    activity: null,
    stamp: null,
  });
  mocks.ensureRacunNumber.mockResolvedValue('RC-2026-0007');
  mocks.client.checkSefCompany.mockResolvedValue('REGISTERED');
  mocks.client.uploadSalesInvoiceUbl.mockResolvedValue({
    invoiceId: '5764773',
    salesInvoiceId: '5896433',
    purchaseInvoiceId: '5764773',
  });
  mocks.client.getSalesInvoice.mockResolvedValue({ status: 'Sending', comment: null });
});

describe('toSefInvoiceStatus', () => {
  it("maps SEF's statuses and keeps unknown ones visible", () => {
    expect(toSefInvoiceStatus('OverDue')).toBe('OVERDUE');
    expect(toSefInvoiceStatus('Sent')).toBe('SENT');
    expect(toSefInvoiceStatus('Whatever')).toBe('UNKNOWN');
    expect(toSefInvoiceStatus(null)).toBeNull();
  });
});

describe('belgradeToday', () => {
  it('uses the Serbian calendar day, not UTC', () => {
    expect(belgradeToday(new Date('2026-12-10T23:30:00Z'))).toBe('2026-12-11');
  });
});

const noReferences = { contractNumber: null, orderNumber: null };

describe('sendTripSefInvoice', () => {
  it('writes the row first, sends with a new requestId and stores what SEF answered', async () => {
    const result = await asFirm(() => sendTripSefInvoice('trip-1', noReferences));

    const created = mocks.prisma.sefInvoice.create.mock.calls[0]![0].data;
    const upload = mocks.client.uploadSalesInvoiceUbl.mock.calls[0]!;
    expect(created).toMatchObject({
      organizationId: 'org_1',
      targetType: 'TRIP',
      targetId: 'trip-1',
      invoiceNumber: 'RC-2026-0007',
      status: 'PENDING',
      grossAmount: 11000,
    });
    expect(upload[1].requestId).toBe(created.requestId);
    expect(upload[1].xml).toContain(`<cbc:IssueDate>${belgradeToday()}</cbc:IssueDate>`);
    expect(upload[1].sendToCir).toBe(false);
    expect(upload[1].xml).not.toContain('JBKJS');
    expect(result.status).toBe('SENDING');
    expect(result.sefSalesInvoiceId).toBe('5896433');
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'SEF_INVOICE_SENT', entityType: 'SefInvoice' }),
    );
  });

  it('refuses before calling SEF when the buyer is not on SEF', async () => {
    mocks.client.checkSefCompany.mockResolvedValue('NOT_REGISTERED');

    await expect(asFirm(() => sendTripSefInvoice('trip-1', noReferences))).rejects.toThrow(
      'Kupac nije registrovan na SEF-u',
    );
    expect(mocks.client.uploadSalesInvoiceUbl).not.toHaveBeenCalled();
    expect(mocks.prisma.sefInvoice.create).not.toHaveBeenCalled();
  });

  it('refuses a second send while one stands on SEF', async () => {
    mocks.prisma.sefInvoice.findMany.mockResolvedValue([row({ status: 'SENT' })]);

    await expect(asFirm(() => sendTripSefInvoice('trip-1', noReferences))).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(mocks.client.uploadSalesInvoiceUbl).not.toHaveBeenCalled();
  });

  it('keeps PENDING with the same requestId when SEF does not answer, and reuses it next time', async () => {
    mocks.client.uploadSalesInvoiceUbl.mockRejectedValueOnce(
      new SefApiError(null, 'SEF nije odgovorio na vreme. Pokušajte ponovo.'),
    );

    await expect(asFirm(() => sendTripSefInvoice('trip-1', noReferences))).rejects.toMatchObject({
      statusCode: 502,
    });
    const failed = mocks.prisma.sefInvoice.update.mock.calls.at(-1)![0].data;
    expect(failed.status).toBe('PENDING');
    expect(failed.lastError).toContain('SEF neće dobiti isti račun dvaput');

    const firstRequestId = mocks.prisma.sefInvoice.create.mock.calls[0]![0].data.requestId;
    mocks.prisma.sefInvoice.findMany.mockResolvedValue([
      row({ requestId: firstRequestId, status: 'PENDING', lastError: failed.lastError }),
    ]);

    await asFirm(() => sendTripSefInvoice('trip-1', noReferences));

    expect(mocks.client.uploadSalesInvoiceUbl.mock.calls[1]![1].requestId).toBe(firstRequestId);
    expect(mocks.prisma.sefInvoice.create).toHaveBeenCalledTimes(1);
  });

  it('marks a refused upload FAILED and retries it with a new requestId and the same number', async () => {
    mocks.client.uploadSalesInvoiceUbl.mockRejectedValueOnce(
      new SefApiError(400, 'SEF je odbio zahtev: Bad buyer'),
    );

    await expect(asFirm(() => sendTripSefInvoice('trip-1', noReferences))).rejects.toThrow(
      'Bad buyer',
    );
    expect(mocks.prisma.sefInvoice.update.mock.calls.at(-1)![0].data.status).toBe('FAILED');

    mocks.prisma.sefInvoice.findMany.mockResolvedValue([
      row({ requestId: 'req-old', status: 'FAILED', lastError: 'Bad buyer' }),
    ]);
    await asFirm(() => sendTripSefInvoice('trip-1', noReferences));

    const retry = mocks.prisma.sefInvoice.update.mock.calls.find(
      (call) => call[0].data.status === 'PENDING',
    )![0].data;
    expect(retry.requestId).not.toBe('req-old');
    expect(retry.invoiceNumber).toBe('RC-2026-0007');
  });

  it('gives a new number after a cancelled invoice, because SEF refuses duplicates', async () => {
    mocks.prisma.sefInvoice.findMany.mockResolvedValue([row({ status: 'CANCELLED' })]);

    await asFirm(() => sendTripSefInvoice('trip-1', noReferences));

    expect(mocks.prisma.sefInvoice.create.mock.calls[0]![0].data.invoiceNumber).toBe(
      'RC-2026-0007-2',
    );
  });
});

describe('public institution buyer', () => {
  const school = {
    id: 'partner-1',
    type: 'SCHOOL',
    companyName: 'OŠ Svetozar Miletić',
    firstName: null,
    lastName: null,
    address: 'Školska 1',
    city: 'Novi Sad',
    pib: '101456803',
    registrationNumber: '08050481',
    jbkjs: null,
  };

  beforeEach(() => {
    mocks.prisma.partner.findUnique.mockResolvedValue(school);
    mocks.client.checkSefCompany.mockResolvedValue('BUDGET_USER');
    mocks.findJbkjs.mockResolvedValue({ kind: 'FOUND', jbkjs: '01244', name: 'OŠ' });
  });

  it('finds the JBKJS on SEF, prefills the last contract number, and asks for one', async () => {
    mocks.prisma.sefInvoice.findFirst.mockResolvedValue({
      contractNumber: '404-12/2026',
      orderNumber: null,
    });

    const preview = await asFirm(() => previewTripSefInvoice('trip-1'));

    expect(preview.buyer).toMatchObject({ budgetUser: true, jbkjs: '01244' });
    expect(preview.references).toEqual({ contractNumber: '404-12/2026', orderNumber: null });
    expect(preview.problems).toEqual([]);
    expect(mocks.prisma.sefInvoice.findFirst.mock.calls[0]![0].where.partnerId).toBe('partner-1');

    await expect(asFirm(() => sendTripSefInvoice('trip-1', noReferences))).rejects.toThrow(
      'upišite broj ugovora ili broj narudžbenice',
    );
    expect(mocks.client.uploadSalesInvoiceUbl).not.toHaveBeenCalled();
  });

  it('sends with JBKJS, contract number and CRF, then saves the JBKJS on the partner', async () => {
    await asFirm(() =>
      sendTripSefInvoice('trip-1', { contractNumber: '404-12/2026', orderNumber: null }),
    );

    const upload = mocks.client.uploadSalesInvoiceUbl.mock.calls[0]![1];
    expect(upload.sendToCir).toBe(true);
    expect(upload.xml).toContain('<cbc:ID>JBKJS:01244</cbc:ID>');
    expect(upload.xml).toContain(
      '<cac:ContractDocumentReference><cbc:ID>404-12/2026</cbc:ID></cac:ContractDocumentReference>',
    );
    expect(mocks.prisma.sefInvoice.create.mock.calls[0]![0].data).toMatchObject({
      partnerId: 'partner-1',
      contractNumber: '404-12/2026',
      orderNumber: null,
    });
    expect(mocks.prisma.partner.update).toHaveBeenCalledWith({
      where: { id: 'partner-1' },
      data: { jbkjs: '01244' },
    });
  });

  it("uses the partner's own JBKJS without the register", async () => {
    mocks.prisma.partner.findUnique.mockResolvedValue({ ...school, jbkjs: '01244' });
    mocks.client.checkSefCompany.mockResolvedValue('REGISTERED');

    await asFirm(() =>
      sendTripSefInvoice('trip-1', { contractNumber: null, orderNumber: 'NAR-1' }),
    );

    expect(mocks.client.checkSefCompany.mock.calls[0]![1]).toMatchObject({ jbkjs: '01244' });
    expect(mocks.findJbkjs).not.toHaveBeenCalled();
    expect(mocks.prisma.partner.update).not.toHaveBeenCalled();
    expect(mocks.client.uploadSalesInvoiceUbl.mock.calls[0]![1].sendToCir).toBe(true);
  });

  it('blocks a JBKJS SEF does not know, and says when the register is still loading', async () => {
    mocks.prisma.partner.findUnique.mockResolvedValue({ ...school, jbkjs: '99999' });
    mocks.client.checkSefCompany.mockResolvedValue('NOT_REGISTERED');

    expect((await asFirm(() => previewTripSefInvoice('trip-1'))).problems).toEqual([
      'SEF ne prepoznaje kupca sa JBKJS 99999. Proverite JBKJS na partneru.',
    ]);

    mocks.prisma.partner.findUnique.mockResolvedValue(school);
    mocks.client.checkSefCompany.mockResolvedValue('BUDGET_USER');
    mocks.findJbkjs.mockResolvedValue({ kind: 'LOADING' });

    const loading = await asFirm(() => previewTripSefInvoice('trip-1'));
    expect(loading.buyer.jbkjsLookupPending).toBe(true);
    expect(loading.problems[0]).toContain('Tražim njegov JBKJS');
  });
});

describe('cancelSefInvoice', () => {
  it('cancels only before the buyer answers', async () => {
    mocks.prisma.sefInvoice.findUnique.mockResolvedValue(
      row({ status: 'APPROVED', sefSalesInvoiceId: '5896433' }),
    );

    await expect(asFirm(() => cancelSefInvoice('sef-1', 'Pogrešna cena'))).rejects.toThrow(
      'Prihvaćen račun se stornira',
    );
    expect(mocks.client.cancelSalesInvoice).not.toHaveBeenCalled();
  });

  it('sends the reason to SEF and stores the new status', async () => {
    mocks.prisma.sefInvoice.findUnique.mockResolvedValue(
      row({ status: 'SENT', sefSalesInvoiceId: '5896433' }),
    );
    mocks.client.cancelSalesInvoice.mockResolvedValue({ status: 'Cancelled', comment: null });

    const result = await asFirm(() => cancelSefInvoice('sef-1', 'Pogrešna cena'));

    expect(mocks.client.cancelSalesInvoice.mock.calls[0]![1]).toEqual({
      salesInvoiceId: '5896433',
      comment: 'Pogrešna cena',
    });
    expect(result.status).toBe('CANCELLED');
  });
});
