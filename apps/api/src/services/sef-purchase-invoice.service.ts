import {
  SEF_PURCHASE_INVOICE_STATUS_LABELS,
  SEF_PURCHASE_INVOICE_STATUSES,
  type CompanyExpenseDto,
  type SefPurchaseInvoiceAnswerRequest,
  type SefPurchaseInvoiceDto,
  type SefPurchaseInvoiceExpenseDraftDto,
  type SefPurchaseInvoiceExpenseRequest,
  type SefPurchaseInvoiceListQuery,
  type SefPurchaseInvoiceStatus,
} from '@rental-admin/shared';

import { prisma } from '../config/prisma';
import { badRequest, conflict, notFound, sefError } from '../utils/app-error';
import { logger } from '../utils/logger';
import {
  parseSefPurchaseDocument,
  UBL_COMMERCIAL_INVOICE,
  type SefPurchaseDocument,
} from '../utils/sef-purchase-xml';
import { recordAuditEvent } from './audit.service';
import { createCompanyExpense } from './company-expense.service';
import {
  answerPurchaseInvoice,
  getPurchaseInvoice,
  getPurchaseInvoiceXml,
  listPurchaseInvoices,
  SefApiError,
  type SefPurchaseInvoiceOverview,
} from './sef-client';
import { loadSefCredentials } from './sef.service';
import {
  createSupplier,
  findSupplierByBankAccount,
  findSupplierIdByName,
  rememberSupplierBankAccount,
} from './supplier.service';

/**
 * Incoming (purchase) invoices the firm receives on SEF. They are read from SEF each time, not
 * copied: the app only remembers which expense an invoice became, so it is never booked twice.
 */

const toSefFailure = (error: unknown): never => {
  if (error instanceof SefApiError) {
    logger.warn('SEF purchase invoice request failed', {
      status: error.status,
      code: error.errorCode,
    });
    throw sefError(error.message);
  }

  throw error;
};

/** SEF's PurchaseInvoiceStatus ("ReNotified", "Seen"…) as our enum. */
export const toSefPurchaseInvoiceStatus = (value: string | null): SefPurchaseInvoiceStatus => {
  const normalized = (value ?? '').replace(/[^a-z]/gi, '').toUpperCase();

  return (SEF_PURCHASE_INVOICE_STATUSES as readonly string[]).includes(normalized)
    ? (normalized as SefPurchaseInvoiceStatus)
    : 'UNKNOWN';
};

/** SEF's filter value for one of our statuses: "ReNotified", "Seen"… */
const STATUS_FILTER_VALUES: Partial<Record<SefPurchaseInvoiceStatus, string>> = {
  NEW: 'New',
  SEEN: 'Seen',
  RENOTIFIED: 'ReNotified',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  STORNO: 'Storno',
};

const CLOSED_STATUSES: readonly SefPurchaseInvoiceStatus[] = [
  'REJECTED',
  'CANCELLED',
  'STORNO',
  'DELETED',
];

/**
 * Why an invoice cannot become an expense in one click. Credit notes, prepayments and foreign
 * currency need the office's judgement, and expenses are positive dinar amounts.
 */
export const expenseBlockedReason = (invoice: {
  documentType: string;
  status: SefPurchaseInvoiceStatus;
  currency: string;
  grossAmount: number;
}): string | null => {
  if (CLOSED_STATUSES.includes(invoice.status)) {
    return `Račun je ${SEF_PURCHASE_INVOICE_STATUS_LABELS[invoice.status].toLowerCase()} i ne ide u troškove.`;
  }

  if (invoice.documentType !== 'Invoice') {
    return 'Knjižna odobrenja, zaduženja i avansne račune unesite u troškove ručno.';
  }

  if (invoice.currency !== 'RSD') {
    return 'Račun nije u dinarima. Unesite ga u troškove ručno.';
  }

  if (invoice.grossAmount <= 0) {
    return 'Iznos računa nije veći od nule. Unesite ga u troškove ručno.';
  }

  return null;
};

const toDto = (
  invoice: SefPurchaseInvoiceOverview,
  expenseId: string | null,
): SefPurchaseInvoiceDto => {
  const status = toSefPurchaseInvoiceStatus(invoice.status);

  return {
    id: invoice.invoiceId,
    documentNumber: invoice.documentNumber,
    documentType: invoice.documentType,
    status,
    supplierName: invoice.supplierName,
    supplierTaxId: invoice.supplierTaxId,
    supplierRegistrationNumber: invoice.supplierRegistrationNumber,
    netAmount: invoice.netAmount,
    vatAmount: invoice.vatAmount,
    grossAmount: invoice.grossAmount,
    currency: invoice.currency,
    deliveryDate: invoice.deliveryDate?.slice(0, 10) ?? null,
    dueDate: invoice.dueDate?.slice(0, 10) ?? null,
    sentAt: invoice.sentAt,
    expenseId,
    expenseBlockedReason: expenseId ? null : expenseBlockedReason({ ...invoice, status }),
  };
};

