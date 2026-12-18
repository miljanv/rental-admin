import { rgb, type PDFFont, type PDFPage } from 'pdf-lib';

import type { CompanyIdentity } from '../company-profile.service';
import { formatSerbianDate, formatSerbianMoney } from './format';
import { createPdf, toBuffer } from './overlay';

export interface VatDeductionNoticeBuyer {
  name: string;
  address: string;
  city: string;
  pib: string | null;
  registrationNumber: string | null;
}

export interface VatDeductionNoticePdfInput {
  supplier: CompanyIdentity;
  buyer: VatDeductionNoticeBuyer;
  /** SEF invoice number, e.g. `26-RN002000332`. */
  documentNumber: string;
  /** ISO dates. */
  documentDate: string;
  /** First and last day of the supply month: the VAT period the buyer reduces. */
  periodFrom: string;
  periodTo: string;
  vatAmount: number;
  /** Day the invoice was rejected or stornoed; the buyer writes the place. */
  certifiedOn: string;
}

const PAGE_W = 595.27;
const PAGE_H = 841.89;
const MARGIN = 56;
const BLACK = rgb(0, 0, 0);

const LAW =
  '(u skladu sa čl. 21., 31. i 44. Zakona o PDV - "Službeni glasnik RS, br. 84/2004, 86/2004, 61/2005, ' +
  '61/2007, 93/2012, 108/2013, 6/2014, 68/2014, 142/2014, 5/2015, 83/2015, 5/2016, 108/2016, 7/2017, ' +
  '113/2017, 13/2018, 30/2018, 4/2019, 72/2019, 8/2020, 153/2020 i 138/2022")';

const wrap = (text: string, font: PDFFont, size: number, maxWidth: number): string[] => {
  const lines: string[] = [];
  let current = '';

  for (const word of text.split(/\s+/u).filter(Boolean)) {
    const next = current ? `${current} ${word}` : word;

    if (font.widthOfTextAtSize(next, size) <= maxWidth || !current) {
      current = next;
    } else {
      lines.push(current);
      current = word;
    }
  }

  if (current) {
    lines.push(current);
  }

  return lines;
};

const drawCenteredIn = (
  page: PDFPage,
  text: string,
  font: PDFFont,
  size: number,
  left: number,
  width: number,
  y: number,
): void => {
  page.drawText(text, {
    x: left + (width - font.widthOfTextAtSize(text, size)) / 2,
    y,
    size,
    font,
    color: BLACK,
  });
};

/**
 * "Obaveštenje o umanjenju odbitka prethodnog PDV": sent to the buyer when the invoice was
 * rejected or stornoed. The buyer circles one statement, stamps, signs and sends it back; with it
 * the supplier may reduce its output VAT.
 */
