import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  prisma: {
    $transaction: vi.fn(),
    trip: { findUnique: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
    partner: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    tripBillingDocument: { findFirst: vi.fn() },
    vatReturn: { findFirst: vi.fn() },
    sefInvoice: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
    },
  },
  client: {
    uploadSalesInvoiceUbl: vi.fn(),
    getSalesInvoice: vi.fn(),
    getSalesInvoiceXml: vi.fn(),
    cancelSalesInvoice: vi.fn(),
    stornoSalesInvoice: vi.fn(),
    checkSefCompany: vi.fn(),
    listSalesInvoiceChanges: vi.fn(),
  },
  findJbkjs: vi.fn(),
  loadSefConfiguration: vi.fn(),
  getCompanyProfile: vi.fn(),
  ensureRacunNumber: vi.fn(),
  takeSeriesNumber: vi.fn(),
  peekSeriesNumber: vi.fn(),
  loadCompanyIdentity: vi.fn(),
  buildVatDeductionNoticePdf: vi.fn(),
}));

vi.mock('../config/prisma', () => ({ prisma: mocks.prisma, prismaUnscoped: mocks.prisma }));
vi.mock('./audit.service', () => ({ recordAuditEvent: vi.fn() }));
vi.mock('./sef.service', () => ({ loadSefConfiguration: mocks.loadSefConfiguration }));
vi.mock('./company-profile.service', () => ({
  getCompanyProfile: mocks.getCompanyProfile,
  loadCompanyIdentity: mocks.loadCompanyIdentity,
}));
vi.mock('./pdf/vat-deduction-notice-pdf', () => ({
  buildVatDeductionNoticePdf: mocks.buildVatDeductionNoticePdf,
}));
vi.mock('./sef-budget-register', () => ({ findJbkjs: mocks.findJbkjs }));
vi.mock('./trip-billing-document.service', () => ({
  ensureRacunNumber: mocks.ensureRacunNumber,
  takeSeriesNumber: mocks.takeSeriesNumber,
  peekSeriesNumber: mocks.peekSeriesNumber,
}));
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
  listSefSalesInvoices,
  previewTripSefInvoice,
  refreshOpenSefInvoices,
  syncSefInvoiceStatusChanges,
  sendTripSefInvoice,
  toSefInvoiceStatus,
  stornoSefInvoice,
  getSefVatDeductionNoticePdf,
  getSefSalesInvoicePdf,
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
    expect(upload[1].xml).toContain('<cbc:PaymentID>2026-0007</cbc:PaymentID>');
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

  it('refuses a send of the same invoice while another one is still on its way', async () => {
    let finishUpload: (value: unknown) => void = () => undefined;
    const original = mocks.client.uploadSalesInvoiceUbl.getMockImplementation();
    mocks.client.uploadSalesInvoiceUbl.mockImplementationOnce(
      (...args: unknown[]) =>
        new Promise((resolve) => {
          finishUpload = () => resolve(original?.(...args));
        }),
    );

    const first = asFirm(() => sendTripSefInvoice('trip-1', noReferences));
    await vi.waitFor(() => expect(mocks.client.uploadSalesInvoiceUbl).toHaveBeenCalledTimes(1));

    await expect(asFirm(() => sendTripSefInvoice('trip-1', noReferences))).rejects.toMatchObject({
      statusCode: 409,
    });
    finishUpload(undefined);
    await expect(first).resolves.toMatchObject({ invoiceNumber: 'RC-2026-0007' });
    expect(mocks.prisma.sefInvoice.create).toHaveBeenCalledTimes(1);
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
    // The buyer still pays against the trip's RC number.
    expect(mocks.client.uploadSalesInvoiceUbl.mock.calls[0]![1].xml).toContain(
      '<cbc:PaymentID>2026-0007</cbc:PaymentID>',
    );
  });
});

