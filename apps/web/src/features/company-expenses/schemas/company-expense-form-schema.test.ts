import { describe, expect, it } from 'vitest';

import {
  companyExpenseFormSchema,
  toCompanyExpenseWriteRequest,
} from './company-expense-form-schema';

const base = {
  issuedAt: '2026-09-26',
  supplyDate: '2026-09-25',
  invoiceNumber: 'R-1',
  dueDate: '',
  supplier: 'Auto delovi',
  description: 'Filter ulja',
  paymentMethod: 'ACCOUNT' as const,
  scope: 'COMMON' as const,
  vehicleId: '',
  odometerKm: null,
};

describe('companyExpenseFormSchema', () => {
  it('reports a missing payment method on the field before building the request', () => {
    const result = companyExpenseFormSchema.safeParse({
      ...base,
      amount: 12_000,
      vatRate: 20,
      paymentMethod: '',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual([
        expect.objectContaining({
          path: ['paymentMethod'],
          message: 'Način plaćanja je obavezan.',
        }),
      ]);
    }
  });

  it('accepts the form after selecting a payment method', () => {
    expect(
      companyExpenseFormSchema.safeParse({ ...base, amount: 12_000, vatRate: 20 }).success,
    ).toBe(true);
  });
});

describe('toCompanyExpenseWriteRequest', () => {
  it('splits a 20% amount into net and VAT', () => {
    expect(toCompanyExpenseWriteRequest({ ...base, amount: 12_000, vatRate: 20 })).toMatchObject({
      supplyDate: '2026-09-25',
      amountWithoutVat: 10_000,
      vatAmount: 2_000,
      amountWithVat: 12_000,
    });
  });

  it('books a cash expense without VAT, whatever rate the form holds', () => {
    expect(
      toCompanyExpenseWriteRequest({ ...base, paymentMethod: 'CASH', amount: 12_000, vatRate: 20 }),
    ).toMatchObject({ amountWithoutVat: 12_000, vatAmount: 0, amountWithVat: 12_000 });
  });

  it('accepts 0% VAT', () => {
    expect(toCompanyExpenseWriteRequest({ ...base, amount: 5_000, vatRate: 0 })).toMatchObject({
      amountWithoutVat: 5_000,
      vatAmount: 0,
      amountWithVat: 5_000,
    });
  });

  it('keeps subcontractor and bank costs separate from shared costs', () => {
    expect(
      toCompanyExpenseWriteRequest({ ...base, scope: 'SUBCONTRACTOR', amount: 50_000, vatRate: 0 }),
    ).toMatchObject({ scope: 'SUBCONTRACTOR', vehicleId: null, odometerKm: null });
    expect(
      toCompanyExpenseWriteRequest({ ...base, scope: 'BANK', amount: 500, vatRate: 0 }),
    ).toMatchObject({ scope: 'BANK', vehicleId: null, odometerKm: null });
  });
});

describe('due date', () => {
  it('is optional and sent as null when empty', () => {
    expect(toCompanyExpenseWriteRequest({ ...base, amount: 1_000, vatRate: 0 }).dueDate).toBeNull();
    expect(
      toCompanyExpenseWriteRequest({ ...base, dueDate: '2026-10-26', amount: 1_000, vatRate: 0 })
        .dueDate,
    ).toBe('2026-10-26');
  });

  it('cannot fall before the invoice date', () => {
    const result = companyExpenseFormSchema.safeParse({
      ...base,
      dueDate: '2026-09-01',
      amount: 1_000,
      vatRate: 0,
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]).toMatchObject({
        path: ['dueDate'],
        message: 'Rok plaćanja ne može biti pre datuma računa.',
      });
    }
  });
});
