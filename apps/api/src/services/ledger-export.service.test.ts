import type { PartnerLedgerDto, SupplierLedgerDto } from '@rental-admin/shared';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./partner.service', () => ({ getPartnerLedger: vi.fn() }));
vi.mock('./supplier.service', () => ({ getSupplierLedger: vi.fn() }));
vi.mock('./company-profile.service', () => ({ getCompanyDisplayName: vi.fn() }));

import { buildPartnerLedgerDocument, buildSupplierLedgerDocument } from './ledger-export.service';

const summary = { openingBalance: 100, periodDebit: 1000, periodCredit: 600, endingBalance: 500 };

const partnerLedger = {
  partner: { type: 'COMPANY', companyName: 'Bečejprevoz DOO Đurđevo', pib: '100434219' },
  from: '2026-01-01',
  to: '2026-12-31',
  summary: {
    ...summary,
    openingDebit: 100,
    openingCredit: 0,
    endingDebit: 1100,
    endingCredit: 600,
  },
  entries: [
    {
      id: 'invoice:1',
      type: 'INVOICE',
      postedAt: '2026-03-15',
      documentType: 'Faktura',
      documentNumber: '68-2026',
      externalDocumentNumber: null,
      description: 'DATUM: 12-15.03.2026.\nRELACIJA: NOVI SAD - ELK',
      dueDate: '2026-03-31',
      remainingAmount: 1000,
      daysOverdue: 261,
      debit: 1000,
      credit: 0,
      balance: 1100,
      sourceType: 'TRIP_INVOICE',
      sourceId: '1',
    },
    {
      id: 'payment:2',
      type: 'PAYMENT',
      postedAt: '2026-03-20',
      documentType: 'Izvod',
      documentNumber: '49',
      externalDocumentNumber: null,
      description: 'Uplata',
      dueDate: null,
      remainingAmount: null,
      daysOverdue: null,
      debit: 0,
      credit: 600,
      balance: 500,
      sourceType: 'FINANCE_TRANSACTION',
      sourceId: '2',
    },
  ],
} as unknown as PartnerLedgerDto;

describe('buildPartnerLedgerDocument', () => {
  const document = buildPartnerLedgerDocument(partnerLedger, 'Rental Travel DOO', '2026-12-17');
  const [saldo, movements] = document.tables;

  it('names the file and the title after the customer', () => {
    expect(document.fileStem).toBe('kartica-kupca-becejprevoz-doo-djurdjevo-2026-12-17');
    expect(document.title).toBe('Kartica kupca: Bečejprevoz DOO Đurđevo');
    expect(document.headerLines).toEqual([
      'PIB: 100434219',
      'Period: 01.01.2026. – 31.12.2026.',
      'Izvezeno: 17.12.2026.',
    ]);
  });

  it('carries the balance and every document, one line each, with amounts as numbers', () => {
    expect(saldo?.rows).toEqual([[100, 1000, 600, 500]]);
    expect(movements?.rows).toEqual([
      [
        '15.03.2026.',
        'Faktura',
        '68-2026',
        'DATUM: 12-15.03.2026. RELACIJA: NOVI SAD - ELK',
        '31.03.2026. · 261 d.',
        1000,
        1000,
        null,
        1100,
      ],
      ['20.03.2026.', 'Uplata', '49', 'Uplata', '', null, null, 600, 500],
    ]);
    expect(movements?.numericColumns).toEqual([5, 6, 7, 8]);
    expect(movements?.columnShares?.reduce((sum, share) => sum + share, 0)).toBeCloseTo(1);
  });

  it('says the period runs up to today when no end date is chosen', () => {
    const open = buildPartnerLedgerDocument(
      { ...partnerLedger, from: null, to: null },
      'Rental Travel DOO',
      '2026-12-17',
    );

    expect(open.headerLines).toContain('Period: sve do 17.12.2026.');
  });
});

describe('buildSupplierLedgerDocument', () => {
  it('lists the supplier card with its own columns', () => {
    const ledger = {
      supplier: { name: 'Petrol Centar', pib: null },
      from: '2026-01-01',
      to: '2026-06-30',
      summary,
      entries: [
        {
          id: 'e1',
          type: 'COMPANY_EXPENSE',
          postedAt: '2026-06-11',
          documentNumber: 'SI26-32089',
          description: 'Ulje',
          debit: 292182,
          credit: 0,
          balance: 292182,
          sourceId: 'e1',
        },
      ],
    } as unknown as SupplierLedgerDto;

    const document = buildSupplierLedgerDocument(ledger, 'Rental Travel DOO', '2026-12-17');
    const movements = document.tables[1];

    expect(document.title).toBe('Kartica dobavljača: Petrol Centar');
    expect(document.headerLines?.[0]).toBe('Period: 01.01.2026. – 30.06.2026.');
    expect(movements?.headers).toHaveLength(7);
    expect(movements?.rows[0]?.slice(4)).toEqual([292182, null, 292182]);
    expect(movements?.columnShares?.reduce((sum, share) => sum + share, 0)).toBeCloseTo(1);
  });
});
