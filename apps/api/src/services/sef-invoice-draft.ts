import {
  computeSplitTransportFare,
  partnerDisplayName,
  TRANSPORT_VAT_RATE,
  type PartnerType,
  type SefInvoiceReferences,
  type SefInvoiceTotalsDto,
} from '@rental-admin/shared';

import {
  roundMoney,
  type SefUblInvoiceInput,
  type SefUblLineInput,
  type SefUblParty,
} from '../utils/sef-ubl';

/**
 * VAT exemption code for every part of a passenger-transport invoice that carries no VAT, from
 * SEF's own list (GET /api/publicApi/sales-invoice/getValueAddedTaxExemptionReasonList):
 * PDV-RS-12-6-2 (category O), place of supply of passenger transport is where it is performed,
 * so only the part in Serbia is taxed. The firm confirmed (2026-12-11) that the foreign part of
 * the trip and the tolls passed on to the customer both go as O with this code. The Serbian part
 * is S 10%, which needs no code. Change it here only, after the firm's accountant confirms.
 */
export const SEF_FOREIGN_TRANSPORT_EXEMPTION = 'PDV-RS-12-6-2';

export interface SefDraftTrip {
  id: string;
  departureDate: Date;
  returnDate: Date | null;
  origin: string;
  destination: string;
  paymentMethod: string | null;
  invoicedAt: Date | null;
  invoiceSupplyDate: Date | null;
  invoiceDescription: string | null;
  priceIncludesVat: boolean | null;
  invoiceDomesticAmount: number | null;
  invoiceForeignAmount: number | null;
  invoiceExtraAmount: number | null;
  invoiceExtraDescription: string | null;
  invoiceNetAmount: number | null;
  invoiceVatAmount: number | null;
  invoiceGrossAmount: number | null;
  invoiceCurrency: string;
}

export interface SefDraftPartner {
  type: PartnerType;
  companyName: string | null;
  firstName: string | null;
  lastName: string | null;
  address: string;
  city: string;
  pib: string | null;
  registrationNumber: string | null;
}

/** What is known about a public institution buyer. */
export interface SefDraftBudgetBuyer {
  /** Its JBKJS: the partner's, or found in SEF's register. */
  jbkjs: string | null;
  /** Why the JBKJS is missing, in Serbian; null when it is known. */
  problem: string | null;
}

export interface SefDraftSupplier {
  legalName: string;
  fullLegalName: string;
  streetAddress: string;
  postalCode: string;
  city: string;
  pib: string;
  registrationNumber: string;
  email: string;
}

export interface SefDraftInput {
  /** One trip, or every trip of a series month, oldest first. */
  trips: SefDraftTrip[];
  isSeriesMonth: boolean;
  partner: SefDraftPartner | null;
  /** Null when the firm's details are incomplete; `supplierProblem` then says what is missing. */
  supplier: SefDraftSupplier | null;
  supplierProblem: string | null;
  bankAccount: string | null;
  paymentDays: number;
  keyProblem: string | null;
  /** Answer of SEF's company check; null when it could not be asked. */
  buyerRegisteredOnSef: boolean | null;
  /** Set when the buyer is a public institution (korisnik javnih sredstava). */
  budgetBuyer: SefDraftBudgetBuyer | null;
  /**
   * Contract / order number the office typed when sending. Null in the preview, before the office
   * had a chance to type them: they are only checked at sending.
   */
  references: SefInvoiceReferences | null;
  invoiceNumber: string;
  /**
   * Day of sending (Belgrade): SEF refuses an issue date other than today
   * (error IssueDateCannotBeDifferentFromTodays).
   */
  today: string;
}

export interface SefDraft {
  ubl: SefUblInvoiceInput;
  issueDate: string;
  supplyDate: string | null;
  dueDate: string;
  buyerName: string;
  appTotals: SefInvoiceTotalsDto;
  problems: string[];
  warnings: string[];
}

const toIsoDate = (value: Date): string => value.toISOString().slice(0, 10);

const formatSr = (value: Date): string => {
  const [year, month, day] = toIsoDate(value).split('-');
  return `${day}.${month}.${year}.`;
};

const addDays = (isoDate: string, days: number): string => {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return toIsoDate(date);
};

const PIB = /^\d{9}$/;
const MB = /^\d{8}$/;

