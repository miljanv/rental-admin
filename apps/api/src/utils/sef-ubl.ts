import type { SefInvoiceLineDto, SefInvoiceTotalsDto, SefTaxCategory } from '@rental-admin/shared';

/**
 * UBL 2.1 invoice for SEF, shaped after the Ministry of Finance examples "Faktura.xml" and
 * "Faktura sa oslobođenjem od PDV-a.xml" (efaktura.gov.rs → "Ажурирани примери XML датотека по
 * UBL 2.1 стандарду од 11.07.2025."). Pure: no I/O, so every case is unit tested.
 */
export const SEF_CUSTOMIZATION_ID = 'urn:cen.eu:en16931:2017#compliant#urn:mfin.gov.rs:srbdt:2022';
/** Commercial invoice. */
export const SEF_INVOICE_TYPE_CODE = '380';
/** InvoicePeriod DescriptionCode 35: VAT is due on the date of supply (datum prometa). */
export const SEF_TAX_POINT_SUPPLY_DATE = '35';
/** EndpointID scheme for a Serbian PIB. */
export const SEF_PIB_SCHEME = '9948';
/** "kom" in SEF's unit list (GET /api/publicApi/get-unit-measures). */
export const SEF_UNIT_PIECE = 'H87';
/** Credit transfer. */
export const SEF_PAYMENT_MEANS_CREDIT_TRANSFER = '30';

export interface SefUblParty {
  name: string;
  /** Full registered name; falls back to `name`. */
  registrationName: string;
  taxId: string;
  registrationNumber: string;
  street: string;
  city: string;
  postalCode: string | null;
  email: string | null;
  /** Public institution's JBKJS, written as PartyIdentification `JBKJS:12345`. */
  jbkjs?: string | null;
}

export interface SefUblLineInput {
  name: string;
  quantity: number;
  /** Net price of one unit in RSD. */
  unitPrice: number;
  taxCategory: SefTaxCategory;
  vatRate: number;
  exemptionCode: string | null;
}

export interface SefUblInvoiceInput {
  invoiceNumber: string;
  issueDate: string;
  dueDate: string;
  supplyDate: string;
  note: string | null;
  supplier: SefUblParty;
  buyer: SefUblParty;
  bankAccount: string | null;
  lines: SefUblLineInput[];
  /** Buyer's order (narudžbenica) and contract numbers; a public institution needs one. */
  orderNumber?: string | null;
  contractNumber?: string | null;
  /**
   * The invoice number the "poziv na broj" is made from. A resend after a cancel carries a
   * suffix ("RC-2026-0007-2"); the buyer should still pay against RC-2026-0007.
   */
  paymentReferenceNumber?: string;
  /**
   * The "poziv na broj" as is, e.g. a series number 26-RN002000424 that buyers already quote.
   * Overrides the one made from `paymentReferenceNumber`.
   */
  paymentId?: string;
}

interface TaxSubtotal {
  taxCategory: SefTaxCategory;
  vatRate: number;
  exemptionCode: string | null;
  taxableAmount: number;
  taxAmount: number;
}

export interface SefInvoiceCalculation {
  lines: SefInvoiceLineDto[];
  subtotals: TaxSubtotal[];
  totals: SefInvoiceTotalsDto;
}

/** Longest "poziv na broj" a domestic payment order takes. */
const PAYMENT_REFERENCE_MAX = 22;

/**
 * The invoice's "poziv na broj", without a model: only digits and hyphens are allowed there, so
 * "RC-2026-0009" becomes "2026-0009". Statement import matches it back to the invoice.
 */