export const buildVatDeductionNoticePdf = async (
  input: VatDeductionNoticePdfInput,
): Promise<Buffer> => {
  const { supplier, buyer } = input;
  const { pdf, fonts } = await createPdf();
  const page = pdf.addPage([PAGE_W, PAGE_H]);
  const contentWidth = PAGE_W - MARGIN * 2;
  const gap = 24;
  const boxWidth = (contentWidth - gap) / 2;
  const boxTop = PAGE_H - 92;
  const boxHeight = 70;

  const parties = [
    {
      label: 'DOBAVLJAČ:',
      left: MARGIN,
      title: supplier.legalName,
      lines: [
        `${supplier.postalCode} ${supplier.city}, ${supplier.streetAddress}`.trim(),
        `PIB: ${supplier.pib}`,
      ],
    },
    {
      label: 'KUPAC:',
      left: MARGIN + boxWidth + gap,
      title: buyer.name,
      lines: [
        buyer.address,
        `${buyer.city} Srbija`.trim(),
        [
          buyer.pib ? `PIB: ${buyer.pib}` : null,
          buyer.registrationNumber ? `MB: ${buyer.registrationNumber}` : null,
        ]
          .filter(Boolean)
          .join(' '),
      ].filter(Boolean),
    },
  ];

  for (const party of parties) {
    const labelSize = 9;
    page.drawText(party.label, {
      x: party.left + 10,
      y: boxTop + 6,
      size: labelSize,
      font: fonts.sans,
      color: BLACK,
    });
    page.drawLine({
      start: { x: party.left + 10, y: boxTop + 4 },
      end: {
        x: party.left + 10 + fonts.sans.widthOfTextAtSize(party.label, labelSize),
        y: boxTop + 4,
      },
      thickness: 0.6,
      color: BLACK,
    });
    page.drawRectangle({
      x: party.left,
      y: boxTop - boxHeight,
      width: boxWidth,
      height: boxHeight,
      borderColor: BLACK,
      borderWidth: 0.8,
    });

    let y = boxTop - 14;
    for (const line of wrap(party.title, fonts.sansBold, 9.5, boxWidth - 12).slice(0, 2)) {
      drawCenteredIn(page, line, fonts.sansBold, 9.5, party.left, boxWidth, y);
      y -= 12;
    }
    for (const line of party.lines) {
      drawCenteredIn(page, line, fonts.sans, 8.5, party.left, boxWidth, y);
      y -= 11;
    }
  }

  let y = boxTop - boxHeight - 44;
  const title = 'OBAVEŠTENJE O UMANJENJU ODBITKA PRETHODNOG PDV - zaokružiti:';
  const titleSize = 11;
  const titleWidth = fonts.sansBold.widthOfTextAtSize(title, titleSize);
  drawCenteredIn(page, title, fonts.sansBold, titleSize, MARGIN, contentWidth, y);
  page.drawLine({
    start: { x: MARGIN + (contentWidth - titleWidth) / 2, y: y - 2 },
    end: { x: MARGIN + (contentWidth + titleWidth) / 2, y: y - 2 },
    thickness: 0.8,
    color: BLACK,
  });
  y -= 12;

  for (const line of wrap(LAW, fonts.sans, 7.5, contentWidth)) {
    drawCenteredIn(page, line, fonts.sans, 7.5, MARGIN, contentWidth, y);
    y -= 9;
  }
  y -= 36;

  const documentDate = formatSerbianDate(input.documentDate);
  const statements = [
    `1. Obaveštavamo vas da smo u svojim knjigama sproveli knjiženja vezana za dokument ${input.documentNumber} od ${documentDate} i da smo po tom osnovu umanjili odbitak prethodnog PDV u iznosu od ${formatSerbianMoney(input.vatAmount)} dinara u poreskom periodu ${formatSerbianDate(input.periodFrom)}-${formatSerbianDate(input.periodTo)}`,
    '2. Obaveštavamo vas da smo obveznik PDV, ali nemamo pravo na odbitak prethodnog PDV, pa nismo koristili porez iz gore pomenutog računa kao odbitni.',
    '3. Obaveštavamo vas da nismo obveznik PDV.',
    `4. Obaveštavamo vas da u svojim knjigama nismo sproveli knjiženja za dokument ${input.documentNumber} od ${documentDate} i da po tom osnovu nismo ni koristili PDV kao odbitni.`,
  ];

  for (const statement of statements) {
    for (const line of wrap(statement, fonts.sans, 10, contentWidth)) {
      page.drawText(line, { x: MARGIN, y, size: 10, font: fonts.sans, color: BLACK });
      y -= 13;
    }
    y -= 22;
  }

  y -= 40;
  const lineWidth = 160;
  page.drawText(formatSerbianDate(input.certifiedOn), {
    x: MARGIN + 8,
    y: y + 4,
    size: 10,
    font: fonts.sans,
    color: BLACK,
  });
  page.drawLine({
    start: { x: MARGIN, y },
    end: { x: MARGIN + lineWidth, y },
    thickness: 0.6,
    color: BLACK,
  });
  drawCenteredIn(page, '(Mesto i datum overe)', fonts.sans, 7.5, MARGIN, lineWidth, y - 10);

  drawCenteredIn(page, 'M.P.', fonts.sansBold, 9, MARGIN, contentWidth, y - 4);

  const signLeft = PAGE_W - MARGIN - lineWidth;
  page.drawLine({
    start: { x: signLeft, y: y + 4 },
    end: { x: PAGE_W - MARGIN, y: y + 4 },
    thickness: 0.6,
    color: BLACK,
  });
  drawCenteredIn(page, '(potpis)', fonts.sans, 7.5, signLeft, lineWidth, y - 6);

  return toBuffer(pdf);
};