const tripPeriod = (trip: SefDraftTrip): string =>
  trip.returnDate && toIsoDate(trip.returnDate) !== toIsoDate(trip.departureDate)
    ? `${formatSr(trip.departureDate)} – ${formatSr(trip.returnDate)}`
    : formatSr(trip.departureDate);

/** Lines of one trip's invoice: domestic fare (10% VAT), foreign fare and tolls, as typed. */
export const sefLinesForTrip = (trip: SefDraftTrip, isSeriesDay: boolean): SefUblLineInput[] => {
  const fare = computeSplitTransportFare({
    domesticAmount: trip.invoiceDomesticAmount ?? 0,
    domesticIncludesVat: trip.priceIncludesVat ?? false,
    foreignAmount: trip.invoiceForeignAmount ?? 0,
    extraAmount: trip.invoiceExtraAmount ?? 0,
  });
  // A day of a series month carries its share of the month, which a daily price with four
  // decimals does not give back when rounded on its own.
  const domesticNet =
    isSeriesDay && trip.invoiceNetAmount !== null
      ? roundMoney(Math.max(0, trip.invoiceNetAmount - fare.foreignNet - fare.extraAmount))
      : fare.domesticNet;
  const base = `${isSeriesDay ? 'Prevoz' : 'Prevoz putnika'} ${trip.origin} – ${trip.destination}, ${tripPeriod(trip)}`;
  const split = domesticNet > 0 && fare.foreignNet > 0;
  const lines: SefUblLineInput[] = [];

  if (domesticNet > 0) {
    lines.push({
      name: split ? `${base} (deo u Srbiji)` : base,
      quantity: 1,
      unitPrice: domesticNet,
      taxCategory: 'S',
      vatRate: TRANSPORT_VAT_RATE,
      exemptionCode: null,
    });
  }

  if (fare.foreignNet > 0) {
    lines.push({
      name: `${base} (deo u inostranstvu)`,
      quantity: 1,
      unitPrice: fare.foreignNet,
      taxCategory: 'O',
      vatRate: 0,
      exemptionCode: SEF_FOREIGN_TRANSPORT_EXEMPTION,
    });
  }

  if (fare.extraAmount > 0) {
    lines.push({
      name:
        trip.invoiceExtraDescription?.trim() ||
        'Putarine i drugi troškovi plaćeni u ime i za račun kupca',
      quantity: 1,
      unitPrice: fare.extraAmount,
      // Tolls go with the foreign part: no VAT, same category and code.
      taxCategory: 'O',
      vatRate: 0,
      exemptionCode: SEF_FOREIGN_TRANSPORT_EXEMPTION,
    });
  }

  return lines;
};

const EMPTY_SUPPLIER: SefUblParty = {
  name: '',
  registrationName: '',
  taxId: '',
  registrationNumber: '',
  street: '',
  city: '',
  postalCode: null,
  email: null,
};

/**
 * Turns the trip invoice the office already saved into a SEF invoice, and lists, in Serbian,
 * every reason it cannot be sent yet — all at once, so the office fixes them in one go.
 */
