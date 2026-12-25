import type { SefEnvironment } from '@rental-admin/shared';

/**
 * Thin client for the SEF public API (Sistem e-faktura, Ministry of Finance). Paths, parameters
 * and payloads follow the OpenAPI spec the SEF host publishes at /swagger/public_v1/swagger.json
 * ("Public API V1", SEF 4.3.0). Every call is authenticated with the firm's own key in the
 * `ApiKey` header. Only the API talks to SEF; the key never reaches the browser or the logs.
 */
const SEF_BASE_URLS: Record<SefEnvironment, string> = {
  DEMO: 'https://demoefaktura.mfin.gov.rs',
  PRODUCTION: 'https://efaktura.mfin.gov.rs',
};

const REQUEST_TIMEOUT_MS = 30_000;
const PING_TIMEOUT_MS = 15_000;
const MAX_ERROR_LENGTH = 600;

export interface SefConnection {
  environment: SefEnvironment;
  apiKey: string;
}

export type SefPingResult =
  | { kind: 'ok' }
  | { kind: 'rejected'; status: number }
  | { kind: 'error'; status: number }
  | { kind: 'unreachable' };

/**
 * SEF answered with an error status (`status` set) or did not answer at all (`status` null —
 * timeout or network: SEF may or may not have processed the request).
 */
export class SefApiError extends Error {
  constructor(
    readonly status: number | null,
    message: string,
    /** SEF's own text, for the server log only. */
    readonly responseBody: string | null = null,
  ) {
    super(message);
    this.name = 'SefApiError';
  }

  /** SEF's `ErrorCode`, e.g. "CompanyWithVATRegistrationCodeIsBudgetUser". */
  get errorCode(): string | null {
    return extractSefErrorCode(this.responseBody ?? '');
  }
}

/** The `ErrorCode` of a SEF error body, when there is one. */
export const extractSefErrorCode = (body: string): string | null => {
  try {
    const parsed: unknown = JSON.parse(body);
    const code =
      parsed && typeof parsed === 'object'
        ? ((parsed as Record<string, unknown>).ErrorCode ??
          (parsed as Record<string, unknown>).errorCode)
        : null;

    return typeof code === 'string' && code.trim() ? code.trim() : null;
  } catch {
    return null;
  }
};

export const sefUrl = (environment: SefEnvironment, path: string): string =>
  `${SEF_BASE_URLS[environment]}/api/publicApi/${path}`;

/** SEF errors come as JSON (`Message`, `ErrorCode`, `FieldErrors`…) or plain text. */
export const extractSefErrorMessage = (body: string): string | null => {
  const trimmed = body.trim();

  if (!trimmed) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(trimmed);
    const parts: string[] = [];
    const visit = (value: unknown, key = ''): void => {
      if (typeof value === 'string' && value.trim()) {
        if (
          (/message|error|title|detail|description|reason/i.test(key) && !/code$/i.test(key)) ||
          key === ''
        ) {
          parts.push(value.trim());
        }
      } else if (Array.isArray(value)) {
        value.forEach((entry) => visit(entry, key));
      } else if (value && typeof value === 'object') {
        Object.entries(value).forEach(([childKey, entry]) => visit(entry, childKey));
      }
    };
    visit(parsed);
    const unique = [...new Set(parts)];

    return unique.length > 0 ? unique.join(' ').slice(0, MAX_ERROR_LENGTH) : null;
  } catch {
    return trimmed.startsWith('<') ? null : trimmed.slice(0, MAX_ERROR_LENGTH);
  }
};

/**
 * SEF error codes seen in practice, in words the office understands. Anything else keeps SEF's
 * own text after "SEF je odbio zahtev:".
 */
const SEF_ERROR_TEXT: Record<string, string> = {
  InvoiceForCancellationNotLongEnoughInSendingStatus:
    'SEF još isporučuje ovaj račun i dok traje slanje ne dozvoljava otkazivanje. Pokušajte ponovo za nekoliko minuta (osvežite status pre toga).',
  UBLCompanyWithVATRegistrationCodeIsBudgetUser:
    'Kupac je javna ustanova: račun mora imati njegov JBKJS. Upišite ga na partneru (Partneri → izmena → JBKJS).',
  UBLOrderNumberLotNumberOrContractNumberIsRequired:
    'Kupac je javna ustanova: upišite broj ugovora ili broj narudžbenice.',
  CompanyWithJBKJSNotFound:
    'SEF ne prepoznaje JBKJS kupca. Proverite JBKJS na partneru (Partneri → izmena → JBKJS).',
};

