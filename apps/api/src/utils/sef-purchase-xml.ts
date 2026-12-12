import { roundMoney } from './sef-ubl';

/**
 * Reads what the app needs from SEF's purchase-invoice envelope (GET purchase-invoice/xml): the
 * PDF SEF rendered, and from the UBL document inside it the number, dates, supplier, amounts and
 * item names. UBL here is flat and namespaced the same way on every invoice, so a few targeted
 * patterns are enough; no XML library is needed. Pure, so every case is unit tested.
 */

/** UBL InvoiceTypeCode: 380 invoice, 381 credit note, 383 debit note, 386 prepayment. */
export const UBL_COMMERCIAL_INVOICE = '380';

export interface SefPurchaseDocument {
  pdfBase64: string | null;
  documentNumber: string;
  /** 380 for an ordinary invoice; null for a CreditNote document. */
  typeCode: string | null;
  isCreditNote: boolean;
  currency: string;
  issueDate: string | null;
  dueDate: string | null;
  /** Datum prometa: ActualDeliveryDate, else the invoice period end. */
  supplyDate: string | null;
  supplier: {
    name: string;
    registrationName: string;
    taxId: string | null;
    registrationNumber: string | null;
  };
  netAmount: number;
  vatAmount: number;
  grossAmount: number;
  note: string | null;
  /** Item names in order, each once. */
  itemNames: string[];
}

const decodeXml = (value: string): string =>
  value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_match, code: string) =>
      String.fromCodePoint(parseInt(code, 16)),
    )
    .replace(/&amp;/g, '&')
    .trim();

/** Text of the first `<tag …>text</tag>` in `xml`. */
const first = (xml: string, tag: string): string | null => {
  const match = new RegExp(`<${tag}(?:\\s[^>]*)?>([^<]*)</${tag}>`).exec(xml);
  const value = match?.[1] === undefined ? '' : decodeXml(match[1]);

  return value ? value : null;
};

/** The part between `<tag>` and `</tag>`, or '' when there is none. */
const section = (xml: string, tag: string): string => {
  const start = xml.search(new RegExp(`<${tag}(?:\\s[^>]*)?>`));
  const end = xml.indexOf(`</${tag}>`, Math.max(start, 0));

  return start === -1 || end === -1 ? '' : xml.slice(start, end);
};

const amount = (xml: string, tag: string): number | null => {
  const value = first(xml, tag);
  const parsed = value === null ? Number.NaN : Number(value);

  return Number.isFinite(parsed) ? parsed : null;
};

export const parseSefPurchaseDocument = (envelope: string): SefPurchaseDocument | null => {
  const bodyStart = envelope.search(/<(?:[\w-]+:)?(?:Invoice|CreditNote)[\s>]/);

  if (bodyStart === -1) {
    return null;
  }

  const body = envelope.slice(bodyStart);
  const isCreditNote = /^<(?:[\w-]+:)?CreditNote[\s>]/.test(body);
  const supplierParty = section(body, 'cac:AccountingSupplierParty');
  const legalEntity = section(supplierParty, 'cac:PartyLegalEntity');
  const totals = section(body, 'cac:LegalMonetaryTotal');
  const net = amount(totals, 'cbc:TaxExclusiveAmount') ?? 0;
  const gross =
    amount(totals, 'cbc:TaxInclusiveAmount') ?? amount(totals, 'cbc:PayableAmount') ?? 0;
  const lineTag = isCreditNote ? 'cac:CreditNoteLine' : 'cac:InvoiceLine';
  const itemNames = [
    ...new Set(
      body
        .split(`<${lineTag}>`)
        .slice(1)
        .map((line) => first(section(line, 'cac:Item'), 'cbc:Name'))
        .filter((name): name is string => name !== null),
    ),
  ];
  const pdf = /<env:DocumentPdf(?:\s[^>]*)?>([^<]+)<\/env:DocumentPdf>/.exec(envelope)?.[1];
  const name = first(section(supplierParty, 'cac:PartyName'), 'cbc:Name');
  const registrationName = first(legalEntity, 'cbc:RegistrationName');

  return {
    pdfBase64: pdf ? pdf.replace(/\s+/g, '') : null,
    documentNumber: first(body, 'cbc:ID') ?? '',
    typeCode: first(body, 'cbc:InvoiceTypeCode'),
    isCreditNote,
    currency: first(body, 'cbc:DocumentCurrencyCode') ?? 'RSD',
    issueDate: first(body, 'cbc:IssueDate'),
    dueDate: first(body, 'cbc:DueDate'),
    supplyDate:
      first(section(body, 'cac:Delivery'), 'cbc:ActualDeliveryDate') ??
      first(section(body, 'cac:InvoicePeriod'), 'cbc:EndDate'),
    supplier: {
      name: name ?? registrationName ?? '',
      registrationName: registrationName ?? name ?? '',
      taxId: first(supplierParty, 'cbc:EndpointID'),
      registrationNumber: first(legalEntity, 'cbc:CompanyID'),
    },
    netAmount: roundMoney(net),
    vatAmount: roundMoney(gross - net),
    grossAmount: roundMoney(gross),
    note: first(body, 'cbc:Note'),
    itemNames,
  };
};
