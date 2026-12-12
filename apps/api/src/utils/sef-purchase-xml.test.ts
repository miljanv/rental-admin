import { describe, expect, it } from 'vitest';

import { parseSefPurchaseDocument, toSupplierBankAccount } from './sef-purchase-xml';

/** Shaped after the envelope demo SEF returned for a fuel invoice (2026-12-11), cut down. */
const envelope = (body: string, pdf = 'JVBERi0x\n  LjQK') => `<?xml version="1.0" encoding="utf-8"?>
<env:DocumentEnvelope xmlns:env="urn:eFaktura:MinFinrs:envelop:schema">
  <env:DocumentHeader>
    <env:SalesInvoiceId>5883542</env:SalesInvoiceId>
    <env:PurchaseInvoiceId>5752011</env:PurchaseInvoiceId>
    <env:DocumentPdf mimeCode="application/pdf">${pdf}</env:DocumentPdf>
  </env:DocumentHeader>
  <env:DocumentBody>${body}</env:DocumentBody>
</env:DocumentEnvelope>`;

const line = (name: string) => `
      <cac:InvoiceLine>
        <cbc:ID>1</cbc:ID>
        <cac:Item><cbc:Name>${name}</cbc:Name><cac:ClassifiedTaxCategory><cbc:ID>S</cbc:ID></cac:ClassifiedTaxCategory></cac:Item>
      </cac:InvoiceLine>`;

const invoice = `
    <Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cbc="x" xmlns:cac="y">
      <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:mfin.gov.rs:srbdt:2022</cbc:CustomizationID>
      <cbc:ID>8916420086</cbc:ID>
      <cbc:IssueDate>2026-12-09</cbc:IssueDate>
      <cbc:DueDate>2026-12-30</cbc:DueDate>
      <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
      <cbc:Note>AKCIZA: DIZEL</cbc:Note>
      <cbc:DocumentCurrencyCode>RSD</cbc:DocumentCurrencyCode>
      <cac:InvoicePeriod><cbc:DescriptionCode>35</cbc:DescriptionCode></cac:InvoicePeriod>
      <cac:AdditionalDocumentReference><cbc:ID>114113688</cbc:ID><cbc:IssueDate>2026-11-30</cbc:IssueDate></cac:AdditionalDocumentReference>
      <cac:AccountingSupplierParty>
        <cac:Party>
          <cbc:EndpointID schemeID="9948">101987198</cbc:EndpointID>
          <cac:PartyName><cbc:Name>OMV Srbija doo Beograd</cbc:Name></cac:PartyName>
          <cac:PostalAddress><cbc:ID schemeID="GLN">101987198</cbc:ID><cbc:StreetName>Omladinskih brigada 90a</cbc:StreetName><cbc:CityName>Novi Beograd</cbc:CityName></cac:PostalAddress>
          <cac:PartyLegalEntity>
            <cbc:RegistrationName>OMV Srbija doo Beograd &amp; Co</cbc:RegistrationName>
            <cbc:CompanyID>17321480</cbc:CompanyID>
          </cac:PartyLegalEntity>
          <cac:Contact><cbc:ElectronicMail>fakture@omv.rs</cbc:ElectronicMail></cac:Contact>
        </cac:Party>
      </cac:AccountingSupplierParty>
      <cac:AccountingCustomerParty>
        <cac:Party><cac:PartyName><cbc:Name>RENTAL TRAVEL DOO NOVI SAD</cbc:Name></cac:PartyName></cac:Party>
      </cac:AccountingCustomerParty>
      <cac:Delivery><cbc:ActualDeliveryDate>2026-11-30</cbc:ActualDeliveryDate></cac:Delivery>
      <cac:PaymentMeans>
        <cbc:PaymentMeansCode>30</cbc:PaymentMeansCode>
        <cbc:PaymentID>8916420086</cbc:PaymentID>
        <cac:PayeeFinancialAccount><cbc:ID>265110031000049131</cbc:ID></cac:PayeeFinancialAccount>
      </cac:PaymentMeans>
      <cac:LegalMonetaryTotal>
        <cbc:LineExtensionAmount currencyID="RSD">3514603.97</cbc:LineExtensionAmount>
        <cbc:TaxExclusiveAmount currencyID="RSD">3514603.97</cbc:TaxExclusiveAmount>
        <cbc:TaxInclusiveAmount currencyID="RSD">4217524.72</cbc:TaxInclusiveAmount>
        <cbc:PayableAmount currencyID="RSD">4217524.72</cbc:PayableAmount>
      </cac:LegalMonetaryTotal>
      ${line('OMV EVRO DIZEL')}${line('Putarina')}${line('OMV EVRO DIZEL')}${line('AdBlue')}
    </Invoice>`;

describe('parseSefPurchaseDocument', () => {
  it('reads the number, dates, supplier, amounts and items of the invoice inside the envelope', () => {
    const document = parseSefPurchaseDocument(envelope(invoice));

    expect(document).toEqual({
      pdfBase64: 'JVBERi0xLjQK',
      documentNumber: '8916420086',
      typeCode: '380',
      isCreditNote: false,
      currency: 'RSD',
      // Not the 2026-11-30 of the referenced document, nor the envelope's own dates.
      issueDate: '2026-12-09',
      dueDate: '2026-12-30',
      supplyDate: '2026-11-30',
      supplier: {
        name: 'OMV Srbija doo Beograd',
        registrationName: 'OMV Srbija doo Beograd & Co',
        taxId: '101987198',
        registrationNumber: '17321480',
        bankAccount: '265-1100310000491-31',
        street: 'Omladinskih brigada 90a',
        city: 'Novi Beograd',
        email: 'fakture@omv.rs',
      },
      netAmount: 3514603.97,
      vatAmount: 702920.75,
      grossAmount: 4217524.72,
      note: 'AKCIZA: DIZEL',
      itemNames: ['OMV EVRO DIZEL', 'Putarina', 'AdBlue'],
    });
  });

  it('recognizes a credit note and its lines', () => {
    const creditNote = invoice
      .replace('<Invoice ', '<CreditNote ')
      .replace('</Invoice>', '</CreditNote>')
      .replace('<cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>', '')
      .replaceAll('cac:InvoiceLine', 'cac:CreditNoteLine');

    const document = parseSefPurchaseDocument(envelope(creditNote));

    expect(document?.isCreditNote).toBe(true);
    expect(document?.typeCode).toBeNull();
    expect(document?.itemNames).toEqual(['OMV EVRO DIZEL', 'Putarina', 'AdBlue']);
  });

  it('copes with a missing PDF and with text that is not an invoice', () => {
    expect(parseSefPurchaseDocument(envelope(invoice, ''))?.pdfBase64).toBeNull();
    expect(parseSefPurchaseDocument('{"Message":"Not found"}')).toBeNull();
  });
});

describe('toSupplierBankAccount', () => {
  it('writes SEF bare digits with dashes, keeps an IBAN and drops anything else', () => {
    expect(toSupplierBankAccount('265110031000049131')).toBe('265-1100310000491-31');
    expect(toSupplierBankAccount('160-0000000123456-78')).toBe('160-0000000123456-78');
    expect(toSupplierBankAccount('AT61 1904 3002 3457 3201')).toBe('AT611904300234573201');
    expect(toSupplierBankAccount('ne znam')).toBeNull();
    expect(toSupplierBankAccount(null)).toBeNull();
  });
});
