import { describe, expect, it, vi } from 'vitest';

import {
  answerPurchaseInvoice,
  cancelSalesInvoice,
  checkSefCompany,
  extractSefErrorMessage,
  fetchSefBudgetUsers,
  getPurchaseInvoiceXml,
  getSalesInvoice,
  getSalesInvoiceXml,
  listPurchaseInvoices,
  listSalesInvoiceChanges,
  pingSef,
  SefApiError,
  sefUrl,
  stornoSalesInvoice,
  uploadSalesInvoiceUbl,
} from './sef-client';

const response = (status: number) => new Response('[]', { status });

describe('pingSef', () => {
  it('calls the environment host with the key in the ApiKey header', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(200));

    expect(await pingSef('DEMO', 'key-1', fetchMock)).toEqual({ kind: 'ok' });
    expect(fetchMock.mock.calls[0]![0]).toBe(
      'https://demoefaktura.mfin.gov.rs/api/publicApi/get-unit-measures',
    );
    expect(fetchMock.mock.calls[0]![1].headers).toMatchObject({ ApiKey: 'key-1' });
  });

  it('tells a rejected key from a SEF error and from a network failure', async () => {
    expect(await pingSef('PRODUCTION', 'k', vi.fn().mockResolvedValue(response(401)))).toEqual({
      kind: 'rejected',
      status: 401,
    });
    expect(await pingSef('PRODUCTION', 'k', vi.fn().mockResolvedValue(response(500)))).toEqual({
      kind: 'error',
      status: 500,
    });
    expect(await pingSef('PRODUCTION', 'k', vi.fn().mockRejectedValue(new Error('down')))).toEqual({
      kind: 'unreachable',
    });
  });

  it('builds production URLs on the efaktura host', () => {
    expect(sefUrl('PRODUCTION', 'sales-invoice/ubl')).toBe(
      'https://efaktura.mfin.gov.rs/api/publicApi/sales-invoice/ubl',
    );
  });
});

describe('SEF invoice calls', () => {
  const connection = { environment: 'DEMO' as const, apiKey: 'key-1' };
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  it('uploads UBL as XML with the requestId and reads PascalCase ids', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        json(200, { InvoiceId: 5764773, SalesInvoiceId: 5896433, PurchaseInvoiceId: 5764773 }),
      );

    const result = await uploadSalesInvoiceUbl(
      connection,
      { xml: '<Invoice/>', requestId: 'req-1', sendToCir: false },
      fetchMock,
    );

    expect(result).toEqual({
      invoiceId: '5764773',
      salesInvoiceId: '5896433',
      purchaseInvoiceId: '5764773',
    });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(
      'https://demoefaktura.mfin.gov.rs/api/publicApi/sales-invoice/ubl?requestId=req-1&sendToCir=No',
    );
    expect(init.headers).toMatchObject({ ApiKey: 'key-1', 'Content-Type': 'application/xml' });
    expect(init.body).toBe('<Invoice/>');
  });

  it("turns SEF's error body into a readable message", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      json(400, {
        Message: 'InvoiceNumber contains duplicates',
        FieldName: 'Invoice.ID.Value',
        ErrorCode: 'EInvoiceNumberDublicate',
      }),
    );

    await expect(
      uploadSalesInvoiceUbl(
        connection,
        { xml: '<Invoice/>', requestId: 'r', sendToCir: false },
        fetchMock,
      ),
    ).rejects.toMatchObject({
      status: 400,
      message: 'SEF je odbio zahtev: InvoiceNumber contains duplicates',
      errorCode: 'EInvoiceNumberDublicate',
    });
  });

  it('reports a timeout without a status, so the caller knows the outcome is unknown', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new DOMException('timeout', 'TimeoutError'));

    await expect(getSalesInvoice(connection, '1', fetchMock)).rejects.toBeInstanceOf(SefApiError);
    await expect(getSalesInvoice(connection, '1', fetchMock)).rejects.toMatchObject({
      status: null,
    });
  });

  it('reads the status and sends cancel and storno bodies as the spec names them', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { Status: 'Cancelled' }));

    expect(
      await cancelSalesInvoice(connection, { salesInvoiceId: '42', comment: 'Greška' }, fetchMock),
    ).toEqual({ status: 'Cancelled', comment: null });
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({
      invoiceId: 42,
      cancelComments: 'Greška',
    });

    await stornoSalesInvoice(
      connection,
      { salesInvoiceId: '42', stornoNumber: 'RC-1-S', comment: 'Povrat' },
      fetchMock,
    );
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toEqual({
      invoiceId: 42,
      stornoNumber: 'RC-1-S',
      stornoComment: 'Povrat',
    });
  });

  it('registers a public institution invoice in CRF', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { SalesInvoiceId: 1 }));

    await uploadSalesInvoiceUbl(
      connection,
      { xml: '<Invoice/>', requestId: 'r', sendToCir: true },
      fetchMock,
    );

    expect(String(fetchMock.mock.calls[0]![0])).toContain('sendToCir=Yes');
  });

  it('checks a buyer by PIB, and by JBKJS when it has one', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { EFakturaRegisteredCompany: true }));

    expect(
      await checkSefCompany(
        connection,
        { taxId: '101987198', registrationNumber: null, jbkjs: null },
        fetchMock,
      ),
    ).toBe('REGISTERED');
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({ vatNumber: '101987198' });

    fetchMock.mockResolvedValue(json(200, { EFakturaRegisteredCompany: false }));
    expect(
      await checkSefCompany(
        connection,
        { taxId: '101456803', registrationNumber: '08050481', jbkjs: '99999' },
        fetchMock,
      ),
    ).toBe('NOT_REGISTERED');
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toEqual({
      vatNumber: '101456803',
      registrationNumber: '08050481',
      jbkjs: '99999',
    });
  });

  it('recognizes a public institution from the answer SEF gives without a JBKJS', async () => {
    // As the demo SEF answered for a primary school (2026-12-11).
    const fetchMock = vi.fn().mockResolvedValue(
      json(400, {
        Message: 'Company with vat number 101456803 is a budget user',
        FieldName: 'checkCompanyAccountOnEfAktura.VatNumber',
        ErrorCode: 'CompanyWithVATRegistrationCodeIsBudgetUser',
      }),
    );

    expect(
      await checkSefCompany(
        connection,
        { taxId: '101456803', registrationNumber: '08050481', jbkjs: null },
        fetchMock,
      ),
    ).toBe('BUDGET_USER');

    fetchMock.mockResolvedValue(json(400, { Message: 'Other', ErrorCode: 'InvalidCompanyNumber' }));
    await expect(
      checkSefCompany(
        connection,
        { taxId: '101456803', registrationNumber: '1', jbkjs: null },
        fetchMock,
      ),
    ).rejects.toBeInstanceOf(SefApiError);
  });
});

