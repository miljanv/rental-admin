import { describe, expect, it } from 'vitest';

import {
  buildSefDraft,
  SEF_FOREIGN_TRANSPORT_EXEMPTION,
  sefLinesForTrip,
  type SefDraftInput,
  type SefDraftTrip,
} from './sef-invoice-draft';

const day = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);

const trip = (overrides: Partial<SefDraftTrip> = {}): SefDraftTrip => ({
  id: 'trip-1',
  departureDate: day('2026-12-08'),
  returnDate: day('2026-12-09'),
  origin: 'Novi Sad',
  destination: 'Beč',
  paymentMethod: 'ACCOUNT',
  invoicedAt: day('2026-12-10'),
  invoiceSupplyDate: day('2026-12-09'),
  invoiceDescription: 'Ekskurzija',
  priceIncludesVat: false,
  invoiceDomesticAmount: 10000,
  invoiceForeignAmount: null,
  invoiceExtraAmount: null,
  invoiceExtraDescription: null,
  invoiceNetAmount: 10000,
  invoiceVatAmount: 1000,
  invoiceGrossAmount: 11000,
  invoiceCurrency: 'RSD',
  ...overrides,
});

const input = (overrides: Partial<SefDraftInput> = {}): SefDraftInput => ({
  trips: [trip()],
  isSeriesMonth: false,
  partner: {
    type: 'SCHOOL',
    companyName: 'OŠ Jovan Jovanović Zmaj',
    firstName: null,
    lastName: null,
    address: 'Zmajeva 1',
    city: 'Novi Sad',
    pib: '101987198',
    registrationNumber: '17321480',
  },
  supplier: {
    legalName: 'RENTAL TRAVEL DOO',
    fullLegalName: 'RENTAL TRAVEL DOO NOVI SAD',
    streetAddress: 'Mornarska 57',
    postalCode: '21000',
    city: 'Novi Sad',
    pib: '114113688',
    registrationNumber: '21973181',
    email: '',
  },
  supplierProblem: null,
  bankAccount: '160-0000000123456-78',
  paymentDays: 15,
  keyProblem: null,
  buyerRegisteredOnSef: true,
  budgetBuyer: null,
  references: null,
  invoiceNumber: 'RC-2026-0007',
  today: '2026-12-11',
  ...overrides,
});

describe('sefLinesForTrip', () => {
  it('bills a domestic-only trip as one 10% line', () => {
    expect(sefLinesForTrip(trip(), false)).toEqual([
      {
        name: 'Prevoz putnika Novi Sad – Beč, 08.12.2026. – 09.12.2026.',
        quantity: 1,
        unitPrice: 10000,
        taxCategory: 'S',
        vatRate: 10,
        exemptionCode: null,
      },
    ]);
  });

  it('takes the net out of a gross domestic fare the same way the app does', () => {
    const [line] = sefLinesForTrip(
      trip({ priceIncludesVat: true, invoiceDomesticAmount: 11000 }),
      false,
    );

    expect(line?.unitPrice).toBe(10000);
  });

  it('splits domestic and foreign parts and adds tolls with their exemption codes', () => {
    const lines = sefLinesForTrip(
      trip({
        invoiceForeignAmount: 30000,
        invoiceExtraAmount: 2500,
        invoiceExtraDescription: 'Putarina Austrija',
      }),
      false,
    );

    expect(
      lines.map((line) => [
        line.name.split(', ')[1],
        line.taxCategory,
        line.unitPrice,
        line.exemptionCode,
      ]),
    ).toEqual([
      ['08.12.2026. – 09.12.2026. (deo u Srbiji)', 'S', 10000, null],
      [
        '08.12.2026. – 09.12.2026. (deo u inostranstvu)',
        'O',
        30000,
        SEF_FOREIGN_TRANSPORT_EXEMPTION,
      ],
      [undefined, 'O', 2500, SEF_FOREIGN_TRANSPORT_EXEMPTION],
    ]);
    expect(lines[2]?.name).toBe('Putarina Austrija');
  });
});

