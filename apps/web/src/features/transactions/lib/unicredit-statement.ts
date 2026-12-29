/** One piece of text on a PDF page, in points from the top left corner of the upright page. */
export interface PdfTextItem {
  text: string;
  x: number;
  y: number;
}

/** A statement that cannot be read in full. The message is shown to the user. */
export class StatementFileError extends Error {}

interface StatementRow {
  number: string;
  payeeName: string | null;
  accountNumber: string | null;
  date: string;
  amountCents: number;
  purposeCode: string | null;
  purpose: string | null;
  reference: string | null;
  bankReference: string | null;
}

type Column = 'number' | 'party' | 'date' | 'amount' | 'code' | 'purpose' | 'reference' | 'claim';
type Line = Record<Column, string>;

/** Left edge of each column; the bank prints every statement on the same fixed grid. */
const COLUMNS: ReadonlyArray<[Column, number]> = [
  ['claim', 740],
  ['reference', 638],
  ['purpose', 494],
  ['code', 462],
  ['amount', 295],
  ['date', 230],
  ['party', 62],
  ['number', 0],
];

const BANK_NAME = 'UniCredit Bank Srbija a.d.';
const AMOUNT = String.raw`-?\d{1,3}(?:\.\d{3})*,\d{2}`;
const ACCOUNT = /\d{3}-\d{1,13}-\d{2}/;

const fail = (reason: string): never => {
  throw new StatementFileError(`UniCredit izvod nije pročitan: ${reason} Ništa nije uvezeno.`);
};

const toCents = (value: string): number =>
  Math.round(Number(value.replaceAll('.', '').replace(',', '.')) * 100);

const toIsoDate = (value: string): string => value.split('.').reverse().join('-');

const joinText = (parts: string[]): string | null =>
  parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim() || null;

/** Text on one baseline, left to right. Bold text is printed three times a fraction apart. */
const toLines = (items: PdfTextItem[]): PdfTextItem[][] => {
  const lines = new Map<number, PdfTextItem[]>();

  for (const item of items) {
    const key = [...lines.keys()].find((y) => Math.abs(y - item.y) < 3) ?? item.y;
    lines.set(key, [...(lines.get(key) ?? []), item]);
  }

  return [...lines.entries()]
    .sort(([left], [right]) => left - right)
    .map(([, line]) => line.sort((left, right) => left.x - right.x));
};

const toColumns = (items: PdfTextItem[]): Line => {
  const line: Line = {
    number: '',
    party: '',
    date: '',
    amount: '',
    code: '',
    purpose: '',
    reference: '',
    claim: '',
  };

  for (const item of items) {
    const column = COLUMNS.find(([, left]) => item.x >= left)?.[0] ?? 'number';
    line[column] = joinText([line[column], item.text]) ?? '';
  }

  return line;
};

const lineText = (line: PdfTextItem[]): string => joinText(line.map((item) => item.text)) ?? '';

/** The lines of every payment: from its six-digit number to the next one or to the totals. */
const collectRowLines = (pages: PdfTextItem[][][]): Line[][] => {
  const rows: Line[][] = [];

  for (const page of pages) {
    let inTable = false;

    for (const items of page) {
      const text = lineText(items);

      if (!inTable) {
        inTable = text === '(odobrenja)';
        continue;
      }
      if (/^(Ukupno na racunu|Izvod broj) /.test(text)) break;

      const line = toColumns(items);
      if (/^\d{6}$/.test(line.number)) rows.push([line]);
      else rows.at(-1)?.push(line);
    }
  }

  return rows;
};