const statusMessage = (status: number, detail: string | null, code: string | null): string => {
  const known = code ? SEF_ERROR_TEXT[code] : undefined;

  if (known) {
    return known;
  }

  if (status === 401 || status === 403) {
    return 'SEF je odbio API ključ. Proverite ključ i okruženje u Podešavanja → SEF.';
  }

  if (status === 429) {
    return 'SEF trenutno prima previše zahteva. Pokušajte ponovo za minut.';
  }

  if (status >= 500) {
    return detail
      ? `SEF je vratio grešku: ${detail}`
      : `SEF je vratio grešku (${status}). Pokušajte ponovo kasnije.`;
  }

  return detail ? `SEF je odbio zahtev: ${detail}` : `SEF je odbio zahtev (${status}).`;
};

interface SefRequest {
  method: 'GET' | 'POST';
  path: string;
  query?: Record<string, string>;
  json?: unknown;
  xml?: string;
  /** Return the body as text (an XML document) instead of parsing JSON. */
  text?: boolean;
}

const sefRequest = async <T>(
  connection: SefConnection,
  request: SefRequest,
  fetchImpl: typeof fetch,
): Promise<T> => {
  const url = new URL(sefUrl(connection.environment, request.path));
  Object.entries(request.query ?? {}).forEach(([key, value]) => url.searchParams.set(key, value));

  const headers: Record<string, string> = {
    ApiKey: connection.apiKey,
    Accept: request.text ? '*/*' : 'application/json',
  };
  let body: string | undefined;

  if (request.xml !== undefined) {
    headers['Content-Type'] = 'application/xml';
    body = request.xml;
  } else if (request.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(request.json);
  }

  let response: Response;

  try {
    response = await fetchImpl(url, {
      method: request.method,
      headers,
      body,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new SefApiError(null, 'SEF nije odgovorio na vreme. Pokušajte ponovo.');
  }

  const text = await response.text().catch(() => '');

  if (!response.ok) {
    throw new SefApiError(
      response.status,
      statusMessage(response.status, extractSefErrorMessage(text), extractSefErrorCode(text)),
      text.slice(0, 4000),
    );
  }

  if (request.text) {
    return text as T;
  }

  if (!text.trim()) {
    return null as T;
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    throw new SefApiError(
      response.status,
      'SEF je vratio odgovor koji ne može da se pročita.',
      text,
    );
  }
};

/**
 * Calls a cheap authenticated endpoint (the unit-of-measure list) to see whether SEF accepts the
 * key. 401/403 means the key is wrong or belongs to the other environment.
 */
export const pingSef = async (
  environment: SefEnvironment,
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SefPingResult> => {
  try {
    const response = await fetchImpl(sefUrl(environment, 'get-unit-measures'), {
      method: 'GET',
      headers: { ApiKey: apiKey, Accept: 'application/json' },
      signal: AbortSignal.timeout(PING_TIMEOUT_MS),
    });

    if (response.ok) {
      return { kind: 'ok' };
    }

    if (response.status === 401 || response.status === 403) {
      return { kind: 'rejected', status: response.status };
    }

    return { kind: 'error', status: response.status };
  } catch {
    return { kind: 'unreachable' };
  }
};

/** SEF serializes ids as int64 numbers; we keep them as text. */
const idText = (value: unknown): string | null =>
  typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')
    ? String(value)
    : null;

/** Property by name in either casing: SEF answers in PascalCase, the spec says camelCase. */
const field = (record: unknown, name: string): unknown => {
  if (!record || typeof record !== 'object') {
    return undefined;
  }

  const entries = record as Record<string, unknown>;

  return entries[name] ?? entries[name.charAt(0).toUpperCase() + name.slice(1)];
};

export interface SefUploadResult {
  invoiceId: string | null;
  salesInvoiceId: string | null;
  purchaseInvoiceId: string | null;
}

/**
 * POST /api/publicApi/sales-invoice/ubl — imports and sends the invoice. `requestId` makes the
 * call idempotent: resending the same id never creates a second invoice.
 */
export const uploadSalesInvoiceUbl = async (
  connection: SefConnection,
  input: { xml: string; requestId: string; sendToCir: boolean },
  fetchImpl: typeof fetch = fetch,
): Promise<SefUploadResult> => {
  const result = await sefRequest<unknown>(
    connection,
    {
      method: 'POST',
      path: 'sales-invoice/ubl',
      // Invoices to public institutions are also registered in the central invoice register (CRF).
      query: { requestId: input.requestId, sendToCir: input.sendToCir ? 'Yes' : 'No' },
      xml: input.xml,
    },
    fetchImpl,
  );

  return {
    invoiceId: idText(field(result, 'invoiceId')),
    salesInvoiceId: idText(field(result, 'salesInvoiceId')),
    purchaseInvoiceId: idText(field(result, 'purchaseInvoiceId')),
  };
};

export interface SefSalesInvoiceState {
  /** SEF's SalesInvoiceStatus, e.g. "Sent", "Approved". */
  status: string | null;
  comment: string | null;
}

const toState = (result: unknown): SefSalesInvoiceState => {
  const status = field(result, 'status');
  const comment = field(result, 'comment') ?? field(result, 'cancelComment');

  return {
    status: typeof status === 'string' ? status : null,
    comment: typeof comment === 'string' && comment.trim() ? comment.trim() : null,
  };
};

/** GET /api/publicApi/sales-invoice?invoiceId= (the SalesInvoiceId). */
export const getSalesInvoice = async (
  connection: SefConnection,
  salesInvoiceId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SefSalesInvoiceState> =>
  toState(
    await sefRequest<unknown>(
      connection,
      { method: 'GET', path: 'sales-invoice', query: { invoiceId: salesInvoiceId } },
      fetchImpl,
    ),
  );

/**
 * GET /api/publicApi/sales-invoice/xml — SEF's envelope of a sent invoice: the UBL document plus
 * the PDF SEF made of it (base64). `invoiceId` is the SalesInvoiceId.
 */
export const getSalesInvoiceXml = async (
  connection: SefConnection,
  salesInvoiceId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> =>
  sefRequest<string>(
    connection,
    { method: 'GET', path: 'sales-invoice/xml', query: { invoiceId: salesInvoiceId }, text: true },
    fetchImpl,
  );

export interface SefSalesInvoiceChange {
  eventId: number;
  salesInvoiceId: string;
  status: string;
  comment: string | null;
  /** When SEF logged the change; null when it sent no readable date. */
  occurredAt: Date | null;
}

/**
 * POST /api/publicApi/sales-invoice/changes?date=YYYY-MM-DD: every status change of the firm's
 * outgoing invoices on that day, whoever made it (the buyer, SEF itself, or the SEF portal).
 */
export const listSalesInvoiceChanges = async (
  connection: SefConnection,
  date: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SefSalesInvoiceChange[]> => {
  const rows = await sefRequest<unknown>(
    connection,
    { method: 'POST', path: 'sales-invoice/changes', query: { date } },
    fetchImpl,
  );

  if (!Array.isArray(rows)) {
    return [];
  }

  return rows.flatMap((row: unknown): SefSalesInvoiceChange[] => {
    if (typeof row !== 'object' || row === null) {
      return [];
    }

    const record = row as Record<string, unknown>;
    const { EventId, SalesInvoiceId, NewInvoiceStatus, Comment, Date: logged } = record;
    const occurredAt = typeof logged === 'string' ? new Date(logged) : null;

    if (typeof SalesInvoiceId !== 'number' || typeof NewInvoiceStatus !== 'string') {
      return [];
    }

    return [
      {
        eventId: typeof EventId === 'number' ? EventId : 0,
        salesInvoiceId: String(SalesInvoiceId),
        status: NewInvoiceStatus,
        comment: typeof Comment === 'string' && Comment.trim() ? Comment.trim() : null,
        occurredAt: occurredAt && !Number.isNaN(occurredAt.getTime()) ? occurredAt : null,
      },
    ];
  });
};

/** GET /api/publicApi/purchase-invoice?invoiceId= — the incoming invoice's current status. */
export const getPurchaseInvoice = async (
  connection: SefConnection,
  invoiceId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SefSalesInvoiceState> =>
  toState(
    await sefRequest<unknown>(
      connection,
      { method: 'GET', path: 'purchase-invoice', query: { invoiceId } },
      fetchImpl,
    ),
  );

/** POST /api/publicApi/sales-invoice/cancel — CancelInvoiceMessageDto. */
export const cancelSalesInvoice = async (
  connection: SefConnection,
  input: { salesInvoiceId: string; comment: string },
  fetchImpl: typeof fetch = fetch,
): Promise<SefSalesInvoiceState> =>
  toState(
    await sefRequest<unknown>(
      connection,
      {
        method: 'POST',
        path: 'sales-invoice/cancel',
        json: { invoiceId: Number(input.salesInvoiceId), cancelComments: input.comment },
      },
      fetchImpl,
    ),
  );

/** POST /api/publicApi/sales-invoice/storno — StornoInvoiceMessageDto. */
export const stornoSalesInvoice = async (
  connection: SefConnection,
  input: { salesInvoiceId: string; stornoNumber: string; comment: string },
  fetchImpl: typeof fetch = fetch,
): Promise<SefSalesInvoiceState> =>
  toState(
    await sefRequest<unknown>(
      connection,
      {
        method: 'POST',
        path: 'sales-invoice/storno',
        json: {
          invoiceId: Number(input.salesInvoiceId),
          stornoNumber: input.stornoNumber,
          stornoComment: input.comment,
        },
      },
      fetchImpl,
    ),
  );

export type SefCompanyCheck = 'REGISTERED' | 'NOT_REGISTERED' | 'BUDGET_USER';

/**
 * POST /api/publicApi/Company/CheckIfCompanyRegisteredOnEfaktura — CompanyAccountIdentificationDto
 * in, `{ eFakturaRegisteredCompany }` out. Asked without a JBKJS about a public institution, SEF
 * answers 400 CompanyWithVATRegistrationCodeIsBudgetUser; with a JBKJS that is not the buyer's,
 * it answers "not registered".
 */
export const checkSefCompany = async (
  connection: SefConnection,
  input: { taxId: string; registrationNumber: string | null; jbkjs: string | null },
  fetchImpl: typeof fetch = fetch,
): Promise<SefCompanyCheck> => {
  let result: unknown;

  try {
    result = await sefRequest<unknown>(
      connection,
      {
        method: 'POST',
        path: 'Company/CheckIfCompanyRegisteredOnEfaktura',
        json: {
          vatNumber: input.taxId,
          ...(input.registrationNumber ? { registrationNumber: input.registrationNumber } : {}),
          ...(input.jbkjs ? { jbkjs: input.jbkjs } : {}),
        },
      },
      fetchImpl,
    );
  } catch (error) {
    if (
      error instanceof SefApiError &&
      error.errorCode === 'CompanyWithVATRegistrationCodeIsBudgetUser'
    ) {
      return 'BUDGET_USER';
    }

    throw error;
  }

  return field(result, 'eFakturaRegisteredCompany') === true ? 'REGISTERED' : 'NOT_REGISTERED';
};

export interface SefBudgetUser {
  jbkjs: string;
  taxId: string;
  registrationNumber: string;
  name: string;
}

const REGISTER_TIMEOUT_MS = 120_000;

/** One company of GET getAllCompanies (MiniCompanyDto), if it is a public institution. */
const toBudgetUser = (json: string): SefBudgetUser | null => {
  try {
    const record: unknown = JSON.parse(json);
    const jbkjs = field(record, 'bugetCompanyNumber');
    const taxId = field(record, 'vatRegistrationCode');

    if (typeof jbkjs !== 'string' || !jbkjs.trim() || typeof taxId !== 'string') {
      return null;
    }

    const registrationNumber = field(record, 'registrationCode');
    const name = field(record, 'name');

    return {
      jbkjs: jbkjs.trim(),
      taxId: taxId.trim(),
      registrationNumber: typeof registrationNumber === 'string' ? registrationNumber.trim() : '',
      name: typeof name === 'string' ? name.trim() : '',
    };
  } catch {
    return null;
  }
};

/**
 * GET /api/publicApi/getAllCompanies — every company on SEF (about 45 MB, 225,000 rows), of which
 * only public institutions (those with a JBKJS) are kept. Read as a stream, one flat JSON object
 * at a time, so the whole list is never held in memory.
 */
export const fetchSefBudgetUsers = async (
  connection: SefConnection,
  fetchImpl: typeof fetch = fetch,
): Promise<SefBudgetUser[]> => {
  let response: Response;

  try {
    response = await fetchImpl(sefUrl(connection.environment, 'getAllCompanies'), {
      method: 'GET',
      headers: { ApiKey: connection.apiKey, Accept: 'application/json' },
      signal: AbortSignal.timeout(REGISTER_TIMEOUT_MS),
    });
  } catch {
    throw new SefApiError(null, 'SEF nije odgovorio na vreme. Pokušajte ponovo.');
  }

  if (!response.ok || !response.body) {
    const text = await response.text().catch(() => '');
    throw new SefApiError(
      response.status,
      statusMessage(response.status, extractSefErrorMessage(text), extractSefErrorCode(text)),
      text.slice(0, 4000),
    );
  }

  const users: SefBudgetUser[] = [];
  const decoder = new TextDecoder();
  const reader = response.body.getReader();
  let buffer = '';

  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });

      // Each company is a flat object (no braces inside). Whatever follows the last closing
      // brace is the start of the next one and waits for the next chunk.
      const end = buffer.lastIndexOf('}');
      if (end !== -1) {
        for (const match of buffer.slice(0, end + 1).matchAll(/\{[^{}]*\}/g)) {
          if (/"bugetCompanyNumber"\s*:\s*"/i.test(match[0])) {
            const user = toBudgetUser(match[0]);
            if (user) {
              users.push(user);
            }
          }
        }
        buffer = buffer.slice(end + 1);
      }

      if (done) {
        break;
      }
    }
  } catch {
    throw new SefApiError(null, 'Spisak firmi sa SEF-a nije preuzet do kraja. Pokušajte ponovo.');
  }

  return users;
};

/** One row of GET purchase-invoice/overview (PurchaseInvoiceOverviewDto). */
export interface SefPurchaseInvoiceOverview {
  invoiceId: string;
  documentNumber: string;
  documentType: string;
  status: string;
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
}

const textOf = (record: unknown, name: string): string | null => {
  const value = field(record, name);

  return typeof value === 'string' && value.trim() ? value.trim() : null;
};

const numberOf = (record: unknown, name: string): number => {
  const value = field(record, name);

  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
};

/**
 * GET /api/publicApi/purchase-invoice/overview — incoming invoices sent in a period, with the
 * supplier and amounts, so the list needs one call instead of one per invoice.
 */
export const listPurchaseInvoices = async (
  connection: SefConnection,
  input: { from: string; to: string; status: string | null },
  fetchImpl: typeof fetch = fetch,
): Promise<SefPurchaseInvoiceOverview[]> => {
  const result = await sefRequest<unknown>(
    connection,
    {
      method: 'GET',
      path: 'purchase-invoice/overview',
      query: {
        dateFrom: `${input.from}T00:00:00`,
        dateTo: `${input.to}T23:59:59`,
        ...(input.status ? { status: input.status } : {}),
      },
    },
    fetchImpl,
  );

  return (Array.isArray(result) ? result : []).flatMap((row: unknown) => {
    const invoiceId = idText(field(row, 'invoiceId'));

    return invoiceId
      ? [
          {
            invoiceId,
            documentNumber: textOf(row, 'documentNumber') ?? '',
            documentType: textOf(row, 'documentType') ?? 'Unknown',
            status: textOf(row, 'status') ?? 'Unknown',
            supplierName: textOf(row, 'supplierName') ?? '',
            supplierTaxId: textOf(row, 'supplierVatRegistrationNumber'),
            supplierRegistrationNumber: textOf(row, 'supplierRegistrationNumber'),
            netAmount: numberOf(row, 'sumWithoutVat'),
            vatAmount: numberOf(row, 'vatAmount'),
            grossAmount: numberOf(row, 'amount'),
            currency: textOf(row, 'currency') ?? 'RSD',
            deliveryDate: textOf(row, 'deliveryDate'),
            dueDate: textOf(row, 'dueDate'),
            sentAt: textOf(row, 'sentDate'),
          },
        ]
      : [];
  });
};

/**
 * GET /api/publicApi/purchase-invoice/xml — SEF's envelope: the UBL invoice plus its PDF (base64).
 * Can be several hundred KB for an invoice with many lines.
 */
export const getPurchaseInvoiceXml = async (
  connection: SefConnection,
  invoiceId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> =>
  sefRequest<string>(
    connection,
    { method: 'GET', path: 'purchase-invoice/xml', query: { invoiceId }, text: true },
    fetchImpl,
  );

/** POST /api/publicApi/purchase-invoice/acceptRejectPurchaseInvoice — AcceptRejectPurchaseInvoice. */
export const answerPurchaseInvoice = async (
  connection: SefConnection,
  input: { invoiceId: string; accepted: boolean; comment: string | null },
  fetchImpl: typeof fetch = fetch,
): Promise<SefSalesInvoiceState> =>
  toState(
    await sefRequest<unknown>(
      connection,
      {
        method: 'POST',
        path: 'purchase-invoice/acceptRejectPurchaseInvoice',
        json: {
          invoiceId: Number(input.invoiceId),
          accepted: input.accepted,
          comment: input.comment,
        },
      },
      fetchImpl,
    ),
  );