describe('sendTripSefInvoice with a firm invoice series', () => {
  const withReferenceNumber = (referenceNumber: string | null) =>
    mocks.prisma.trip.findUnique.mockImplementation(({ select }) =>
      Promise.resolve(
        select?.referenceNumber ? { referenceNumber } : { id: 'trip-1', invoiceGroupId: null },
      ),
    );
  const sentNumber = () => mocks.prisma.sefInvoice.create.mock.calls[0]![0].data.invoiceNumber;

  beforeEach(() => {
    mocks.loadSefConfiguration.mockResolvedValue({
      environment: 'DEMO',
      apiKey: 'key-1',
      keyProblem: null,
      bankAccount: '160-0000000123456-78',
      paymentDays: 15,
      invoiceSeries: 'RN002',
    });
    mocks.prisma.$transaction.mockImplementation((run: (tx: unknown) => unknown) =>
      run(mocks.prisma),
    );
    mocks.takeSeriesNumber.mockResolvedValue('26-RN002000424');
    mocks.peekSeriesNumber.mockResolvedValue('26-RN002000424');
  });

  it("sends under the trip's RN broj when it is a number of the series, quoted as poziv na broj", async () => {
    withReferenceNumber('26-RN002000423');

    await asFirm(() => sendTripSefInvoice('trip-1', noReferences));

    expect(sentNumber()).toBe('26-RN002000423');
    expect(mocks.takeSeriesNumber).not.toHaveBeenCalled();
    expect(mocks.client.uploadSalesInvoiceUbl.mock.calls[0]![1].xml).toContain(
      '<cbc:PaymentID>26-RN002000423</cbc:PaymentID>',
    );
  });

  it('gives a stornoed RC invoice the next series number and writes it as RN broj', async () => {
    withReferenceNumber(null);
    mocks.ensureRacunNumber.mockResolvedValue('RC-2026-0004');
    mocks.prisma.sefInvoice.findMany.mockResolvedValue([
      row({ status: 'STORNO', invoiceNumber: 'RC-2026-0004' }),
    ]);

    await asFirm(() => sendTripSefInvoice('trip-1', noReferences));

    expect(sentNumber()).toBe('26-RN002000424');
    expect(mocks.prisma.trip.updateMany).toHaveBeenCalledWith({
      where: {
        id: { in: ['trip-1'] },
        OR: [
          { referenceNumber: null },
          { referenceNumber: '' },
          { referenceNumber: { in: ['RC-2026-0004'] } },
        ],
      },
      data: { referenceNumber: '26-RN002000424' },
    });
  });

  it('never sends a cancelled series number again, nor one another invoice used', async () => {
    withReferenceNumber('26-RN002000423');
    mocks.prisma.sefInvoice.findMany.mockResolvedValue([
      row({ status: 'CANCELLED', invoiceNumber: '26-RN002000423' }),
    ]);

    await asFirm(() => sendTripSefInvoice('trip-1', noReferences));
    expect(sentNumber()).toBe('26-RN002000424');

    vi.mocked(mocks.prisma.sefInvoice.create).mockClear();
    mocks.prisma.sefInvoice.findMany.mockResolvedValue([]);
    mocks.prisma.sefInvoice.findFirst.mockResolvedValue({ id: 'sef-other' });

    await asFirm(() => sendTripSefInvoice('trip-1', noReferences));
    expect(sentNumber()).toBe('26-RN002000424');
  });

  it('shows the next series number in the preview without taking it', async () => {
    withReferenceNumber(null);
    mocks.prisma.tripBillingDocument.findFirst.mockResolvedValue(null);

    const preview = await asFirm(() => previewTripSefInvoice('trip-1'));

    expect(preview.invoiceNumber).toBe('26-RN002000424');
    expect(mocks.peekSeriesNumber).toHaveBeenCalled();
    expect(mocks.takeSeriesNumber).not.toHaveBeenCalled();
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

describe('listSefSalesInvoices', () => {
  const failed = row({
    id: 'sef-old',
    status: 'MISTAKE',
    partnerId: 'partner-1',
    createdAt: new Date('2026-12-11T10:00:00Z'),
  });
  const resent = row({
    id: 'sef-new',
    status: 'SENT',
    invoiceNumber: 'RC-2026-0007-1',
    partnerId: 'partner-1',
    createdAt: new Date('2026-12-12T10:00:00Z'),
  });

  beforeEach(() => {
    mocks.prisma.trip.findMany.mockResolvedValue([
      {
        id: 'trip-1',
        invoiceGroupId: null,
        referenceNumber: 'RN-7',
        clientName: null,
        partnerId: 'partner-1',
      },
    ]);
    mocks.prisma.partner.findMany.mockResolvedValue([
      {
        id: 'partner-1',
        type: 'COMPANY',
        companyName: 'OŠ Svetozar Miletić',
        firstName: null,
        lastName: null,
      },
    ]);
  });

  it('marks an attempt that was sent again and names the buyer and the trip', async () => {
    mocks.prisma.sefInvoice.findMany
      .mockResolvedValueOnce([resent, failed])
      .mockResolvedValueOnce([resent, failed]);
    mocks.prisma.sefInvoice.count.mockResolvedValue(2);

    const { invoices, pagination } = await asFirm(() =>
      listSefSalesInvoices({ page: 1, limit: 20, filter: 'ALL' }),
    );

    expect(pagination).toEqual({ page: 1, limit: 20, total: 2, totalPages: 1 });
    expect(invoices.map((invoice) => [invoice.id, invoice.superseded])).toEqual([
      ['sef-new', false],
      ['sef-old', true],
    ]);
    expect(invoices[0]).toMatchObject({
      buyerName: 'OŠ Svetozar Miletić',
      tripId: 'trip-1',
      tripReferenceNumber: 'RN-7',
      tripCount: 1,
    });
  });

  it('leaves a failure that was already sent again out of "Traže pažnju"', async () => {
    mocks.prisma.sefInvoice.findMany
      .mockResolvedValueOnce([failed])
      .mockResolvedValueOnce([resent, failed]);

    const { invoices, pagination } = await asFirm(() =>
      listSefSalesInvoices({ page: 1, limit: 20, filter: 'ATTENTION' }),
    );

    expect(invoices).toEqual([]);
    expect(pagination.total).toBe(0);
    expect(mocks.prisma.sefInvoice.findMany.mock.calls[0]?.[0]).toMatchObject({
      where: { status: { in: ['MISTAKE', 'REJECTED', 'FAILED', 'UNKNOWN'] } },
    });
  });
});

describe('refreshOpenSefInvoices', () => {
  it('saves new statuses and keeps going when one invoice cannot be read', async () => {
    mocks.prisma.sefInvoice.findMany.mockResolvedValue([
      { id: 'a', status: 'SENDING', sefSalesInvoiceId: '1' },
      { id: 'b', status: 'SENDING', sefSalesInvoiceId: '2' },
      { id: 'c', status: 'SENT', sefSalesInvoiceId: '3' },
    ]);
    mocks.client.getSalesInvoice
      .mockResolvedValueOnce({ status: 'Mistake', comment: null })
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce({ status: 'Sent', comment: null });

    await expect(asFirm(() => refreshOpenSefInvoices())).resolves.toEqual({
      checked: 2,
      changed: 1,
    });
    expect(mocks.prisma.sefInvoice.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'a' },
        data: expect.objectContaining({ status: 'MISTAKE' }),
      }),
    );
  });
});

describe('syncSefInvoiceStatusChanges', () => {
  const now = new Date('2026-12-12T10:00:00Z');
  const event = (salesInvoiceId: string, status: string, at: string) => ({
    eventId: 1,
    salesInvoiceId,
    status,
    comment: null,
    occurredAt: new Date(at),
  });

  it('reads logged invoices live from SEF, so an older logged status never wins', async () => {
    mocks.client.listSalesInvoiceChanges.mockResolvedValueOnce([]).mockResolvedValueOnce([
      // Logged yesterday as Sent; SEF says Approved now.
      event('100', 'Sent', '2026-12-11T09:00:00Z'),
      event('999', 'Approved', '2026-12-11T09:00:00Z'),
    ]);
    mocks.prisma.sefInvoice.findMany.mockResolvedValue([
      { id: 'a', status: 'SENT', sefSalesInvoiceId: '100', statusCheckedAt: null },
    ]);
    mocks.client.getSalesInvoice.mockResolvedValue({ status: 'Approved', comment: null });

    await expect(asFirm(() => syncSefInvoiceStatusChanges(now))).resolves.toEqual({
      changed: 1,
    });
    expect(mocks.client.listSalesInvoiceChanges.mock.calls.map((call) => call[1])).toEqual([
      '2026-12-10',
      '2026-12-11',
    ]);
    expect(mocks.client.getSalesInvoice).toHaveBeenCalledTimes(1);
    expect(mocks.prisma.sefInvoice.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'a' },
        data: expect.objectContaining({ status: 'APPROVED' }),
      }),
    );
  });

  it('skips an invoice already read from SEF well after its logged change', async () => {
    mocks.client.listSalesInvoiceChanges
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([event('100', 'Sent', '2026-12-11T09:00:00Z')]);
    mocks.prisma.sefInvoice.findMany.mockResolvedValue([
      {
        id: 'a',
        status: 'APPROVED',
        sefSalesInvoiceId: '100',
        statusCheckedAt: new Date('2026-12-12T09:00:00Z'),
      },
    ]);

    await expect(asFirm(() => syncSefInvoiceStatusChanges(now))).resolves.toEqual({
      changed: 0,
    });
    expect(mocks.client.getSalesInvoice).not.toHaveBeenCalled();
    expect(mocks.prisma.sefInvoice.update).not.toHaveBeenCalled();
  });

  it('does nothing for a firm without a usable key', async () => {
    mocks.loadSefConfiguration.mockResolvedValueOnce({
      environment: 'DEMO',
      apiKey: null,
      keyProblem: 'Prvo unesite i sačuvajte SEF API ključ.',
      bankAccount: null,
      paymentDays: 15,
    });

    await expect(asFirm(() => syncSefInvoiceStatusChanges())).resolves.toEqual({ changed: 0 });
    expect(mocks.client.listSalesInvoiceChanges).not.toHaveBeenCalled();
  });
});