describe('fetchSefBudgetUsers', () => {
  const connection = { environment: 'DEMO' as const, apiKey: 'key-1' };

  /** The body cut into small pieces, so objects and strings are split across chunks. */
  const streamed = (body: string, size: number): Response => {
    const bytes = new TextEncoder().encode(body);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let index = 0; index < bytes.length; index += size) {
          controller.enqueue(bytes.slice(index, index + size));
        }
        controller.close();
      },
    });

    return new Response(stream, { status: 200 });
  };

  const companies = [
    {
      BugetCompanyNumber: '01244',
      RegistrationCode: '08050481',
      VatRegistrationCode: '101456803',
      Name: 'ОСНОВНА ШКОЛА "СВЕТОЗАР МИЛЕТИЋ"',
      RegistrationDate: null,
      DeletionDate: null,
    },
    {
      BugetCompanyNumber: null,
      RegistrationCode: '17321480',
      VatRegistrationCode: '101987198',
      Name: 'OMV Srbija {doo}',
      RegistrationDate: null,
      DeletionDate: null,
    },
    {
      BugetCompanyNumber: '91762',
      RegistrationCode: '07049234',
      VatRegistrationCode: '102152909',
      Name: 'ПРЕДСЕДНИК ГРАДСКЕ ОПШТИНЕ МЛАДЕНОВАЦ',
      RegistrationDate: null,
      DeletionDate: null,
    },
  ];

  it('keeps only public institutions, whatever the chunk boundaries', async () => {
    for (const size of [1, 7, 64, 100_000]) {
      const fetchMock = vi.fn().mockResolvedValue(streamed(JSON.stringify(companies), size));

      expect(await fetchSefBudgetUsers(connection, fetchMock)).toEqual([
        {
          jbkjs: '01244',
          taxId: '101456803',
          registrationNumber: '08050481',
          name: 'ОСНОВНА ШКОЛА "СВЕТОЗАР МИЛЕТИЋ"',
        },
        {
          jbkjs: '91762',
          taxId: '102152909',
          registrationNumber: '07049234',
          name: 'ПРЕДСЕДНИК ГРАДСКЕ ОПШТИНЕ МЛАДЕНОВАЦ',
        },
      ]);
    }

    const fetchMock = vi.fn().mockResolvedValue(streamed('[]', 1));
    await fetchSefBudgetUsers(connection, fetchMock);
    expect(fetchMock.mock.calls[0]![0]).toBe(
      'https://demoefaktura.mfin.gov.rs/api/publicApi/getAllCompanies',
    );
  });

  it('fails with a SEF error when SEF refuses', async () => {
    await expect(
      fetchSefBudgetUsers(connection, vi.fn().mockResolvedValue(new Response('', { status: 401 }))),
    ).rejects.toMatchObject({ status: 401 });
  });
});

describe('extractSefErrorMessage', () => {
  it('keeps the message, drops codes, and passes plain text through', () => {
    expect(extractSefErrorMessage('{"Message":"Bad","ErrorCode":"X","FieldName":"Y"}')).toBe('Bad');
    expect(extractSefErrorMessage('Server busy')).toBe('Server busy');
    expect(extractSefErrorMessage('<html>oops</html>')).toBeNull();
    expect(extractSefErrorMessage('')).toBeNull();
  });
});