describe('buildSefDraft', () => {
  it('builds a sendable invoice dated today, due after the payment term', () => {
    const draft = buildSefDraft(input());

    expect(draft.problems).toEqual([]);
    expect(draft.ubl.issueDate).toBe('2026-12-11');
    expect(draft.ubl.dueDate).toBe('2026-12-26');
    expect(draft.ubl.supplyDate).toBe('2026-12-09');
    expect(draft.ubl.note).toBe('Ekskurzija');
    expect(draft.ubl.buyer.taxId).toBe('101987198');
    expect(draft.appTotals).toEqual({ netAmount: 10000, vatAmount: 1000, grossAmount: 11000 });
    expect(draft.warnings[0]).toContain('datum fakture 10.12.2026.');
  });

  it('bills a series month with one line per day and the whole month total', () => {
    const days = ['2026-12-01', '2026-12-02', '2026-12-03'].map((date, index) =>
      trip({
        id: `trip-${index}`,
        departureDate: day(date),
        returnDate: null,
        invoiceSupplyDate: null,
        invoiceDomesticAmount: 1000,
        invoiceNetAmount: 1000,
        invoiceVatAmount: 100,
        invoiceGrossAmount: 1100,
      }),
    );
    const draft = buildSefDraft(input({ trips: days, isSeriesMonth: true }));

    expect(draft.ubl.lines.map((line) => line.name)).toEqual([
      'Prevoz Novi Sad – Beč, 01.12.2026.',
      'Prevoz Novi Sad – Beč, 02.12.2026.',
      'Prevoz Novi Sad – Beč, 03.12.2026.',
    ]);
    expect(draft.ubl.supplyDate).toBe('2026-12-03');
    expect(draft.appTotals.grossAmount).toBe(3300);
  });

  it('bills each series day its share of a month typed with a four-decimal daily price', () => {
    // 100 / 3 = 33.3333 a day: the days carry 33.33, 33.33 and 33.34, VAT 3.33, 3.33 and 3.34.
    const shares = [
      { net: 33.33, vat: 3.33 },
      { net: 33.33, vat: 3.33 },
      { net: 33.34, vat: 3.34 },
    ];
    const days = shares.map((share, index) =>
      trip({
        id: `trip-${index}`,
        departureDate: day(`2026-12-0${index + 1}`),
        returnDate: null,
        invoiceSupplyDate: null,
        invoiceDomesticAmount: 33.3333,
        invoiceNetAmount: share.net,
        invoiceVatAmount: share.vat,
        invoiceGrossAmount: share.net + share.vat,
      }),
    );
    const draft = buildSefDraft(input({ trips: days, isSeriesMonth: true }));

    expect(draft.ubl.lines.map((line) => line.unitPrice)).toEqual([33.33, 33.33, 33.34]);
    expect(draft.appTotals).toEqual({ netAmount: 100, vatAmount: 10, grossAmount: 110 });
  });

  it('lists every reason at once', () => {
    const draft = buildSefDraft(
      input({
        trips: [trip({ invoiceCurrency: 'EUR' })],
        partner: { ...input().partner!, pib: '1234', registrationNumber: null },
        bankAccount: null,
        keyProblem: 'Prvo unesite i sačuvajte SEF API ključ.',
        supplierProblem: 'Podaci firme nisu potpuni (PIB).',
      }),
    );

    expect(draft.problems).toEqual([
      'Prvo unesite i sačuvajte SEF API ključ.',
      'Računi u EUR ne idu na SEF. Izdajte ih kao do sada.',
      'Podaci firme nisu potpuni (PIB).',
      'Unesite tekući račun firme u Podešavanja → SEF.',
      'PIB kupca mora imati 9 cifara. Ispravite partnera.',
      'Kupcu nedostaje matični broj (8 cifara). Dopunite partnera.',
    ]);
  });

  it('sends buyers without SEF, individuals and cash trips back to the ordinary invoice', () => {
    expect(buildSefDraft(input({ buyerRegisteredOnSef: false })).problems).toEqual([
      'Kupac nije registrovan na SEF-u. Izdajte mu običan račun iz programa.',
    ]);
    expect(
      buildSefDraft(input({ partner: { ...input().partner!, type: 'INDIVIDUAL' } })).problems,
    ).toEqual(['Kupac je fizičko lice i nije na SEF-u. Izdajte mu običan račun iz programa.']);
    expect(
      buildSefDraft(input({ trips: [trip({ paymentMethod: 'CASH', invoicedAt: null })] })).problems,
    ).toContain('Vožnja nije fakturisana preko računa. Prvo je fakturišite.');
    expect(buildSefDraft(input({ partner: null })).problems).toEqual([
      'Naručilac nije izabran iz šifarnika partnera. Na SEF ide samo račun partneru sa PIB-om.',
    ]);
  });

  it('asks to resave an invoice from the old km-based form', () => {
    expect(
      buildSefDraft(input({ trips: [trip({ invoiceDomesticAmount: null })] })).problems,
    ).toContain(
      'Faktura je sačuvana u starom obliku. Otvorite „Izmeni fakturu“ i sačuvajte je ponovo.',
    );
  });

  it('asks a public institution buyer for its JBKJS and a contract or order number', () => {
    const missing = buildSefDraft(
      input({
        budgetBuyer: { jbkjs: null, problem: 'Kupac je javna ustanova. Upišite JBKJS.' },
        references: { contractNumber: null, orderNumber: null },
      }),
    );

    expect(missing.problems).toEqual([
      'Kupac je javna ustanova. Upišite JBKJS.',
      'Kupac je javna ustanova: upišite broj ugovora ili broj narudžbenice.',
    ]);

    // In the preview the office has not typed the numbers yet: not a problem there.
    expect(
      buildSefDraft(input({ budgetBuyer: { jbkjs: '01244', problem: null } })).problems,
    ).toEqual([]);

    const ready = buildSefDraft(
      input({
        budgetBuyer: { jbkjs: '01244', problem: null },
        references: { contractNumber: null, orderNumber: 'NAR-77/2026' },
      }),
    );

    expect(ready.problems).toEqual([]);
    expect(ready.ubl.buyer.jbkjs).toBe('01244');
    expect(ready.ubl.orderNumber).toBe('NAR-77/2026');
    expect(ready.ubl.contractNumber).toBeNull();
  });

  it('does not ask an ordinary company for a contract number', () => {
    expect(
      buildSefDraft(input({ references: { contractNumber: null, orderNumber: null } })).problems,
    ).toEqual([]);
  });
});