export const sefPaymentReference = (invoiceNumber: string): string | null => {
  const reference = invoiceNumber
    .replace(/[^\d-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');

  return /\d/.test(reference) && reference.length <= PAYMENT_REFERENCE_MAX ? reference : null;
};

export const roundMoney = (value: number): number =>
  Math.round((value + Number.EPSILON) * 100) / 100;

const money = (value: number): string => roundMoney(value).toFixed(2);

/**
 * Line amounts are quantity × unit price; VAT is computed once per VAT category on the summed
 * taxable amount (EN 16931 BR-CO-17), so the totals always add up the way SEF checks them.
 */
export const calculateSefInvoice = (lines: SefUblLineInput[]): SefInvoiceCalculation => {
  const lineDtos: SefInvoiceLineDto[] = lines.map((line) => ({
    name: line.name,
    quantity: line.quantity,
    unitPrice: roundMoney(line.unitPrice),
    netAmount: roundMoney(line.quantity * roundMoney(line.unitPrice)),
    taxCategory: line.taxCategory,
    vatRate: line.vatRate,
    exemptionCode: line.exemptionCode,
  }));

  const byCategory = new Map<string, TaxSubtotal>();

  for (const line of lineDtos) {
    const key = `${line.taxCategory}|${line.vatRate}`;
    const subtotal = byCategory.get(key) ?? {
      taxCategory: line.taxCategory,
      vatRate: line.vatRate,
      exemptionCode: line.exemptionCode,
      taxableAmount: 0,
      taxAmount: 0,
    };
    subtotal.taxableAmount = roundMoney(subtotal.taxableAmount + line.netAmount);
    byCategory.set(key, subtotal);
  }

  const subtotals = [...byCategory.values()].map((subtotal) => ({
    ...subtotal,
    taxAmount: roundMoney((subtotal.taxableAmount * subtotal.vatRate) / 100),
  }));
  const netAmount = roundMoney(lineDtos.reduce((sum, line) => sum + line.netAmount, 0));
  const vatAmount = roundMoney(subtotals.reduce((sum, subtotal) => sum + subtotal.taxAmount, 0));

  return {
    lines: lineDtos,
    subtotals,
    totals: { netAmount, vatAmount, grossAmount: roundMoney(netAmount + vatAmount) },
  };
};

export const escapeXml = (value: string): string =>
  value
    // Characters XML 1.0 cannot carry at all.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

const el = (tag: string, value: string, attributes = ''): string =>
  `<${tag}${attributes}>${escapeXml(value)}</${tag}>`;

const amount = (tag: string, value: number): string =>
  `<${tag} currencyID="RSD">${money(value)}</${tag}>`;

const taxScheme = '<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>';

const party = (wrapper: string, value: SefUblParty): string =>
  [
    `<${wrapper}><cac:Party>`,
    el('cbc:EndpointID', value.taxId, ` schemeID="${SEF_PIB_SCHEME}"`),
    value.jbkjs
      ? `<cac:PartyIdentification>${el('cbc:ID', `JBKJS:${value.jbkjs}`)}</cac:PartyIdentification>`
      : '',
    `<cac:PartyName>${el('cbc:Name', value.name)}</cac:PartyName>`,
    '<cac:PostalAddress>',
    el('cbc:StreetName', value.street),
    el('cbc:CityName', value.city),
    value.postalCode ? el('cbc:PostalZone', value.postalCode) : '',
    '<cac:Country><cbc:IdentificationCode>RS</cbc:IdentificationCode></cac:Country>',
    '</cac:PostalAddress>',
    `<cac:PartyTaxScheme>${el('cbc:CompanyID', `RS${value.taxId}`)}${taxScheme}</cac:PartyTaxScheme>`,
    '<cac:PartyLegalEntity>',
    el('cbc:RegistrationName', value.registrationName || value.name),
    el('cbc:CompanyID', value.registrationNumber),
    '</cac:PartyLegalEntity>',
    value.email ? `<cac:Contact>${el('cbc:ElectronicMail', value.email)}</cac:Contact>` : '',
    `</cac:Party></${wrapper}>`,
  ].join('');

const category = (
  tag: string,
  value: { taxCategory: SefTaxCategory; vatRate: number; exemptionCode: string | null },
  withExemption: boolean,
): string =>
  [
    `<${tag}>`,
    el('cbc:ID', value.taxCategory),
    el('cbc:Percent', String(value.vatRate)),
    withExemption && value.exemptionCode
      ? el('cbc:TaxExemptionReasonCode', value.exemptionCode)
      : '',
    taxScheme,
    `</${tag}>`,
  ].join('');

export const buildSefUbl = (
  input: SefUblInvoiceInput,
): { xml: string; calculation: SefInvoiceCalculation } => {
  const calculation = calculateSefInvoice(input.lines);
  const { totals } = calculation;
  const paymentReference =
    input.paymentId ?? sefPaymentReference(input.paymentReferenceNumber ?? input.invoiceNumber);

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"',
    ' xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"',
    ' xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">',
    el('cbc:CustomizationID', SEF_CUSTOMIZATION_ID),
    el('cbc:ID', input.invoiceNumber),
    el('cbc:IssueDate', input.issueDate),
    el('cbc:DueDate', input.dueDate),
    el('cbc:InvoiceTypeCode', SEF_INVOICE_TYPE_CODE),
    input.note ? el('cbc:Note', input.note) : '',
    el('cbc:DocumentCurrencyCode', 'RSD'),
    `<cac:InvoicePeriod>${el('cbc:DescriptionCode', SEF_TAX_POINT_SUPPLY_DATE)}</cac:InvoicePeriod>`,
    input.orderNumber
      ? `<cac:OrderReference>${el('cbc:ID', input.orderNumber)}</cac:OrderReference>`
      : '',
    input.contractNumber
      ? `<cac:ContractDocumentReference>${el('cbc:ID', input.contractNumber)}</cac:ContractDocumentReference>`
      : '',
    party('cac:AccountingSupplierParty', input.supplier),
    party('cac:AccountingCustomerParty', input.buyer),
    `<cac:Delivery>${el('cbc:ActualDeliveryDate', input.supplyDate)}</cac:Delivery>`,
    input.bankAccount
      ? [
          '<cac:PaymentMeans>',
          el('cbc:PaymentMeansCode', SEF_PAYMENT_MEANS_CREDIT_TRANSFER),
          paymentReference ? el('cbc:PaymentID', paymentReference) : '',
          `<cac:PayeeFinancialAccount>${el('cbc:ID', input.bankAccount)}</cac:PayeeFinancialAccount>`,
          '</cac:PaymentMeans>',
        ].join('')
      : '',
    '<cac:TaxTotal>',
    amount('cbc:TaxAmount', totals.vatAmount),
    ...calculation.subtotals.map((subtotal) =>
      [
        '<cac:TaxSubtotal>',
        amount('cbc:TaxableAmount', subtotal.taxableAmount),
        amount('cbc:TaxAmount', subtotal.taxAmount),
        category('cac:TaxCategory', subtotal, true),
        '</cac:TaxSubtotal>',
      ].join(''),
    ),
    '</cac:TaxTotal>',
    '<cac:LegalMonetaryTotal>',
    amount('cbc:LineExtensionAmount', totals.netAmount),
    amount('cbc:TaxExclusiveAmount', totals.netAmount),
    amount('cbc:TaxInclusiveAmount', totals.grossAmount),
    amount('cbc:AllowanceTotalAmount', 0),
    amount('cbc:PrepaidAmount', 0),
    amount('cbc:PayableRoundingAmount', 0),
    amount('cbc:PayableAmount', totals.grossAmount),
    '</cac:LegalMonetaryTotal>',
    ...calculation.lines.map((line, index) =>
      [
        '<cac:InvoiceLine>',
        el('cbc:ID', String(index + 1)),
        el('cbc:InvoicedQuantity', String(line.quantity), ` unitCode="${SEF_UNIT_PIECE}"`),
        amount('cbc:LineExtensionAmount', line.netAmount),
        '<cac:Item>',
        el('cbc:Name', line.name),
        category('cac:ClassifiedTaxCategory', line, false),
        '</cac:Item>',
        `<cac:Price>${amount('cbc:PriceAmount', line.unitPrice)}</cac:Price>`,
        '</cac:InvoiceLine>',
      ].join(''),
    ),
    '</Invoice>',
  ].join('');

  return { xml, calculation };
};