describe('purchase invoice calls', () => {
  const connection = { environment: 'DEMO' as const, apiKey: 'key-1' };

  it('lists incoming invoices for a period from the overview SEF returns', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            InvoiceId: 5752011,
            DocumentNumber: '8916420086',
            DocumentType: 'Invoice',
            Status: 'Seen',
            SupplierName: 'OMV SRBIJA',
            SupplierRegistrationNumber: '17321480',
            SupplierVatRegistrationNumber: '101987198',
            Amount: 4217524.72,
            SumWithoutVat: 3514603.97,
            VatAmount: 702920.75,
            Currency: 'RSD',
            DeliveryDate: '2026-11-30T12:31:31.0000000+00:00',
            DueDate: '2026-12-30T12:31:31.0000000+00:00',
            SentDate: '2026-12-09T12:31:31.8561293+00:00',
          },
        ]),
        { status: 200 },
      ),
    );

    const list = await listPurchaseInvoices(
      connection,
      { from: '2026-12-01', to: '2026-12-31', status: 'New' },
      fetchMock,
    );

    expect(String(fetchMock.mock.calls[0]![0])).toBe(
      'https://demoefaktura.mfin.gov.rs/api/publicApi/purchase-invoice/overview?dateFrom=2026-12-01T00%3A00%3A00&dateTo=2026-12-31T23%3A59%3A59&status=New',
    );
    expect(list).toEqual([
      {
        invoiceId: '5752011',
        documentNumber: '8916420086',
        documentType: 'Invoice',
        status: 'Seen',
        supplierName: 'OMV SRBIJA',
        supplierTaxId: '101987198',
        supplierRegistrationNumber: '17321480',
        netAmount: 3514603.97,
        vatAmount: 702920.75,
        grossAmount: 4217524.72,
        currency: 'RSD',
        deliveryDate: '2026-11-30T12:31:31.0000000+00:00',
        dueDate: '2026-12-30T12:31:31.0000000+00:00',
        sentAt: '2026-12-09T12:31:31.8561293+00:00',
      },
    ]);
  });

  it('returns the XML envelope as text and sends accept / reject as the spec names it', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('<env:DocumentEnvelope/>', { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ Status: 'Approved' }), { status: 200 }));

    expect(await getPurchaseInvoiceXml(connection, '5752011', fetchMock)).toBe(
      '<env:DocumentEnvelope/>',
    );
    expect(
      await answerPurchaseInvoice(
        connection,
        { invoiceId: '5752011', accepted: true, comment: null },
        fetchMock,
      ),
    ).toEqual({ status: 'Approved', comment: null });
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toEqual({
      invoiceId: 5752011,
      accepted: true,
      comment: null,
    });
  });
});

describe('getSalesInvoiceXml', () => {
  it("asks for the sent invoice's envelope by its SalesInvoiceId and returns it as text", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response('<env:DocumentEnvelope/>', { status: 200 }));

    expect(
      await getSalesInvoiceXml({ environment: 'DEMO', apiKey: 'key-1' }, '5896433', fetchMock),
    ).toBe('<env:DocumentEnvelope/>');
    expect(String(fetchMock.mock.calls[0]![0])).toBe(
      'https://demoefaktura.mfin.gov.rs/api/publicApi/sales-invoice/xml?invoiceId=5896433',
    );
  });
});

describe('listSalesInvoiceChanges', () => {
  it('asks for one day of changes and keeps only usable events', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            EventId: 18592966,
            Date: '2026-12-11T23:00:01.3189370Z',
            NewInvoiceStatus: 'Mistake',
            SalesInvoiceId: 5896487,
            Comment: null,
          },
          { EventId: 1, NewInvoiceStatus: 'Sent' },
        ]),
        { status: 200 },
      ),
    );

    const changes = await listSalesInvoiceChanges(
      { environment: 'DEMO', apiKey: 'key-1' },
      '2026-12-11',
      fetchMock,
    );

    expect(String(fetchMock.mock.calls[0]![0])).toBe(
      'https://demoefaktura.mfin.gov.rs/api/publicApi/sales-invoice/changes?date=2026-12-11',
    );
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ method: 'POST' });
    expect(changes).toEqual([
      {
        eventId: 18592966,
        salesInvoiceId: '5896487',
        status: 'Mistake',
        comment: null,
        occurredAt: new Date('2026-12-11T23:00:01.3189370Z'),
      },
    ]);
  });
});

describe('SEF error texts', () => {
  it('explains a known SEF error code in Serbian instead of passing SEF text through', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          Message: 'Invoice for cancellation not long enough in sending status',
          ErrorCode: 'InvoiceForCancellationNotLongEnoughInSendingStatus',
        }),
        { status: 400 },
      ),
    );

    await expect(
      cancelSalesInvoice(
        { environment: 'DEMO', apiKey: 'key-1' },
        { salesInvoiceId: '5896433', comment: 'Pogrešan iznos' },
        fetchMock,
      ),
    ).rejects.toThrow('SEF još isporučuje ovaj račun');
  });
});
