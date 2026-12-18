import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  prisma: {
    companyExpense: { findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    supplier: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  },
  client: {
    listPurchaseInvoices: vi.fn(),
    getPurchaseInvoiceXml: vi.fn(),
    getPurchaseInvoice: vi.fn(),
    answerPurchaseInvoice: vi.fn(),
  },
  parse: vi.fn(),
  createCompanyExpense: vi.fn(),
  createSupplier: vi.fn(),
  findSupplierIdByName: vi.fn(),
  findSupplierByBankAccount: vi.fn(),
  rememberSupplierBankAccount: vi.fn(),
  recordAuditEvent: vi.fn(),
}));

vi.mock('../config/prisma', () => ({ prisma: mocks.prisma, prismaUnscoped: mocks.prisma }));
vi.mock('./audit.service', () => ({ recordAuditEvent: mocks.recordAuditEvent }));
vi.mock('./sef.service', () => ({
  loadSefCredentials: vi.fn().mockResolvedValue({ environment: 'DEMO', apiKey: 'key-1' }),
}));
vi.mock('./company-expense.service', () => ({ createCompanyExpense: mocks.createCompanyExpense }));
vi.mock('./supplier.service', () => ({
  createSupplier: mocks.createSupplier,
  findSupplierIdByName: mocks.findSupplierIdByName,
  findSupplierByBankAccount: mocks.findSupplierByBankAccount,
  rememberSupplierBankAccount: mocks.rememberSupplierBankAccount,
}));
vi.mock('../utils/sef-purchase-xml', async (importOriginal) => ({
  ...(await importOriginal<typeof SefPurchaseXmlModule>()),
  parseSefPurchaseDocument: mocks.parse,
}));
vi.mock('./sef-client', async (importOriginal) => ({
  ...(await importOriginal<typeof SefClientModule>()),
  ...mocks.client,
}));

import type * as SefPurchaseXmlModule from '../utils/sef-purchase-xml';
import type * as SefClientModule from './sef-client';
import {
  answerSefPurchaseInvoice,
  createExpenseFromSefPurchaseInvoice,
  expenseBlockedReason,
  listSefPurchaseInvoices,
  refreshBookedSefPurchaseInvoices,
  toSefPurchaseInvoiceStatus,
} from './sef-purchase-invoice.service';

const overview = (overrides: Record<string, unknown> = {}) => ({
  invoiceId: '5752011',
  documentNumber: '8916420086',
  documentType: 'Invoice',
  status: 'Seen',
  supplierName: 'OMV SRBIJA DOO BEOGRAD',
  supplierTaxId: '101987198',
  supplierRegistrationNumber: '17321480',
  netAmount: 1000,
  vatAmount: 200,
  grossAmount: 1200,
  currency: 'RSD',
  deliveryDate: '2026-11-30T12:31:31.0000000+00:00',
  dueDate: '2026-12-30T12:31:31.0000000+00:00',
  sentAt: '2026-12-09T12:31:31.8561293+00:00',
  ...overrides,
});

const document = {
  pdfBase64: 'JVBERi0x',
  documentNumber: '8916420086',
  typeCode: '380',
  isCreditNote: false,
  currency: 'RSD',
  issueDate: '2026-12-09',
  dueDate: '2026-12-30',
  supplyDate: '2026-11-30',
  supplier: {
    name: 'OMV Srbija doo Beograd',
    registrationName: 'OMV Srbija doo Beograd',
    taxId: '101987198',
    registrationNumber: '17321480',
    bankAccount: '265-1100310000491-31',
    street: 'Omladinskih brigada 90a',
    city: 'Novi Beograd',
    email: 'fakture@omv.rs',
  },
  netAmount: 1000,
  vatAmount: 200,
  grossAmount: 1200,
  note: null,
  itemNames: ['OMV EVRO DIZEL', 'AdBlue'],
};

const classification = {
  description: 'Gorivo, novembar',
  paymentMethod: 'ACCOUNT' as const,
  scope: 'COMMON' as const,
  vehicleId: null,
  odometerKm: null,
  allVehicles: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.prisma.companyExpense.findMany.mockResolvedValue([]);
  mocks.prisma.companyExpense.findFirst.mockResolvedValue(null);
  mocks.prisma.supplier.findFirst.mockResolvedValue(null);
  mocks.findSupplierIdByName.mockResolvedValue(null);
  mocks.findSupplierByBankAccount.mockResolvedValue(null);
  mocks.client.getPurchaseInvoiceXml.mockResolvedValue('<xml/>');
  mocks.client.getPurchaseInvoice.mockResolvedValue({ status: 'Seen', comment: null });
  mocks.parse.mockReturnValue(document);
  mocks.createCompanyExpense.mockImplementation((input) =>
    Promise.resolve({ id: 'exp-1', ...input }),
  );
  mocks.createSupplier.mockImplementation((input) => Promise.resolve({ id: 'sup-new', ...input }));
});

