import { describe, expect, it } from 'vitest';

import {
  buildSefUbl,
  calculateSefInvoice,
  escapeXml,
  SEF_CUSTOMIZATION_ID,
  sefPaymentReference,
  type SefUblInvoiceInput,
} from './sef-ubl';

const party = (taxId: string, registrationNumber: string) => ({
  name: `Firma ${taxId}`,
  registrationName: `Firma ${taxId} DOO`,
  taxId,
  registrationNumber,
  street: 'Mornarska 57',
  city: 'Novi Sad',
  postalCode: '21000',
  email: null,
});

const invoice = (overrides: Partial<SefUblInvoiceInput> = {}): SefUblInvoiceInput => ({
  invoiceNumber: 'RC-2026-0007',
  issueDate: '2026-12-11',
  dueDate: '2026-12-26',
  supplyDate: '2026-12-10',
  note: null,
  supplier: party('114113688', '21973181'),
  buyer: party('101987198', '17321480'),
  bankAccount: '160-0000000123456-78',
  lines: [
    {
      name: 'Prevoz putnika Novi Sad – Beograd',
      quantity: 1,
      unitPrice: 10000,
      taxCategory: 'S',
      vatRate: 10,
      exemptionCode: null,
    },
  ],
  ...overrides,
});

const tag = (xml: string, name: string): string[] =>
  [...xml.matchAll(new RegExp(`<${name}[^>]*>([^<]*)</${name}>`, 'g'))].map(
    (match) => match[1] ?? '',
  );

describe('calculateSefInvoice', () => {
  it('computes VAT once per category on the summed taxable amount', () => {
    const result = calculateSefInvoice([
      {
        name: 'Dan 1',
        quantity: 1,
        unitPrice: 909.09,
        taxCategory: 'S',
        vatRate: 10,
        exemptionCode: null,
      },
      {
        name: 'Dan 2',
        quantity: 1,
        unitPrice: 909.09,
        taxCategory: 'S',
        vatRate: 10,
        exemptionCode: null,
      },
      {
        name: 'Ino',
        quantity: 1,
        unitPrice: 5000,
        taxCategory: 'O',
        vatRate: 0,
        exemptionCode: 'PDV-RS-12-6-2',
      },
      {
        name: 'Putarina',
        quantity: 1,
        unitPrice: 1234.5,
        taxCategory: 'OE',
        vatRate: 0,
        exemptionCode: 'PDV-RS-17-4-3',
      },
    ]);

    expect(result.subtotals).toEqual([
      {
        taxCategory: 'S',
        vatRate: 10,
        exemptionCode: null,
        taxableAmount: 1818.18,
        taxAmount: 181.82,
      },
      {
        taxCategory: 'O',
        vatRate: 0,
        exemptionCode: 'PDV-RS-12-6-2',
        taxableAmount: 5000,
        taxAmount: 0,
      },
      {
        taxCategory: 'OE',
        vatRate: 0,
        exemptionCode: 'PDV-RS-17-4-3',
        taxableAmount: 1234.5,
        taxAmount: 0,
      },
    ]);
    expect(result.totals).toEqual({ netAmount: 8052.68, vatAmount: 181.82, grossAmount: 8234.5 });
  });

  it('multiplies quantity by the rounded unit price', () => {
    const result = calculateSefInvoice([
      {
        name: 'Dan',
        quantity: 22,
        unitPrice: 1000.005,
        taxCategory: 'S',
        vatRate: 10,
        exemptionCode: null,
      },
    ]);

    expect(result.lines[0]?.netAmount).toBe(22000.22);
    expect(result.totals.vatAmount).toBe(2200.02);
  });
});

