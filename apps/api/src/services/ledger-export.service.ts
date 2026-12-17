import {
  PARTNER_LEDGER_ENTRY_TYPE_LABELS,
  SUPPLIER_LEDGER_ENTRY_TYPE_LABELS,
  partnerDisplayName,
  type PartnerLedgerDto,
  type PartnerLedgerQuery,
  type SupplierLedgerDto,
  type SupplierLedgerQuery,
} from '@rental-admin/shared';

import { belgradeToday } from '../utils/receivables-aging';
import { getCompanyDisplayName } from './company-profile.service';
import type { FinanceExportDocument, FinanceExportTable } from './finance-export-document';
import { getPartnerLedger } from './partner.service';
import { buildFinanceReportPdf } from './pdf/finance-report-pdf';
import { formatSerbianDate } from './pdf/format';
import { getSupplierLedger } from './supplier.service';

export interface LedgerExportFile {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
}

/** Invoice descriptions are typed over several lines; a table cell holds one. */
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

const fileSlug = (name: string): string =>
  name
    .replace(/đ/g, 'dj')
    .replace(/Đ/g, 'Dj')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 60) || 'stranka';

const periodLine = (from: string | null, to: string | null, today: string): string => {
  if (from && to) return `Period: ${formatSerbianDate(from)} – ${formatSerbianDate(to)}`;
  if (from) return `Period: od ${formatSerbianDate(from)} do ${formatSerbianDate(today)}`;
  if (to) return `Period: sve do ${formatSerbianDate(to)}`;

  return `Period: sve do ${formatSerbianDate(today)}`;
};

const summaryTable = (summary: {
  openingBalance: number;
  periodDebit: number;
  periodCredit: number;
  endingBalance: number;
}): FinanceExportTable => ({
  title: 'Saldo',
  sheetName: 'Saldo',
  headers: ['Početni saldo', 'Duguje u periodu', 'Potražuje u periodu', 'Saldo na kraju'],
  rows: [
    [summary.openingBalance, summary.periodDebit, summary.periodCredit, summary.endingBalance],
  ],
  numericColumns: [0, 1, 2, 3],
});

const toPdf = async (document: FinanceExportDocument): Promise<LedgerExportFile> => ({
  buffer: await buildFinanceReportPdf(document),
  fileName: `${document.fileStem}.pdf`,
  mimeType: 'application/pdf',
});

const dueLabel = (entry: PartnerLedgerDto['entries'][number]): string => {
  if (!entry.dueDate) return '';
  const date = formatSerbianDate(entry.dueDate);

  return entry.daysOverdue ? `${date} · ${entry.daysOverdue} d.` : date;
};

export const buildPartnerLedgerDocument = (
  ledger: PartnerLedgerDto,
  company: string,
  today: string,
): FinanceExportDocument => {
  const name = partnerDisplayName(ledger.partner);
  const period = periodLine(ledger.from, ledger.to, today);

  return {
    fileStem: `kartica-kupca-${fileSlug(name)}-${today}`,
    title: `Kartica kupca: ${name}`,
    company,
    periodLabel: period,
    filterSummary: '',
    truncated: false,
    headerLines: [
      ...(ledger.partner.pib ? [`PIB: ${ledger.partner.pib}`] : []),
      period,
      `Izvezeno: ${formatSerbianDate(today)}`,
    ],
    tables: [
      summaryTable(ledger.summary),
      {
        title: 'Promet po dokumentima',
        sheetName: 'Promet',
        headers: [
          'Datum',
          'Vrsta',
          'Broj dokumenta',
          'Opis',
          'Dospeće · kasni',
          'Preostalo',
          'Duguje',
          'Potražuje',
          'Saldo',
        ],
        rows: ledger.entries.map((entry) => [
          formatSerbianDate(entry.postedAt),
          PARTNER_LEDGER_ENTRY_TYPE_LABELS[entry.type],
          entry.documentNumber ?? '',
          oneLine(entry.description),
          dueLabel(entry),
          entry.remainingAmount,
          entry.debit || null,
          entry.credit || null,
          entry.balance,
        ]),
        columnShares: [0.075, 0.075, 0.11, 0.26, 0.12, 0.09, 0.09, 0.09, 0.09],
        numericColumns: [5, 6, 7, 8],
      },
    ],
  };
};

export const buildSupplierLedgerDocument = (
  ledger: SupplierLedgerDto,
  company: string,
  today: string,
): FinanceExportDocument => {
  const name = ledger.supplier.name;
  const period = periodLine(ledger.from, ledger.to, today);

  return {
    fileStem: `kartica-dobavljaca-${fileSlug(name)}-${today}`,
    title: `Kartica dobavljača: ${name}`,
    company,
    periodLabel: period,
    filterSummary: '',
    truncated: false,
    headerLines: [
      ...(ledger.supplier.pib ? [`PIB: ${ledger.supplier.pib}`] : []),
      period,
      `Izvezeno: ${formatSerbianDate(today)}`,
    ],
    tables: [
      summaryTable(ledger.summary),
      {
        title: 'Promet po dokumentima',
        sheetName: 'Promet',
        headers: ['Datum', 'Vrsta', 'Broj dokumenta', 'Opis', 'Duguje', 'Potražuje', 'Saldo'],
        rows: ledger.entries.map((entry) => [
          formatSerbianDate(entry.postedAt),
          SUPPLIER_LEDGER_ENTRY_TYPE_LABELS[entry.type],
          entry.documentNumber ?? '',
          oneLine(entry.description),
          entry.debit || null,
          entry.credit || null,
          entry.balance,
        ]),
        columnShares: [0.08, 0.1, 0.13, 0.34, 0.11, 0.12, 0.12],
        numericColumns: [4, 5, 6],
      },
    ],
  };
};

export const exportPartnerLedger = async (
  id: string,
  range: PartnerLedgerQuery,
): Promise<LedgerExportFile> => {
  const ledger = await getPartnerLedger(id, range);

  return toPdf(buildPartnerLedgerDocument(ledger, await getCompanyDisplayName(), belgradeToday()));
};

export const exportSupplierLedger = async (
  id: string,
  range: SupplierLedgerQuery,
): Promise<LedgerExportFile> => {
  const ledger = await getSupplierLedger(id, range);

  return toPdf(buildSupplierLedgerDocument(ledger, await getCompanyDisplayName(), belgradeToday()));
};
