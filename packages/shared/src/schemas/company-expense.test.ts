import { describe, expect, it } from 'vitest';

import {
  companyExpenseSummaryQuerySchema,
  companyExpenseWriteSchema,
  listCompanyExpensesQuerySchema,
} from './company-expense';

describe('cash company expense', () => {
  const bill = {
    issuedAt: '2026-12-01',
    supplyDate: '2026-12-01',
    supplier: 'Auto servis',
    description: 'Pranje vozila',
    scope: 'COMMON',
    amountWithVat: 12_000,
  };

  it('is rejected with VAT on it', () => {
    const result = companyExpenseWriteSchema.safeParse({
      ...bill,
      paymentMethod: 'CASH',
      amountWithoutVat: 10_000,
      vatAmount: 2_000,
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe('Keš trošak se vodi bez PDV-a.');
  });

  it('is accepted without VAT, and an account bill keeps its VAT', () => {
    const cash = { ...bill, paymentMethod: 'CASH', amountWithoutVat: 12_000, vatAmount: 0 };
    const account = {
      ...bill,
      paymentMethod: 'ACCOUNT',
      amountWithoutVat: 10_000,
      vatAmount: 2_000,
    };

    expect(companyExpenseWriteSchema.safeParse(cash).success).toBe(true);
    expect(companyExpenseWriteSchema.safeParse(account).success).toBe(true);
  });
});

describe('company expense period date', () => {
  it('filters by invoice date unless the supply date is asked for', () => {
    expect(listCompanyExpensesQuerySchema.parse({}).dateField).toBe('issuedAt');
    expect(companyExpenseSummaryQuerySchema.parse({}).dateField).toBe('issuedAt');
  });

  it('accepts sorting and filtering by supply date', () => {
    const result = listCompanyExpensesQuerySchema.parse({
      dateField: 'supplyDate',
      sortBy: 'supplyDate',
      from: '2026-10-01',
      to: '2026-10-31',
    });

    expect(result).toMatchObject({ dateField: 'supplyDate', sortBy: 'supplyDate' });
  });

  it('rejects an unknown date field', () => {
    expect(listCompanyExpensesQuerySchema.safeParse({ dateField: 'paidAt' }).success).toBe(false);
  });
});
