/** Which SEF (Sistem e-faktura) environment a firm's API key belongs to. */
export const SEF_ENVIRONMENTS = ['DEMO', 'PRODUCTION'] as const;

export type SefEnvironment = (typeof SEF_ENVIRONMENTS)[number];

export const SEF_ENVIRONMENT_LABELS: Record<SefEnvironment, string> = {
  DEMO: 'Demo (probno okruženje)',
  PRODUCTION: 'Produkcija',
};

/**
 * A firm's SEF connection as the office sees it. The API key itself never leaves the API: only
 * whether one is saved and its last four characters, so the office can tell which key it is.
 */
export interface SefSettingsDto {
  environment: SefEnvironment;
  apiKeyConfigured: boolean;
  /** Last four characters of the saved key, e.g. "…3f9a". Null when no key is saved. */
  apiKeyHint: string | null;
  apiKeyUpdatedAt: string | null;
  /** Seller's bank account on SEF invoices, e.g. 160-0000000123456-78. */
  bankAccount: string | null;
  /** Days from the invoice date to the due date. */
  paymentDays: number;
  /** Invoice series, e.g. "RN002" for 26-RN002000424. Null: the app's RC-GGGG-NNNN numbers. */
  invoiceSeries: string | null;
}

/**
 * The SEF invoice number in a firm's own series: two-digit year, the series and a six-digit
 * number that restarts each year, e.g. 26-RN002000424.
 */
export const formatSefSeriesNumber = (series: string, year: number, sequence: number): string =>
  `${String(year % 100).padStart(2, '0')}-${series}${String(sequence).padStart(6, '0')}`;

/** The year and number of an invoice number in this series, or null when it is not one. */
export const parseSefSeriesNumber = (
  series: string,
  value: string | null | undefined,
): { year: number; sequence: number } | null => {
  const match = value?.trim().match(/^(\d{2})-([A-Z0-9]+?)(\d{6})$/);
  if (!match || match[2] !== series) return null;
  return { year: 2000 + Number(match[1]), sequence: Number(match[3]) };
};

/** Result of calling SEF with the saved key. `ok: false` is an answer, not an API error. */
export interface SefConnectionTestDto {
  ok: boolean;
  message: string;
  checkedAt: string;
}

export const SEF_INVOICE_STATUSES = [
  'PENDING',
  'FAILED',
  'NEW',
  'DRAFT',
  'SENDING',
  'SENT',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
  'STORNO',
  'PAID',
  'OVERDUE',
  'ARCHIVED',
  'DELETED',
  'MISTAKE',
  'UNKNOWN',
] as const;

export type SefInvoiceStatus = (typeof SEF_INVOICE_STATUSES)[number];

export const SEF_INVOICE_STATUS_LABELS: Record<SefInvoiceStatus, string> = {
  PENDING: 'Šalje se',
  FAILED: 'Nije poslat',
  NEW: 'Nov',
  DRAFT: 'Nacrt',
  SENDING: 'Šalje se',
  SENT: 'Poslat',
  APPROVED: 'Prihvaćen',
  REJECTED: 'Odbijen',
  CANCELLED: 'Otkazan',
  STORNO: 'Storniran',
  PAID: 'Plaćen',
  OVERDUE: 'Dospeo',
  ARCHIVED: 'Arhiviran',
  DELETED: 'Obrisan',
  MISTAKE: 'Greška na SEF-u',
  UNKNOWN: 'Nepoznat',
};

/**
 * Statuses in which the invoice stands on SEF and binds the trip: it cannot be edited, deleted
 * or sent again until it is cancelled or storno. PENDING counts too: SEF may already have it.
 */
export const SEF_INVOICE_ACTIVE_STATUSES: readonly SefInvoiceStatus[] = [
  'PENDING',
  'NEW',
  'DRAFT',
  'SENDING',
  'SENT',
  'APPROVED',
  'PAID',
  'OVERDUE',
  'ARCHIVED',
  'UNKNOWN',
];

export const isSefInvoiceActive = (status: SefInvoiceStatus): boolean =>
  SEF_INVOICE_ACTIVE_STATUSES.includes(status);

/** Before the buyer answers, the seller cancels; afterwards only storno is possible. */
export const SEF_INVOICE_CANCELLABLE_STATUSES: readonly SefInvoiceStatus[] = [
  'NEW',
  'DRAFT',
  'SENDING',
  'SENT',
];
export const SEF_INVOICE_STORNO_STATUSES: readonly SefInvoiceStatus[] = [
  'APPROVED',
  'PAID',
  'OVERDUE',
  'ARCHIVED',
];

/**
 * The buyer rejected it, or it was stornoed: the invoice no longer counts. Its trip leaves
 * receivables, revenue and VAT, and a new invoice needs a new trip.
 */