describe('rejected or stornoed invoices', () => {
  it('takes the trip out of finance when SEF reports the buyer rejected it', async () => {
    mocks.prisma.sefInvoice.findMany.mockResolvedValue([
      { id: 'a', status: 'SENT', sefSalesInvoiceId: '1', targetType: 'TRIP', targetId: 'trip-1' },
      { id: 'b', status: 'SENT', sefSalesInvoiceId: '2', targetType: 'TRIP', targetId: 'trip-2' },
    ]);
    mocks.prisma.trip.updateMany.mockResolvedValue({ count: 1 });
    mocks.client.getSalesInvoice
      .mockResolvedValueOnce({ status: 'Rejected', comment: 'Pogrešan iznos' })
      .mockResolvedValueOnce({ status: 'Approved', comment: null });

    await asFirm(() => refreshOpenSefInvoices());

    expect(mocks.prisma.trip.updateMany).toHaveBeenCalledTimes(1);
    expect(mocks.prisma.trip.updateMany).toHaveBeenCalledWith({
      where: { id: 'trip-1', invoiceVoidedAt: null },
      data: { invoiceVoidedAt: expect.any(Date), invoiceVoidStatus: 'REJECTED' },
    });
  });

  it('leaves the new invoice alone when a replaced storno is read again', async () => {
    mocks.client.listSalesInvoiceChanges
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { eventId: 1, salesInvoiceId: '1', status: 'Storno', comment: null, occurredAt: null },
      ]);
    mocks.prisma.sefInvoice.findMany.mockResolvedValue([
      {
        id: 'a',
        status: 'STORNO',
        sefSalesInvoiceId: '1',
        statusCheckedAt: null,
        targetType: 'TRIP_SERIES_MONTH',
        targetId: 'group-1',
        voidedAt: new Date('2026-12-25T14:46:00Z'),
      },
    ]);
    mocks.client.getSalesInvoice.mockResolvedValue({ status: 'Storno', comment: null });

    await asFirm(() => syncSefInvoiceStatusChanges());

    expect(mocks.client.getSalesInvoice).toHaveBeenCalledTimes(1);
    expect(mocks.prisma.trip.updateMany).not.toHaveBeenCalled();
  });

  it('voids every day of a stornoed monthly series invoice', async () => {
    mocks.prisma.sefInvoice.findUnique.mockResolvedValue(
      row({
        status: 'APPROVED',
        sefSalesInvoiceId: '5896433',
        targetType: 'TRIP_SERIES_MONTH',
        targetId: 'group-1',
      }),
    );
    mocks.prisma.trip.findMany.mockResolvedValueOnce([]);
    mocks.prisma.trip.updateMany.mockResolvedValue({ count: 20 });
    mocks.client.stornoSalesInvoice.mockResolvedValue({ status: 'Storno', comment: null });
    mocks.prisma.sefInvoice.update.mockImplementation(async ({ data }) =>
      row({ ...data, sefSalesInvoiceId: '5896433' }),
    );

    await asFirm(() => stornoSefInvoice('sef-1', 'Pogrešna cena'));

    expect(mocks.prisma.trip.updateMany).toHaveBeenCalledWith({
      where: { invoiceGroupId: 'group-1', invoiceVoidedAt: null },
      data: { invoiceVoidedAt: expect.any(Date), invoiceVoidStatus: 'STORNO' },
    });
  });

  it('does not storno an invoice whose VAT month was already filed', async () => {
    mocks.prisma.sefInvoice.findUnique.mockResolvedValue(
      row({ status: 'APPROVED', sefSalesInvoiceId: '5896433' }),
    );
    mocks.prisma.trip.findMany.mockResolvedValueOnce([
      {
        paymentMethod: 'ACCOUNT',
        invoiceVatAmount: 2200,
        invoiceSupplyDate: new Date('2026-09-22T00:00:00.000Z'),
        invoicedAt: new Date('2026-09-22T00:00:00.000Z'),
      },
    ]);
    mocks.prisma.vatReturn.findFirst.mockResolvedValue({
      year: 2026,
      month: 9,
      filedAt: new Date('2026-10-15T00:00:00.000Z'),
    });

    await expect(asFirm(() => stornoSefInvoice('sef-1', 'Pogrešna cena'))).rejects.toThrow(
      'PDV prijava za 09/2026',
    );
    expect(mocks.client.stornoSalesInvoice).not.toHaveBeenCalled();
  });
});