export const listSefPurchaseInvoices = async (
  query: SefPurchaseInvoiceListQuery,
): Promise<SefPurchaseInvoiceDto[]> => {
  const connection = await loadSefCredentials();
  const invoices = await listPurchaseInvoices(connection, {
    from: query.from,
    to: query.to,
    status: query.status ? (STATUS_FILTER_VALUES[query.status] ?? null) : null,
  }).catch(toSefFailure);

  const expenses = invoices.length
    ? await prisma.companyExpense.findMany({
        where: { sefPurchaseInvoiceId: { in: invoices.map((invoice) => invoice.invoiceId) } },
        select: { id: true, sefPurchaseInvoiceId: true },
      })
    : [];
  const expenseByInvoice = new Map(
    expenses.map((expense) => [expense.sefPurchaseInvoiceId, expense.id]),
  );

  return invoices
    .map((invoice) => toDto(invoice, expenseByInvoice.get(invoice.invoiceId) ?? null))
    .sort((a, b) => (b.sentAt ?? '').localeCompare(a.sentAt ?? ''));
};

const loadDocument = async (invoiceId: string): Promise<SefPurchaseDocument> => {
  const connection = await loadSefCredentials();
  const xml = await getPurchaseInvoiceXml(connection, invoiceId).catch(toSefFailure);
  const document = parseSefPurchaseDocument(xml);

  if (!document) {
    logger.warn('SEF purchase invoice XML not readable', { invoiceId, length: xml.length });
    throw sefError('SEF je vratio račun koji ne može da se pročita.');
  }

  return document;
};

/** The PDF SEF made of the invoice, taken from its envelope. */
export const getSefPurchaseInvoicePdf = async (
  invoiceId: string,
): Promise<{ fileName: string; content: Buffer }> => {
  const document = await loadDocument(invoiceId);

  if (!document.pdfBase64) {
    throw notFound('SEF nije poslao PDF ovog računa.');
  }

  const safeNumber = document.documentNumber.replace(/[^\w.-]+/g, '_') || invoiceId;

  return {
    fileName: `SEF-${safeNumber}.pdf`,
    content: Buffer.from(document.pdfBase64, 'base64'),
  };
};

export const answerSefPurchaseInvoice = async (
  invoiceId: string,
  answer: SefPurchaseInvoiceAnswerRequest,
): Promise<{ status: SefPurchaseInvoiceStatus }> => {
  const connection = await loadSefCredentials();
  const state = await answerPurchaseInvoice(connection, {
    invoiceId,
    accepted: answer.accepted,
    comment: answer.comment,
  }).catch(toSefFailure);
  const status = state.status
    ? toSefPurchaseInvoiceStatus(state.status)
    : answer.accepted
      ? 'APPROVED'
      : 'REJECTED';

  // An expense already booked from this invoice follows its new status (a rejection flags it).
  await prisma.companyExpense.updateMany({
    where: { sefPurchaseInvoiceId: invoiceId },
    data: { sefPurchaseStatus: status, sefStatusCheckedAt: new Date() },
  });

  logger.info('SEF purchase invoice answered', { invoiceId, accepted: answer.accepted, status });
  await recordAuditEvent({
    action: answer.accepted ? 'SEF_PURCHASE_INVOICE_ACCEPTED' : 'SEF_PURCHASE_INVOICE_REJECTED',
    entityType: 'SefPurchaseInvoice',
    entityId: invoiceId,
    metadata: { environment: connection.environment, comment: answer.comment },
  });

  return { status };
};

/** Booked invoices asked about per firm and pass, least recently checked first. */
const BOOKED_REFRESH_LIMIT = 30;

/**
 * Background sync for incoming invoices already booked as expenses: a supplier can cancel or
 * storno one on SEF afterwards. Its live status is kept on the expense so the office sees it;
 * the expense itself is never changed or deleted here. Closed invoices are not asked again, and
 * one invoice failing to answer (e.g. booked on the other SEF environment) does not stop the rest.
 */
