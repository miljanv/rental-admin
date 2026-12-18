import type { PaginationMeta } from './api';
import type { SefInvoiceStatus } from './sef';
import type { Currency } from './transaction';

/** Groups of the issued invoices list ("Fakture → Izdate"). */
export const ISSUED_INVOICE_FILTERS = [
  'ALL',
  'UNPAID',
  'OVERDUE',
  'PAID',
  'SEF_ATTENTION',
  'VOIDED',
  'UNINVOICED',
] as const;

export type IssuedInvoiceFilter = (typeof ISSUED_INVOICE_FILTERS)[number];

export const ISSUED_INVOICE_FILTER_LABELS: Record<IssuedInvoiceFilter, string> = {
  ALL: 'Sve',
  UNPAID: 'Neplaćene',
  OVERDUE: 'Kasne',
  PAID: 'Plaćene',
  SEF_ATTENTION: 'Greška na SEF-u',
  VOIDED: 'Odbijene i stornirane',
  UNINVOICED: 'Nefakturisane vožnje',
};

/** Whether the invoice reached SEF; combines with the other filters. */
export const ISSUED_INVOICE_SEF_FILTERS = ['ALL', 'SENT', 'NOT_SENT'] as const;

export type IssuedInvoiceSefFilter = (typeof ISSUED_INVOICE_SEF_FILTERS)[number];

export const ISSUED_INVOICE_SEF_FILTER_LABELS: Record<IssuedInvoiceSefFilter, string> = {
  ALL: 'Sve',
  SENT: 'Na SEF-u',
  NOT_SENT: 'Nije na SEF-u',
};

/** Latest attempts that never reached SEF: the invoice is not there. */
export const ISSUED_INVOICE_NOT_ON_SEF_STATUSES: readonly SefInvoiceStatus[] = [
  'PENDING',
  'FAILED',
];

/** Where an invoice stands with the customer's money. UNINVOICED marks a trip with no invoice yet. */
export const ISSUED_INVOICE_STATUSES = [
  'UNINVOICED',
  'UNPAID',
  'PARTIAL',
  'OVERDUE',
  'PAID',
  'VOIDED',
] as const;

export type IssuedInvoiceStatus = (typeof ISSUED_INVOICE_STATUSES)[number];

export const ISSUED_INVOICE_STATUS_LABELS: Record<IssuedInvoiceStatus, string> = {
  UNINVOICED: 'Nije fakturisano',
  UNPAID: 'Čeka uplatu',
  PARTIAL: 'Delimično plaćeno',
  OVERDUE: 'Kasni',
  PAID: 'Plaćeno',
  VOIDED: 'Poništena',
};

/** Latest SEF statuses that need the office: the invoice did not get through or SEF flagged it. */
export const ISSUED_INVOICE_SEF_ATTENTION_STATUSES: readonly SefInvoiceStatus[] = [
  'FAILED',
  'MISTAKE',
  'UNKNOWN',
];

export type IssuedInvoiceKind = 'TRIP_INVOICE' | 'TRIP_SERIES_INVOICE' | 'UNINVOICED_TRIP';

/** One row of "Izdate": a trip invoice, a monthly series invoice, or a trip still to invoice. */
export interface IssuedInvoiceDto {
  /** Stable row key: the kind and the trip or invoice group id. */
  key: string;
  kind: IssuedInvoiceKind;
  /** The trip to open; the first day of a series invoice. */
  tripId: string;
  /** Invoice number (the trips' RN broj); null before it is assigned. */
  number: string | null;
  issuedAt: string | null;
  /** Supply date of the service, or the departure day when the invoice has none. */
  serviceDate: string;
  dueDate: string | null;
  customer: string;
  /** Invoice description, or the route. */
  description: string;
  tripCount: number;
  currency: Currency;
  /** Gross amount in dinars. */
  totalAmount: number;
  /** Gross amount in the invoice currency when it is not RSD. */
  currencyTotalAmount: number | null;
  paidAmount: number;
  remainingAmount: number;
  status: IssuedInvoiceStatus;
  /** Latest attempt on SEF, or null when the invoice was never sent. */
  sef: { id: string; status: SefInvoiceStatus; lastError: string | null } | null;
}

export interface IssuedInvoiceSummaryDto {
  unpaidCount: number;
  unpaidAmount: number;
  overdueCount: number;
  overdueAmount: number;
  sefAttentionCount: number;
  uninvoicedCount: number;
}

export interface IssuedInvoiceListDto {
  invoices: IssuedInvoiceDto[];
  pagination: PaginationMeta;
  summary: IssuedInvoiceSummaryDto;
}