export const buildSefDraft = (input: SefDraftInput): SefDraft => {
  const problems: string[] = [];
  const { trips, partner, supplier } = input;
  const first = trips[0];

  if (input.keyProblem) {
    problems.push(input.keyProblem);
  }

  if (!first || trips.some((trip) => trip.paymentMethod !== 'ACCOUNT' || !trip.invoicedAt)) {
    problems.push('Vožnja nije fakturisana preko računa. Prvo je fakturišite.');
  }

  if (trips.some((trip) => trip.invoiceCurrency !== 'RSD')) {
    problems.push('Računi u EUR ne idu na SEF. Izdajte ih kao do sada.');
  }

  if (
    trips.some((trip) => trip.invoiceDomesticAmount === null && trip.invoiceForeignAmount === null)
  ) {
    problems.push(
      'Faktura je sačuvana u starom obliku. Otvorite „Izmeni fakturu“ i sačuvajte je ponovo.',
    );
  }

  if (input.supplierProblem) {
    problems.push(input.supplierProblem);
  } else if (supplier) {
    if (!PIB.test(supplier.pib)) {
      problems.push('PIB firme mora imati 9 cifara (Podešavanja → Podaci firme).');
    }
    if (!MB.test(supplier.registrationNumber)) {
      problems.push('Matični broj firme mora imati 8 cifara (Podešavanja → Podaci firme).');
    }
  }

  if (!input.bankAccount) {
    problems.push('Unesite tekući račun firme u Podešavanja → SEF.');
  }

  const buyerName = partner ? partnerDisplayName(partner) : '';

  if (!partner) {
    problems.push(
      'Naručilac nije izabran iz šifarnika partnera. Na SEF ide samo račun partneru sa PIB-om.',
    );
  } else if (partner.type === 'INDIVIDUAL') {
    problems.push('Kupac je fizičko lice i nije na SEF-u. Izdajte mu običan račun iz programa.');
  } else {
    if (!partner.pib) {
      problems.push('Kupac nema PIB. Dopunite partnera ili mu izdajte običan račun iz programa.');
    } else if (!PIB.test(partner.pib)) {
      problems.push('PIB kupca mora imati 9 cifara. Ispravite partnera.');
    }
    if (!partner.registrationNumber || !MB.test(partner.registrationNumber)) {
      problems.push('Kupcu nedostaje matični broj (8 cifara). Dopunite partnera.');
    }
    if (!partner.address.trim() || !partner.city.trim()) {
      problems.push('Kupcu nedostaje adresa ili mesto. Dopunite partnera.');
    }
    if (input.buyerRegisteredOnSef === false) {
      problems.push('Kupac nije registrovan na SEF-u. Izdajte mu običan račun iz programa.');
    }
  }

  const { budgetBuyer, references } = input;

  if (budgetBuyer) {
    if (budgetBuyer.problem) {
      problems.push(budgetBuyer.problem);
    }
    // SEF refuses it otherwise (UBLOrderNumberLotNumberOrContractNumberIsRequired).
    if (references && !references.contractNumber && !references.orderNumber) {
      problems.push('Kupac je javna ustanova: upišite broj ugovora ili broj narudžbenice.');
    }
  }

  const lines = trips.flatMap((trip) => sefLinesForTrip(trip, input.isSeriesMonth));
  const appTotals = {
    netAmount: roundMoney(trips.reduce((sum, trip) => sum + (trip.invoiceNetAmount ?? 0), 0)),
    vatAmount: roundMoney(trips.reduce((sum, trip) => sum + (trip.invoiceVatAmount ?? 0), 0)),
    grossAmount: roundMoney(trips.reduce((sum, trip) => sum + (trip.invoiceGrossAmount ?? 0), 0)),
  };

  if (lines.length === 0 || appTotals.grossAmount <= 0) {
    problems.push('Iznos računa mora biti veći od nule.');
  }

  const issueDate = input.today;
  const warnings: string[] = [];

  if (first?.invoicedAt && toIsoDate(first.invoicedAt) !== issueDate) {
    warnings.push(
      `SEF upisuje današnji datum kao datum izdavanja (${formatSr(new Date(`${issueDate}T00:00:00.000Z`))}). U aplikaciji je datum fakture ${formatSr(first.invoicedAt)}.`,
    );
  }
  const last = trips[trips.length - 1];
  const supplyDate = first?.invoiceSupplyDate
    ? toIsoDate(first.invoiceSupplyDate)
    : last
      ? toIsoDate(
          input.isSeriesMonth ? last.departureDate : (last.returnDate ?? last.departureDate),
        )
      : null;
  const dueDate = addDays(issueDate, input.paymentDays);

  const note = first?.invoiceDescription?.trim() || null;

  return {
    issueDate,
    supplyDate,
    dueDate,
    buyerName,
    appTotals,
    problems: [...new Set(problems)],
    warnings,
    ubl: {
      invoiceNumber: input.invoiceNumber,
      issueDate,
      dueDate,
      supplyDate: supplyDate ?? issueDate,
      note,
      supplier: supplier
        ? {
            name: supplier.legalName,
            registrationName: supplier.fullLegalName,
            taxId: supplier.pib,
            registrationNumber: supplier.registrationNumber,
            street: supplier.streetAddress,
            city: supplier.city,
            postalCode: supplier.postalCode || null,
            email: supplier.email || null,
          }
        : EMPTY_SUPPLIER,
      buyer: {
        name: buyerName,
        registrationName: buyerName,
        taxId: partner?.pib ?? '',
        registrationNumber: partner?.registrationNumber ?? '',
        street: partner?.address ?? '',
        city: partner?.city ?? '',
        postalCode: null,
        email: null,
        jbkjs: budgetBuyer?.jbkjs ?? null,
      },
      bankAccount: input.bankAccount,
      lines,
      contractNumber: references?.contractNumber ?? null,
      orderNumber: references?.orderNumber ?? null,
    },
  };
};