const parseRow = (lines: Line[]): StatementRow => {
  const number = lines[0]?.number ?? '';
  const amount = lines[0]?.amount ?? '';
  const date = lines.map((line) => /\d{2}\.\d{2}\.\d{4}/.exec(line.date)?.[0]).find(Boolean);

  if (!new RegExp(`^${AMOUNT}$`).test(amount) || !date) {
    return fail(`stavka ${Number(number)} nema ispravan iznos ili datum.`);
  }

  const accountNumber = lines.map((line) => ACCOUNT.exec(line.party)?.[0]).find(Boolean) ?? null;
  const row = {
    number,
    accountNumber,
    date: toIsoDate(date),
    amountCents: toCents(amount),
    purposeCode: lines[0]?.code || null,
    bankReference: joinText(lines.slice(1).map((line) => line.claim)) ?? lines[0]?.claim ?? null,
  };

  // The bank's own fees name no other party: the text in that column says what they are for.
  if (!accountNumber) {
    return {
      ...row,
      payeeName: BANK_NAME,
      purpose: joinText(lines.flatMap((line) => [line.party, line.purpose])),
      reference: null,
    };
  }

  return {
    ...row,
    payeeName: lines[0]?.party.replace(/,.*$/, '').trim() || null,
    purpose: joinText(lines.map((line) => line.purpose)),
    // The first line is the payer's own reference; the one for the invoice is below it.
    reference: joinText(lines.slice(1).map((line) => line.reference)),
  };
};

const escapeXml = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const tag = (name: string, value: string | null): string =>
  value === null ? '' : `<${name}>${escapeXml(value)}</${name}>`;

/**
 * Reads a UniCredit PDF statement and returns it as the XML the statement import takes. Refuses
 * the file unless its rows add up to the totals, count and closing balance the bank printed.
 */
export const unicreditStatementToXml = (pageItems: PdfTextItem[][]): string => {
  const pages = pageItems.map((items) => toLines(items.filter((item) => item.text.trim())));
  const text = pages.flat().map(lineText).join('\n');

  if (!/UniCredit/i.test(text) || !text.includes('STANJE I PROMENE SREDSTAVA')) {
    throw new StatementFileError(
      'PDF nije UniCredit izvod. Od PDF fajlova podržani su samo izvodi UniCredit banke; za ostale banke izaberite XML.',
    );
  }

  const statementNumber = /^Izvod broj (\d+) za racun/m.exec(text)?.[1];
  const accountNumber = /Z\.R\. (\d{3}-\d{1,13}-\d{2})/.exec(text)?.[1];
  const statementDate = /NA DAN (\d{2}\.\d{2}\.\d{4})/.exec(text)?.[1];
  const totals = new RegExp(
    `^(${AMOUNT}) (${AMOUNT}) (${AMOUNT}) (${AMOUNT}) (\\d+) (\\d+)$`,
    'm',
  ).exec(text);

  if (!statementNumber || !accountNumber || !statementDate || !totals) {
    return fail('nije pronađen broj izvoda, račun, datum ili stanje.');
  }

  const [opening = 0, debit = 0, credit = 0, closing = 0] = totals.slice(1, 5).map(toCents);
  const expectedRows = Number(totals[5]) + Number(totals[6]);
  const rows = collectRowLines(pages).map(parseRow);
  const sum = (sign: 1 | -1): number =>
    rows
      .filter((row) => Math.sign(row.amountCents) === sign)
      .reduce((total, row) => total + row.amountCents, 0);

  if (rows.length !== expectedRows) {
    return fail(`pročitano je ${rows.length} od ${expectedRows} stavki.`);
  }
  if (sum(-1) !== debit || sum(1) !== credit || opening + debit + credit !== closing) {
    return fail('zbir stavki se ne slaže sa prometom i stanjem na izvodu.');
  }

  const statementId = `${statementDate.slice(-4)}-${statementNumber}`;
  const entries = rows.map((row) =>
    [
      '<stmttrn>',
      tag('benefit', row.amountCents > 0 ? 'credit' : 'debit'),
      tag('trnamt', (Math.abs(row.amountCents) / 100).toFixed(2)),
      tag('dtposted', row.date),
      // Two fees of one day share the bank's reference; the row number tells them apart.
      tag('fitid', ['UCB', statementId, row.number, row.bankReference].filter(Boolean).join('-')),
      `<payeeinfo>${tag('name', row.payeeName)}</payeeinfo>`,
      row.accountNumber
        ? `<payeeaccountinfo>${tag('acctid', row.accountNumber)}</payeeaccountinfo>`
        : '',
      tag('payeerefnumber', row.reference),
      tag('purposecode', row.purposeCode),
      tag('purpose', row.purpose),
      '</stmttrn>',
    ].join(''),
  );

  return [
    '<statement>',
    tag('curdef', 'RSD'),
    tag('acctid', accountNumber),
    tag('stmtnumber', String(Number(statementNumber))),
    ...entries,
    '</statement>',
  ].join('\n');
};