describe('toSefPurchaseInvoiceStatus', () => {
  it("maps SEF's statuses", () => {
    expect(toSefPurchaseInvoiceStatus('ReNotified')).toBe('RENOTIFIED');
    expect(toSefPurchaseInvoiceStatus('Seen')).toBe('SEEN');
    expect(toSefPurchaseInvoiceStatus('Whatever')).toBe('UNKNOWN');
  });
});

describe('expenseBlockedReason', () => {
  const ok = { documentType: 'Invoice', status: 'SEEN' as const, currency: 'RSD', grossAmount: 1 };

  it('lets an ordinary dinar invoice through and stops everything else', () => {
    expect(expenseBlockedReason(ok)).toBeNull();
    expect(expenseBlockedReason({ ...ok, status: 'REJECTED' })).toContain('odbijen');
    expect(expenseBlockedReason({ ...ok, documentType: 'CreditNote' })).toContain('ručno');
    expect(expenseBlockedReason({ ...ok, currency: 'EUR' })).toContain('dinarima');
  });
});

describe('listSefPurchaseInvoices', () => {
  it('asks SEF for the period, marks booked invoices and lists the newest first', async () => {
    mocks.client.listPurchaseInvoices.mockResolvedValue([
      overview(),
      overview({ invoiceId: '2', sentAt: '2026-12-10T08:00:00Z', currency: 'EUR' }),
    ]);
    mocks.prisma.companyExpense.findMany.mockResolvedValue([
      { id: 'exp-9', sefPurchaseInvoiceId: '5752011' },
    ]);

    const list = await listSefPurchaseInvoices({
      from: '2026-12-01',
      to: '2026-12-31',
      status: 'RENOTIFIED',
    });

    expect(mocks.client.listPurchaseInvoices.mock.calls[0]![1]).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
      status: 'ReNotified',
    });
    expect(list.map((invoice) => invoice.id)).toEqual(['2', '5752011']);
    expect(list[1]).toMatchObject({
      status: 'SEEN',
      expenseId: 'exp-9',
      expenseBlockedReason: null,
      dueDate: '2026-12-30',
    });
    expect(list[0]?.expenseBlockedReason).toContain('dinarima');
  });
});

describe('createExpenseFromSefPurchaseInvoice', () => {
  it("books SEF's number, dates and exact amounts on the supplier with that PIB", async () => {
    mocks.prisma.supplier.findFirst.mockResolvedValue({ id: 'sup-1', name: 'OMV' });

    await createExpenseFromSefPurchaseInvoice('5752011', classification);

    expect(mocks.createSupplier).not.toHaveBeenCalled();
    expect(mocks.createCompanyExpense).toHaveBeenCalledWith(
      {
        issuedAt: '2026-12-09',
        supplyDate: '2026-11-30',
        invoiceNumber: '8916420086',
        dueDate: '2026-12-30',
        supplier: 'OMV',
        description: 'Gorivo, novembar',
        amountWithoutVat: 1000,
        vatAmount: 200,
        amountWithVat: 1200,
        paymentMethod: 'ACCOUNT',
        scope: 'COMMON',
        vehicleId: null,
        odometerKm: null,
      },
      { sefPurchaseInvoiceId: '5752011', sefPurchaseStatus: 'SEEN', allVehicles: false },
    );
  });

  it('adds a supplier it does not know yet, with PIB and matični broj', async () => {
    await createExpenseFromSefPurchaseInvoice('5752011', classification);

    expect(mocks.createSupplier).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'OMV Srbija doo Beograd',
        pib: '101987198',
        registrationNumber: '17321480',
        address: 'Omladinskih brigada 90a',
        city: 'Novi Beograd',
        email: 'fakture@omv.rs',
      }),
    );
    expect(mocks.createCompanyExpense.mock.calls[0]![0].supplier).toBe('OMV Srbija doo Beograd');
    expect(mocks.rememberSupplierBankAccount).toHaveBeenCalledWith(
      'sup-new',
      '265-1100310000491-31',
    );
  });

  it('fills only the empty address, city and e-mail of a known supplier', async () => {
    mocks.prisma.supplier.findFirst.mockResolvedValue({ id: 'sup-1', name: 'OMV' });
    mocks.prisma.supplier.findUnique.mockResolvedValue({
      address: 'Ulica koju je kancelarija upisala 5',
      city: null,
      email: null,
    });
    mocks.prisma.supplier.update.mockResolvedValue({});

    await createExpenseFromSefPurchaseInvoice('5752011', classification);

    expect(mocks.prisma.supplier.update).toHaveBeenCalledWith({
      where: { id: 'sup-1' },
      data: { city: 'Novi Beograd', email: 'fakture@omv.rs' },
    });
  });

  it('finds the supplier by the account it is paid to and does not save that account again', async () => {
    mocks.findSupplierByBankAccount.mockResolvedValue({ id: 'sup-7', name: 'OMV Srbija' });

    await createExpenseFromSefPurchaseInvoice('5752011', classification);

    expect(mocks.createSupplier).not.toHaveBeenCalled();
    expect(mocks.createCompanyExpense.mock.calls[0]![0].supplier).toBe('OMV Srbija');
    expect(mocks.rememberSupplierBankAccount).not.toHaveBeenCalled();
  });

  it('refuses an invoice already booked, and a credit note', async () => {
    mocks.prisma.companyExpense.findFirst.mockResolvedValueOnce({ id: 'exp-1' });
    await expect(createExpenseFromSefPurchaseInvoice('5752011', classification)).rejects.toThrow(
      'već prebačen u troškove',
    );

    mocks.parse.mockReturnValue({ ...document, isCreditNote: true, typeCode: null });
    await expect(createExpenseFromSefPurchaseInvoice('5752011', classification)).rejects.toThrow(
      'ručno',
    );
    expect(mocks.createCompanyExpense).not.toHaveBeenCalled();
  });

  it('asks SEF for the live status and refuses a rejected invoice', async () => {
    mocks.client.getPurchaseInvoice.mockResolvedValue({ status: 'Rejected', comment: 'Ne' });

    await expect(createExpenseFromSefPurchaseInvoice('5752011', classification)).rejects.toThrow(
      'odbijen',
    );
    expect(mocks.client.getPurchaseInvoice.mock.calls[0]![1]).toBe('5752011');
    expect(mocks.createCompanyExpense).not.toHaveBeenCalled();
  });
});