export const refreshBookedSefPurchaseInvoices = async (): Promise<{
  checked: number;
  changed: number;
}> => {
  const expenses = await prisma.companyExpense.findMany({
    where: {
      sefPurchaseInvoiceId: { not: null },
      OR: [{ sefPurchaseStatus: null }, { sefPurchaseStatus: { notIn: [...CLOSED_STATUSES] } }],
    },
    select: { id: true, sefPurchaseInvoiceId: true, sefPurchaseStatus: true },
    orderBy: { sefStatusCheckedAt: { sort: 'asc', nulls: 'first' } },
    take: BOOKED_REFRESH_LIMIT,
  });
  if (expenses.length === 0) return { checked: 0, changed: 0 };

  const connection = await loadSefCredentials();
  let checked = 0;
  let changed = 0;

  for (const expense of expenses) {
    if (!expense.sefPurchaseInvoiceId) continue;
    let status: SefPurchaseInvoiceStatus | null = null;
    try {
      status = toSefPurchaseInvoiceStatus(
        (await getPurchaseInvoice(connection, expense.sefPurchaseInvoiceId)).status,
      );
    } catch (error) {
      logger.warn('SEF purchase invoice status check failed', {
        expenseId: expense.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }

    const known = status !== null && status !== 'UNKNOWN';
    await prisma.companyExpense.update({
      where: { id: expense.id },
      data: {
        sefStatusCheckedAt: new Date(),
        ...(known ? { sefPurchaseStatus: status } : {}),
      },
    });
    if (!known) continue;

    checked += 1;
    if (status !== expense.sefPurchaseStatus) {
      changed += 1;
      logger.info('Booked SEF purchase invoice changed status', {
        expenseId: expense.id,
        from: expense.sefPurchaseStatus,
        to: status,
      });
    }
  }

  return { checked, changed };
};

const SUPPLIER_NAME_MAX = 120;

interface SupplierContact {
  address: string | null;
  city: string | null;
  email: string | null;
}

/** Address, city and e-mail from the invoice, cut to what the supplier register holds. */
const supplierContact = (document: SefPurchaseDocument): SupplierContact => ({
  address: document.supplier.street?.slice(0, 200) ?? null,
  city: document.supplier.city?.slice(0, 120) ?? null,
  email:
    document.supplier.email && document.supplier.email.length <= 160
      ? document.supplier.email
      : null,
});

/**
 * Fills the address, city and e-mail of a known supplier from the invoice, only where they are
 * still empty: what the office typed is never overwritten. A failure only loses the hint.
 */
const fillSupplierBlanks = async (supplierId: string, contact: SupplierContact): Promise<void> => {
  const current = await prisma.supplier.findUnique({
    where: { id: supplierId },
    select: { address: true, city: true, email: true },
  });

  if (!current) {
    return;
  }

  const data = {
    ...(!current.address && contact.address ? { address: contact.address } : {}),
    ...(!current.city && contact.city ? { city: contact.city } : {}),
    ...(!current.email && contact.email ? { email: contact.email } : {}),
  };

  if (Object.keys(data).length === 0) {
    return;
  }

  await prisma.supplier.update({ where: { id: supplierId }, data }).catch((error: unknown) => {
    logger.warn('Filling supplier details from SEF failed', {
      supplierId,
      error: error instanceof Error ? error.message : String(error),
    });
  });
};

/**
 * The supplier the expense goes to: matched by PIB, then by the account the invoice is paid to,
 * then by name; null means a new one.
 */
const findSupplier = async (
  document: SefPurchaseDocument,
): Promise<{ id: string; name: string } | null> => {
  if (document.supplier.taxId) {
    const byTaxId = await prisma.supplier.findFirst({
      where: { pib: document.supplier.taxId },
      select: { id: true, name: true },
    });

    if (byTaxId) {
      return byTaxId;
    }
  }

  const byAccount = await findSupplierByBankAccount(document.supplier.bankAccount);

  if (byAccount) {
    return byAccount;
  }

  const id = await findSupplierIdByName(document.supplier.name);
  const byName = id
    ? await prisma.supplier.findUnique({ where: { id }, select: { id: true, name: true } })
    : null;

  return byName;
};

const describe = (document: SefPurchaseDocument): string => {
  const items = document.itemNames.join(', ');
  const text = items || document.note || `Račun ${document.documentNumber}`;

  return text.length > 500 ? `${text.slice(0, 497)}…` : text;
};

const assertBookable = (document: SefPurchaseDocument, status: SefPurchaseInvoiceStatus): void => {
  const reason = expenseBlockedReason({
    documentType:
      !document.isCreditNote && document.typeCode === UBL_COMMERCIAL_INVOICE ? 'Invoice' : 'Other',
    status,
    currency: document.currency,
    grossAmount: document.grossAmount,
  });

  if (reason) {
    throw badRequest(reason);
  }

  if (!document.issueDate) {
    throw badRequest('Na računu nema datuma izdavanja. Unesite ga u troškove ručno.');
  }
};

/**
 * The invoice's document, refused when it cannot become an expense. Its status is read live from
 * SEF: a rejected, cancelled or stornoed invoice is never booked, whatever the screen showed.
 */
const loadBookableDocument = async (
  invoiceId: string,
): Promise<{ document: SefPurchaseDocument; status: SefPurchaseInvoiceStatus }> => {
  const connection = await loadSefCredentials();
  const [document, state] = await Promise.all([
    loadDocument(invoiceId),
    getPurchaseInvoice(connection, invoiceId).catch(toSefFailure),
  ]);
  const status = toSefPurchaseInvoiceStatus(state.status);

  assertBookable(document, status);

  return { document, status };
};

const assertNotBooked = async (invoiceId: string): Promise<void> => {
  const existing = await prisma.companyExpense.findFirst({
    where: { sefPurchaseInvoiceId: invoiceId },
    select: { id: true },
  });

  if (existing) {
    throw conflict('Ovaj račun je već prebačen u troškove.');
  }
};

/** What "Prebaci u troškove" would save, so the office sees it before confirming. */
export const getSefPurchaseInvoiceExpenseDraft = async (
  invoiceId: string,
): Promise<SefPurchaseInvoiceExpenseDraftDto> => {
  await assertNotBooked(invoiceId);
  const { document } = await loadBookableDocument(invoiceId);
  const supplier = await findSupplier(document);
  const issuedAt = document.issueDate ?? '';
  const accountOwner = await findSupplierByBankAccount(document.supplier.bankAccount);

  return {
    invoiceId,
    invoiceNumber: document.documentNumber,
    supplierName: supplier?.name ?? document.supplier.name.slice(0, SUPPLIER_NAME_MAX),
    supplierExists: supplier !== null,
    supplierBankAccount: document.supplier.bankAccount,
    supplierBankAccountKnown: accountOwner !== null,
    issuedAt,
    supplyDate: document.supplyDate ?? issuedAt,
    description: describe(document),
    netAmount: document.netAmount,
    vatAmount: document.vatAmount,
    grossAmount: document.grossAmount,
  };
};

const isUniqueConstraint = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  (error as { code: unknown }).code === 'P2002';

/**
 * Books the invoice as an expense with SEF's own number, dates and amounts. A supplier not yet in
 * the register is added with its PIB and matični broj.
 */
export const createExpenseFromSefPurchaseInvoice = async (
  invoiceId: string,
  input: SefPurchaseInvoiceExpenseRequest,
): Promise<CompanyExpenseDto> => {
  await assertNotBooked(invoiceId);
  const { document, status } = await loadBookableDocument(invoiceId);
  const issuedAt = document.issueDate ?? '';

  const contact = supplierContact(document);
  let supplier = await findSupplier(document);

  if (!supplier) {
    const created = await createSupplier({
      name: document.supplier.name.slice(0, SUPPLIER_NAME_MAX),
      email: contact.email,
      phone: null,
      pib:
        document.supplier.taxId && /^\d{9}$/.test(document.supplier.taxId)
          ? document.supplier.taxId
          : null,
      registrationNumber:
        document.supplier.registrationNumber && /^\d{8}$/.test(document.supplier.registrationNumber)
          ? document.supplier.registrationNumber
          : null,
      address: contact.address,
      city: contact.city,
      contactPerson: null,
      note: 'Dodat iz ulaznog računa sa SEF-a.',
      bankAccounts: [],
    });
    supplier = { id: created.id, name: created.name };
  } else {
    await fillSupplierBlanks(supplier.id, contact);
  }

  // The account SEF says to pay to goes on the supplier, unless some supplier already has it.
  if (
    document.supplier.bankAccount &&
    !(await findSupplierByBankAccount(document.supplier.bankAccount))
  ) {
    await rememberSupplierBankAccount(supplier.id, document.supplier.bankAccount);
  }

  try {
    const expense = await createCompanyExpense(
      {
        issuedAt,
        supplyDate: document.supplyDate ?? issuedAt,
        invoiceNumber: document.documentNumber.slice(0, 80) || null,
        dueDate: /^\d{4}-\d{2}-\d{2}/.test(document.dueDate ?? '')
          ? (document.dueDate ?? '').slice(0, 10)
          : null,
        supplier: supplier.name,
        description: input.description,
        amountWithoutVat: document.netAmount,
        vatAmount: document.vatAmount,
        amountWithVat: document.grossAmount,
        paymentMethod: input.paymentMethod,
        scope: input.scope,
        vehicleId: input.vehicleId,
        odometerKm: input.odometerKm,
      },
      {
        sefPurchaseInvoiceId: invoiceId,
        sefPurchaseStatus: status,
        allVehicles: input.allVehicles,
      },
    );

    logger.info('Expense created from SEF purchase invoice', {
      invoiceId,
      expenseId: expense.id,
    });

    return expense;
  } catch (error) {
    if (isUniqueConstraint(error)) {
      throw conflict('Ovaj račun je već prebačen u troškove.');
    }

    throw error;
  }
};