describe('getSefVatDeductionNoticePdf', () => {
  it('fills the notice from the supply month and the day the buyer rejected it', async () => {
    mocks.prisma.sefInvoice.findUnique.mockResolvedValue(
      row({
        status: 'REJECTED',
        invoiceNumber: '26-RN002000332',
        vatAmount: 2200,
        sentAt: new Date('2026-09-22T08:00:00.000Z'),
      }),
    );
    mocks.prisma.trip.findMany.mockResolvedValueOnce([
      {
        partnerId: 'partner-1',
        invoicedAt: new Date('2026-09-22T00:00:00.000Z'),
        invoiceSupplyDate: new Date('2026-08-30T00:00:00.000Z'),
        invoiceVoidedAt: new Date('2026-09-24T10:00:00.000Z'),
      },
    ]);
    mocks.loadCompanyIdentity.mockResolvedValue({ legalName: 'Rental Travel' });
    mocks.buildVatDeductionNoticePdf.mockResolvedValue(Buffer.from('%PDF'));

    const file = await asFirm(() => getSefVatDeductionNoticePdf('sef-1'));

    expect(file.fileName).toBe('Izjava-PDV-26-RN002000332.pdf');
    expect(mocks.buildVatDeductionNoticePdf).toHaveBeenCalledWith(
      expect.objectContaining({
        documentNumber: '26-RN002000332',
        documentDate: '2026-09-22',
        periodFrom: '2026-08-01',
        periodTo: '2026-08-31',
        vatAmount: 2200,
        certifiedOn: '2026-09-24',
        buyer: expect.objectContaining({ name: 'OMV Srbija doo', pib: '101987198' }),
      }),
    );
  });

  it('keeps its own dates and buyer after the trips were billed again', async () => {
    mocks.prisma.sefInvoice.findUnique.mockResolvedValue(
      row({
        status: 'STORNO',
        partnerId: 'partner-old',
        sentAt: new Date('2026-12-24T11:44:00.000Z'),
        voidedAt: new Date('2026-12-25T13:46:00.000Z'),
        voidedSupplyDate: day('2026-11-30'),
      }),
    );
    // The trip now carries the new invoice.
    mocks.prisma.trip.findMany.mockResolvedValueOnce([
      {
        partnerId: 'partner-new',
        invoicedAt: day('2026-12-28'),
        invoiceSupplyDate: day('2026-12-28'),
        invoiceVoidedAt: null,
      },
    ]);
    mocks.buildVatDeductionNoticePdf.mockResolvedValue(Buffer.from('%PDF'));

    await asFirm(() => getSefVatDeductionNoticePdf('sef-1'));

    expect(mocks.prisma.partner.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'partner-old' } }),
    );
    expect(mocks.buildVatDeductionNoticePdf).toHaveBeenCalledWith(
      expect.objectContaining({
        periodFrom: '2026-11-01',
        periodTo: '2026-11-30',
        certifiedOn: '2026-12-25',
      }),
    );
  });

  it('is only for a rejected or stornoed invoice', async () => {
    mocks.prisma.sefInvoice.findUnique.mockResolvedValue(row({ status: 'APPROVED' }));

    await expect(asFirm(() => getSefVatDeductionNoticePdf('sef-1'))).rejects.toThrow(
      'samo za fakturu koju je kupac odbio ili koja je stornirana',
    );
    expect(mocks.buildVatDeductionNoticePdf).not.toHaveBeenCalled();
  });
});