export const SEF_INVOICE_VOID_STATUSES = ['REJECTED', 'STORNO'] as const;

export type SefInvoiceVoidStatus = (typeof SEF_INVOICE_VOID_STATUSES)[number];

export const isSefInvoiceVoidStatus = (status: SefInvoiceStatus): status is SefInvoiceVoidStatus =>
  (SEF_INVOICE_VOID_STATUSES as readonly SefInvoiceStatus[]).includes(status);

export type SefInvoiceTargetType = 'TRIP' | 'TRIP_SERIES_MONTH';

/** Groups of the outgoing invoices list ("Izlazni računi"). */
export const SEF_SALES_INVOICE_FILTERS = [
  'ALL',
  'ATTENTION',
  'WAITING',
  'APPROVED',
  'CLOSED',
] as const;

export type SefSalesInvoiceFilter = (typeof SEF_SALES_INVOICE_FILTERS)[number];

export const SEF_SALES_INVOICE_FILTER_LABELS: Record<SefSalesInvoiceFilter, string> = {
  ALL: 'Svi',
  ATTENTION: 'Traže pažnju',
  WAITING: 'Čekaju kupca',
  APPROVED: 'Prihvaćeni',
  CLOSED: 'Otkazani i stornirani',
};

/**
 * Statuses behind each group. ATTENTION lists only the latest attempt of an invoice: a failed one
 * that was sent again since needs nothing more.
 */
export const SEF_SALES_INVOICE_FILTER_STATUSES: Record<
  Exclude<SefSalesInvoiceFilter, 'ALL'>,
  readonly SefInvoiceStatus[]
> = {
  ATTENTION: ['MISTAKE', 'REJECTED', 'FAILED', 'UNKNOWN'],
  WAITING: ['PENDING', 'NEW', 'DRAFT', 'SENDING', 'SENT'],
  APPROVED: ['APPROVED', 'PAID', 'OVERDUE', 'ARCHIVED'],
  CLOSED: ['CANCELLED', 'STORNO', 'DELETED'],
};

/** One row of "Izlazni računi": the SEF invoice, its buyer and the trip to open. */
export interface SefSalesInvoiceListItemDto extends SefInvoiceDto {
  buyerName: string | null;
  /** The trip to open: the invoiced trip, or the first day of a series month. */
  tripId: string | null;
  tripReferenceNumber: string | null;
  /** Trips on the invoice (more than one for a series month). */
  tripCount: number;
  /** A later attempt of the same invoice exists (sent again after a failure or cancellation). */
  superseded: boolean;
}

/** VAT category of one invoice line, as SEF names it. */
export type SefTaxCategory = 'S' | 'O' | 'OE';

export interface SefInvoiceLineDto {
  name: string;
  quantity: number;
  unitPrice: number;
  netAmount: number;
  taxCategory: SefTaxCategory;
  vatRate: number;
  /** SEF exemption code for O/OE lines, e.g. PDV-RS-12-6-2. */
  exemptionCode: string | null;
}

export interface SefInvoiceTotalsDto {
  netAmount: number;
  vatAmount: number;
  grossAmount: number;
}

export interface SefInvoiceDto {
  id: string;
  targetType: SefInvoiceTargetType;
  invoiceNumber: string;
  environment: SefEnvironment;
  status: SefInvoiceStatus;
  sefSalesInvoiceId: string | null;
  lastError: string | null;
  netAmount: number;
  vatAmount: number;
  grossAmount: number;
  sentAt: string | null;
  sentByUsername: string | null;
  statusCheckedAt: string | null;
  cancelComment: string | null;
  stornoNumber: string | null;
  stornoComment: string | null;
  /** Buyer's contract / order number on the invoice (required by public institutions). */
  contractNumber: string | null;
  orderNumber: string | null;
  createdAt: string;
}

/** What "Pošalji na SEF" would send, and every reason it cannot be sent yet. */
export interface SefInvoicePreviewDto {
  targetType: SefInvoiceTargetType;
  /** Trips the invoice covers (one, or every day of a series month). */
  tripCount: number;
  /** The number SEF will get; null when one is assigned at sending. */
  invoiceNumber: string | null;
  environment: SefEnvironment;
  /** Always the day of sending: SEF refuses any other issue date. */
  issueDate: string;
  supplyDate: string | null;
  dueDate: string;
  buyer: {
    name: string;
    taxId: string | null;
    registrationNumber: string | null;
    /** Null when SEF could not be asked (no key, SEF down, no PIB). */
    registeredOnSef: boolean | null;
    /**
     * A public institution (korisnik javnih sredstava): the invoice carries its JBKJS, a contract
     * or order number, and is registered in the central invoice register (CRF).
     */
    budgetUser: boolean;
    /** JBKJS on the invoice: the partner's, or found in SEF's company register. */
    jbkjs: string | null;
    /** SEF's register of public institutions is still downloading: ask again in a few seconds. */
    jbkjsLookupPending: boolean;
  };
  /** Contract / order number to prefill: the last ones sent to this buyer. */
  references: SefInvoiceReferences;
  lines: SefInvoiceLineDto[];
  totals: SefInvoiceTotalsDto;
  /** The figures on the trip's invoice; they can differ from SEF's by rounding cents. */
  appTotals: SefInvoiceTotalsDto;
  /** Blocking problems, in Serbian. Empty means it can be sent. */
  problems: string[];
  /** Worth knowing before sending, but not blocking (dates, rounding). */
  warnings: string[];
}