describe('answerSefPurchaseInvoice', () => {
  it('sends the answer to SEF and records who answered', async () => {
    mocks.client.answerPurchaseInvoice.mockResolvedValue({ status: 'Rejected', comment: null });

    const result = await answerSefPurchaseInvoice('5752011', {
      accepted: false,
      comment: 'Pogrešna cena',
    });

    expect(mocks.client.answerPurchaseInvoice.mock.calls[0]![1]).toEqual({
      invoiceId: '5752011',
      accepted: false,
      comment: 'Pogrešna cena',
    });
    expect(result).toEqual({ status: 'REJECTED' });
    // An expense already booked from it is flagged with the new status.
    expect(mocks.prisma.companyExpense.updateMany).toHaveBeenCalledWith({
      where: { sefPurchaseInvoiceId: '5752011' },
      data: { sefPurchaseStatus: 'REJECTED', sefStatusCheckedAt: expect.any(Date) },
    });
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'SEF_PURCHASE_INVOICE_REJECTED',
        entityType: 'SefPurchaseInvoice',
        entityId: '5752011',
      }),
    );
  });
});

describe('refreshBookedSefPurchaseInvoices', () => {
  it('keeps the live SEF status on booked expenses and counts changes', async () => {
    mocks.prisma.companyExpense.findMany.mockResolvedValue([
      { id: 'exp-1', sefPurchaseInvoiceId: '5752011', sefPurchaseStatus: 'APPROVED' },
      { id: 'exp-2', sefPurchaseInvoiceId: '5752012', sefPurchaseStatus: 'APPROVED' },
    ]);
    mocks.client.getPurchaseInvoice
      .mockResolvedValueOnce({ status: 'Storno', comment: null })
      .mockResolvedValueOnce({ status: 'Approved', comment: null });

    const result = await refreshBookedSefPurchaseInvoices();

    expect(result).toEqual({ checked: 2, changed: 1 });
    expect(mocks.prisma.companyExpense.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          sefPurchaseInvoiceId: { not: null },
          OR: [
            { sefPurchaseStatus: null },
            { sefPurchaseStatus: { notIn: ['REJECTED', 'CANCELLED', 'STORNO', 'DELETED'] } },
          ],
        },
      }),
    );
    expect(mocks.prisma.companyExpense.update).toHaveBeenCalledWith({
      where: { id: 'exp-1' },
      data: { sefStatusCheckedAt: expect.any(Date), sefPurchaseStatus: 'STORNO' },
    });
  });

  it('moves on when SEF cannot answer for one invoice', async () => {
    mocks.prisma.companyExpense.findMany.mockResolvedValue([
      { id: 'exp-1', sefPurchaseInvoiceId: '1', sefPurchaseStatus: 'APPROVED' },
      { id: 'exp-2', sefPurchaseInvoiceId: '2', sefPurchaseStatus: 'APPROVED' },
    ]);
    mocks.client.getPurchaseInvoice
      .mockRejectedValueOnce(new Error('InvoiceNotFound'))
      .mockResolvedValueOnce({ status: 'Cancelled', comment: null });

    const result = await refreshBookedSefPurchaseInvoices();

    expect(result).toEqual({ checked: 1, changed: 1 });
    // The failed one is only marked as checked, so the next pass starts with the others.
    expect(mocks.prisma.companyExpense.update).toHaveBeenCalledWith({
      where: { id: 'exp-1' },
      data: { sefStatusCheckedAt: expect.any(Date) },
    });
  });

  it('does not touch SEF when nothing is booked', async () => {
    const result = await refreshBookedSefPurchaseInvoices();

    expect(result).toEqual({ checked: 0, changed: 0 });
    expect(mocks.client.getPurchaseInvoice).not.toHaveBeenCalled();
  });
});