describe('getSefSalesInvoicePdf', () => {
  const envelope = (pdf: string) =>
    `<env:DocumentEnvelope><env:DocumentHeader>${pdf}</env:DocumentHeader></env:DocumentEnvelope>`;

  it("returns the PDF from SEF's envelope, named after the invoice number", async () => {
    mocks.prisma.sefInvoice.findUnique.mockResolvedValue(
      row({ status: 'SENT', sefSalesInvoiceId: '5896433', invoiceNumber: 'RC 2026/0007' }),
    );
    mocks.client.getSalesInvoiceXml.mockResolvedValue(
      envelope('<env:DocumentPdf mimeCode="application/pdf">JVBERi0x\n LjQK</env:DocumentPdf>'),
    );

    const file = await asFirm(() => getSefSalesInvoicePdf('sef-1'));

    expect(mocks.client.getSalesInvoiceXml.mock.calls[0]![1]).toBe('5896433');
    expect(file.fileName).toBe('SEF-RC_2026_0007.pdf');
    expect(file.content.toString('latin1')).toBe('%PDF-1.4\n');
  });

  it('refuses an invoice SEF never confirmed, without calling SEF', async () => {
    mocks.prisma.sefInvoice.findUnique.mockResolvedValue(row({ status: 'PENDING' }));

    await expect(asFirm(() => getSefSalesInvoicePdf('sef-1'))).rejects.toThrow(
      'Nije poznato da li je SEF primio ovaj račun',
    );
    expect(mocks.client.getSalesInvoiceXml).not.toHaveBeenCalled();
  });

  it('says so when SEF sent the invoice without a PDF', async () => {
    mocks.prisma.sefInvoice.findUnique.mockResolvedValue(
      row({ status: 'SENT', sefSalesInvoiceId: '5896433' }),
    );
    mocks.client.getSalesInvoiceXml.mockResolvedValue(envelope(''));

    await expect(asFirm(() => getSefSalesInvoicePdf('sef-1'))).rejects.toThrow(
      'SEF nije poslao PDF ovog računa.',
    );
  });
});