/**
 * The buyer's own document numbers on the invoice. A public institution needs at least one:
 * SEF refuses its invoice otherwise (UBLOrderNumberLotNumberOrContractNumberIsRequired).
 */
export interface SefInvoiceReferences {
  contractNumber: string | null;
  orderNumber: string | null;
}

/** SEF state of one trip's invoice: the current one and earlier attempts, newest first. */
export interface TripSefStateDto {
  /** Whether the trip has an account invoice that could go to SEF at all. */
  invoiced: boolean;
  targetType: SefInvoiceTargetType;
  current: SefInvoiceDto | null;
  history: SefInvoiceDto[];
}

/** Status of an incoming (purchase) invoice on SEF (PurchaseInvoiceStatus). */
export const SEF_PURCHASE_INVOICE_STATUSES = [
  'NEW',
  'SEEN',
  'RENOTIFIED',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
  'STORNO',
  'DELETED',
  'SENDINGINPROGRESS',
  'UNKNOWN',
] as const;

export type SefPurchaseInvoiceStatus = (typeof SEF_PURCHASE_INVOICE_STATUSES)[number];

export const SEF_PURCHASE_INVOICE_STATUS_LABELS: Record<SefPurchaseInvoiceStatus, string> = {
  NEW: 'Nov',
  SEEN: 'Pregledan',
  RENOTIFIED: 'Ponovo poslat',
  APPROVED: 'Prihvaćen',
  REJECTED: 'Odbijen',
  CANCELLED: 'Otkazan',
  STORNO: 'Storniran',
  DELETED: 'Obrisan',
  SENDINGINPROGRESS: 'Stiže',
  UNKNOWN: 'Nepoznat',
};

/** Statuses SEF can filter the list by (PurchaseInvoiceStatusFilter). */
export const SEF_PURCHASE_INVOICE_STATUS_FILTERS = [
  'NEW',
  'SEEN',
  'RENOTIFIED',
  'APPROVED',
  'REJECTED',
  'STORNO',
] as const satisfies readonly SefPurchaseInvoiceStatus[];

export type SefPurchaseInvoiceStatusFilter = (typeof SEF_PURCHASE_INVOICE_STATUS_FILTERS)[number];

/** The buyer still has to accept or reject these. */
export const SEF_PURCHASE_INVOICE_ANSWERABLE_STATUSES: readonly SefPurchaseInvoiceStatus[] = [
  'NEW',
  'SEEN',
  'RENOTIFIED',
];

/** One incoming invoice as SEF lists it, plus what the app knows about it. */
export interface SefPurchaseInvoiceDto {
  /** SEF's PurchaseInvoiceId. */
  id: string;
  documentNumber: string;
  /** SEF's DocumentType: Invoice, CreditNote, DebitNote, Prepayment… */
  documentType: string;
  status: SefPurchaseInvoiceStatus;
  supplierName: string;
  supplierTaxId: string | null;
  supplierRegistrationNumber: string | null;
  netAmount: number;
  vatAmount: number;
  grossAmount: number;
  currency: string;
  deliveryDate: string | null;
  dueDate: string | null;
  sentAt: string | null;
  /** The expense it was turned into, if any. */
  expenseId: string | null;
  /** Why it cannot become an expense in one click (credit note, foreign currency…); null when it can. */
  expenseBlockedReason: string | null;
}

/** What "Prebaci u troškove" will save, read from the invoice itself. */
export interface SefPurchaseInvoiceExpenseDraftDto {
  invoiceId: string;
  invoiceNumber: string;
  /** The supplier as it will be saved: an existing one matched by PIB, or a new one. */
  supplierName: string;
  supplierExists: boolean;
  /**
   * The account the invoice asks to be paid to, saved on the supplier when it is not on any
   * supplier yet. Null when the invoice has none.
   */
  supplierBankAccount: string | null;
  /** The account is already on this supplier (or on another one, then it is left alone). */
  supplierBankAccountKnown: boolean;
  issuedAt: string;
  supplyDate: string;
  description: string;
  netAmount: number;
  vatAmount: number;
  grossAmount: number;
}