describe('buildSefUbl', () => {
  it('follows the Ministry example for a domestic invoice', () => {
    const { xml } = buildSefUbl(invoice());

    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(tag(xml, 'cbc:CustomizationID')).toEqual([SEF_CUSTOMIZATION_ID]);
    expect(tag(xml, 'cbc:InvoiceTypeCode')).toEqual(['380']);
    expect(tag(xml, 'cbc:DescriptionCode')).toEqual(['35']);
    expect(tag(xml, 'cbc:ActualDeliveryDate')).toEqual(['2026-12-10']);
    expect(tag(xml, 'cbc:DocumentCurrencyCode')).toEqual(['RSD']);
    expect(xml).toContain('<cbc:EndpointID schemeID="9948">114113688</cbc:EndpointID>');
    expect(tag(xml, 'cbc:CompanyID')).toEqual([
      'RS114113688',
      '21973181',
      'RS101987198',
      '17321480',
    ]);
    expect(tag(xml, 'cbc:PaymentMeansCode')).toEqual(['30']);
    expect(tag(xml, 'cbc:PaymentID')).toEqual(['2026-0007']);
    expect(xml).toContain('<cbc:TaxAmount currencyID="RSD">1000.00</cbc:TaxAmount>');
    expect(xml).toContain('<cbc:PayableAmount currencyID="RSD">11000.00</cbc:PayableAmount>');
    expect(xml).toContain('<cbc:InvoicedQuantity unitCode="H87">1</cbc:InvoicedQuantity>');
    expect(xml).not.toContain('TaxExemptionReasonCode');
  });

  it('puts the exemption reason on the tax subtotal, not on the line', () => {
    const { xml } = buildSefUbl(
      invoice({
        lines: [
          {
            name: 'Ino deo',
            quantity: 1,
            unitPrice: 5000,
            taxCategory: 'O',
            vatRate: 0,
            exemptionCode: 'PDV-RS-12-6-2',
          },
        ],
      }),
    );
    const subtotal = xml.slice(xml.indexOf('<cac:TaxSubtotal>'), xml.indexOf('</cac:TaxSubtotal>'));
    const line = xml.slice(xml.indexOf('<cac:InvoiceLine>'));

    expect(subtotal).toContain(
      '<cbc:TaxExemptionReasonCode>PDV-RS-12-6-2</cbc:TaxExemptionReasonCode>',
    );
    expect(line).not.toContain('TaxExemptionReasonCode');
    expect(xml).toContain(
      '<cbc:TaxInclusiveAmount currencyID="RSD">5000.00</cbc:TaxInclusiveAmount>',
    );
  });

  it('escapes every text and leaves out empty optional parts', () => {
    const { xml } = buildSefUbl(
      invoice({
        note: 'Ture & "povratak" <test>',
        bankAccount: null,
        buyer: { ...party('101987198', '17321480'), name: "Kupac D'O & O", postalCode: null },
      }),
    );

    expect(xml).toContain('<cbc:Note>Ture &amp; &quot;povratak&quot; &lt;test&gt;</cbc:Note>');
    expect(xml).toContain('<cbc:Name>Kupac D&apos;O &amp; O</cbc:Name>');
    expect(xml).not.toContain('PaymentMeans');
    expect(tag(xml, 'cbc:PostalZone')).toEqual(['21000']);
    expect(xml).not.toContain('PartyIdentification');
    expect(xml).not.toContain('OrderReference');
    expect(xml).not.toContain('ContractDocumentReference');
  });

  it('marks a public institution buyer with its JBKJS and carries its order and contract', () => {
    const { xml } = buildSefUbl(
      invoice({
        buyer: { ...party('101456803', '08050481'), jbkjs: '01244' },
        orderNumber: 'NAR-77/2026',
        contractNumber: '404-12/2026',
      }),
    );
    const buyer = xml.slice(xml.indexOf('<cac:AccountingCustomerParty>'));

    // Same place as in the Ministry example: right after the buyer's EndpointID.
    expect(buyer).toContain(
      '<cbc:EndpointID schemeID="9948">101456803</cbc:EndpointID><cac:PartyIdentification><cbc:ID>JBKJS:01244</cbc:ID></cac:PartyIdentification>',
    );
    expect(xml.indexOf('<cac:OrderReference>')).toBeGreaterThan(
      xml.indexOf('</cac:InvoicePeriod>'),
    );
    expect(xml.indexOf('<cac:ContractDocumentReference>')).toBeGreaterThan(
      xml.indexOf('</cac:OrderReference>'),
    );
    expect(xml.indexOf('<cac:ContractDocumentReference>')).toBeLessThan(
      xml.indexOf('<cac:AccountingSupplierParty>'),
    );
    expect(tag(xml, 'cbc:ID')).toEqual(
      expect.arrayContaining(['NAR-77/2026', '404-12/2026', 'JBKJS:01244']),
    );
  });
});

describe('sefPaymentReference', () => {
  it('keeps only digits and hyphens of the invoice number', () => {
    expect(sefPaymentReference('RC-2026-0007')).toBe('2026-0007');
    expect(sefPaymentReference('RC-2026-0007-2')).toBe('2026-0007-2');
    expect(sefPaymentReference('RC 2026/0007')).toBe('2026-0007');
  });

  it('keeps the RC number of the first send on a resend after a cancel', () => {
    const { xml } = buildSefUbl(
      invoice({ invoiceNumber: 'RC-2026-0007-2', paymentReferenceNumber: 'RC-2026-0007' }),
    );
    expect(tag(xml, 'cbc:ID')[0]).toBe('RC-2026-0007-2');
    expect(tag(xml, 'cbc:PaymentID')).toEqual(['2026-0007']);
  });

  it('leaves the reference out when nothing usable is left', () => {
    expect(sefPaymentReference('RACUN')).toBeNull();
    expect(sefPaymentReference('1234567890-1234567890-12')).toBeNull();
  });
});

describe('escapeXml', () => {
  it('drops control characters XML cannot carry', () => {
    expect(escapeXml('a\u0001b\u000Bc\nd')).toBe('abc\nd');
  });
});
