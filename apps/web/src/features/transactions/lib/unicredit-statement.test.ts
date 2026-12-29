import { describe, expect, it } from 'vitest';

import {
  StatementFileError,
  unicreditStatementToXml,
  type PdfTextItem,
} from './unicredit-statement';

const at = (y: number, ...cells: Array<[number, string]>): PdfTextItem[] =>
  cells.map(([x, text]) => ({ x, y, text }));

/** The layout of a real statement, with made-up parties: two equal fees, a customer, a transfer. */
const statement = ({ closing = '101.350,00', count = '0003' } = {}): PdfTextItem[] => [
  ...at(75.9, [239, 'STANJE I PROMENE SREDSTAVA NA DAN 05.03.2026 Godine']),
  ...at(99.9, [443, 'IBAN RS35170000000000123456'], [629, 'Z.R. 170-1234-56']),
  ...at(
    147.9,
    [41, '1.000,00'],
    [173, '-31.298,00'],
    [299, '131.648,00'],
    [413, closing],
    [533, count],
    [587, '000001'],
  ),
  ...at(231.9, [671, '(odobrenja)']),
  ...at(243.9, [23, '000001'], [65, '401 Odrzavanje'], [137, 'racuna'], [171, '300126']),
  ...at(243.9, [233, '05.03.2026'], [347, '-649,00'], [743, '20260305999556']),
  ...at(279.9, [23, '000002'], [65, '401 Odrzavanje'], [137, 'racuna'], [171, '270226']),
  ...at(279.9, [233, '05.03.2026'], [347, '-649,00'], [743, '20260305999556']),
  // Listed before the first line of its row, as some of the bank's files do.
  ...at(327.9, [65, 'ULICA'], [233, '05.03.2026'], [641, '26-RN002000043'], [747, '00649181132']),
  ...at(315.9, [23, '000003'], [65, 'KUPAC & SIN'], [156, 'DOO'], [233, 'RTG']),
  ...at(315.9, [412, '131.648,00'], [467, '221'], [497, 'Prevoz'], [641, '99-777']),
  ...at(339.9, [65, 'NIS'], [127, '265-4020310000244-43']),
  ...at(351.9, [23, '000004'], [65, 'Nasa Firma DOO, Ulica 1,'], [233, 'MOB']),
  ...at(351.9, [330, '-30.000,00'], [467, '290'], [497, 'Prenos na drugi racun']),
  ...at(363.9, [233, '05.03.2026'], [747, '00639207806']),
  ...at(375.9, [65, '160-6000001234567-87']),
  ...at(387.9, [32, 'Ukupno'], [66, 'na'], [80, 'racunu'], [114, '1234']),
  ...at(
    531.9,
    [23, 'Izvod'],
    [52, 'broj'],
    [76, '002'],
    [138, 'za'],
    [152, 'racun'],
    [181, '1234'],
  ),
  ...at(531.9, [330, 'UniCredit'], [378, 'Bank']),
];

const values = (xml: string, name: string): string[] =>
  [...xml.matchAll(new RegExp(`<${name}>(.*?)</${name}>`, 'g'))].map((match) => match[1] ?? '');

describe('unicreditStatementToXml', () => {
  it('reads the account, number and every row of a statement', () => {
    const xml = unicreditStatementToXml([statement()]);

    expect(values(xml, 'acctid')).toEqual([
      '170-1234-56',
      '265-4020310000244-43',
      '160-6000001234567-87',
    ]);
    expect(values(xml, 'stmtnumber')).toEqual(['2']);
    expect(values(xml, 'benefit')).toEqual(['debit', 'debit', 'credit', 'debit']);
    expect(values(xml, 'trnamt')).toEqual(['649.00', '649.00', '131648.00', '30000.00']);
    expect(values(xml, 'dtposted')).toEqual(Array(4).fill('2026-03-05'));
    expect(values(xml, 'name')).toEqual([
      'UniCredit Bank Srbija a.d.',
      'UniCredit Bank Srbija a.d.',
      'KUPAC &amp; SIN DOO',
      'Nasa Firma DOO',
    ]);
    expect(values(xml, 'purpose')[0]).toBe('401 Odrzavanje racuna 300126');
  });

  it("takes the invoice's reference, not the payer's own", () => {
    expect(values(unicreditStatementToXml([statement()]), 'payeerefnumber')).toEqual([
      '26-RN002000043',
    ]);
  });

  it('gives two equal fees of one day different references', () => {
    expect(new Set(values(unicreditStatementToXml([statement()]), 'fitid')).size).toBe(4);
  });

  it('refuses a statement whose rows do not match the printed balance or count', () => {
    expect(() => unicreditStatementToXml([statement({ closing: '101.350,01' })])).toThrow(
      /zbir stavki/,
    );
    expect(() => unicreditStatementToXml([statement({ count: '0004' })])).toThrow(/4 od 5 stavki/);
  });

  it('refuses another PDF, such as an invoice for bank fees', () => {
    expect(() =>
      unicreditStatementToXml([at(10, [10, 'UniCredit Bank Srbija A.D. Broj fakture'])]),
    ).toThrow(StatementFileError);
  });
});
