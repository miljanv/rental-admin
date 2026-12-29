import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bankStatementEntryWriteSchema,
  listSettlementTargetsQuerySchema,
  listTransactionsQuerySchema,
} from '@rental-admin/shared';

vi.mock('../config/prisma', () => {
  const model = () =>
    Object.fromEntries(
      [
        'findUnique',
        'findUniqueOrThrow',
        'findFirst',
        'findFirstOrThrow',
        'findMany',
        'create',
        'update',
        'updateMany',
        'delete',
        'count',
        'groupBy',
        'upsert',
      ].map((name) => [name, vi.fn()]),
    );
  return {
    prisma: {
      $transaction: vi.fn(),
      $queryRaw: vi.fn(),
      financeTransaction: model(),
      openingBalance: model(),
      financeAuditEvent: model(),
      paymentAllocation: model(),
      partner: model(),
      partnerBankAccount: model(),
      supplier: model(),
      supplierBankAccount: model(),
      companyExpense: model(),
      fuelLog: model(),
      vehicleMaintenance: model(),
      trip: model(),
      tripBillingDocument: model(),
      vatReturn: model(),
      organization: model(),
    },
  };
});
// Services read the organization of the current request; unit tests have none.
vi.mock('../utils/tenant-context', () => ({
  requireOrganizationId: () => 'org-test',
  getTenantContext: () => ({ userId: 'user-test' }),
}));
vi.mock('./payment-terms.service', () => ({
  getInvoicePaymentDays: vi.fn(async () => 15),
}));
vi.mock('./supplier.service', () => ({
  findSupplierByBankAccount: vi.fn(),
  findSupplierIdByName: vi.fn(),
  rememberSupplierBankAccount: vi.fn(),
}));

import { prisma } from '../config/prisma';
import {
  linkPaymentCounterparty,
  previewPaymentAllocation,
  confirmPaymentAllocation,
  reversePaymentAllocation,
  listPaymentAllocations,
  roundPaymentToInvoice,
  splitRounding,
} from './payment-settlement.service';
import {
  saveOpeningBalance,
  confirmOpeningBalance,
  reverseOpeningBalance,
  openingLedgerEntries,
} from './opening-balance.service';
import type { FinanceTransactionRecord } from '../utils/transaction-mapper';
import {
  findSupplierByBankAccount,
  findSupplierIdByName,
  rememberSupplierBankAccount,
} from './supplier.service';
import {
  createPaymentAllocation,
  createTransaction,
  deleteTransaction,
  getFinanceReport,
  getMissingSupplyDates,
  getOpenItemsTotals,
  getVatReport,
  importBankStatementXml,
  listUnsettledAdvances,
  listSettlementTargets,
  listTransactions,
  previewBankStatementXml,
  settleAdvances,
  updateBankStatementEntry,
} from './transaction.service';

const date = new Date('2026-10-10T00:00:00Z');
const supplier = { id: 'supplier-1', name: 'Supplier DOO' };
const partner = {
  id: 'partner-1',
  type: 'COMPANY',
  companyName: 'Customer DOO',
  firstName: null,
  lastName: null,
  nickname: null,
};
const expense = {
  id: 'bill-1',
  supplierId: supplier.id,
  supplier: supplier.name,
  amountWithVat: 100,
  invoiceNumber: '123/26',
  issuedAt: new Date('2026-10-01'),
  supplyDate: new Date('2026-10-01'),
  paidAt: null,
  paymentMethod: 'ACCOUNT',
};
const trip = {
  id: 'trip-1',
  partnerId: partner.id,
  partner,
  clientName: null,
  invoiceGroupId: null,
  invoiceGrossAmount: 100,
  invoiceCurrency: 'RSD',
  invoiceExchangeRate: null,
  invoiceCurrencyGrossAmount: null,
  price: 100,
  invoicedAt: new Date('2026-10-01'),
  invoiceSupplyDate: new Date('2026-10-01'),
  paidAt: null,
  referenceNumber: '123/26',
  departureDate: new Date('2026-10-01'),
  origin: 'A',
  destination: 'B',
  invoiceDescription: null,
  paymentMethod: 'ACCOUNT',
};
let rows: FinanceTransactionRecord[];
let allocations: Array<{
  id: string;
  transactionId: string;
  targetType: 'COMPANY_EXPENSE' | 'TRIP_INVOICE' | 'TRIP_SERIES_INVOICE';
  targetId: string;
  amount: number;
  currencyAmount: number | null;
  exchangeDifference: number | null;
  note: string | null;
  createdAt: Date;
  updatedAt: Date;
}>;

const hydrate = (id: string): FinanceTransactionRecord => {
  const row = rows.find((candidate) => candidate.id === id)!;
  return {
    ...row,
    paymentAllocations: allocations.filter((allocation) => allocation.transactionId === id),
  };
};
const xml = ({
  amount = 100,
  benefit = 'debit',
  reference = '',
  fitId = 'bank-1',
  name = 'Supplier DOO',
  account = '160-12345-67',
} = {}): string =>
  `<statement><acctid>160-555-01</acctid><stmtnumber>10</stmtnumber><stmttrn><benefit>${benefit}</benefit><trnamt>${amount}</trnamt><dtposted>2026-10-10</dtposted><fitid>${fitId}</fitid><payeeinfo><name>${name}</name></payeeinfo><payeeaccountinfo><acctid>${account}</acctid></payeeaccountinfo><payeerefnumber>${reference}</payeerefnumber><purpose>Payment</purpose></stmttrn></statement>`;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(prisma.openingBalance.findMany).mockResolvedValue([]);
  vi.mocked(prisma.vatReturn.findMany).mockResolvedValue([]);
  vi.mocked(prisma.tripBillingDocument.findMany).mockResolvedValue([]);
  vi.mocked(prisma.$queryRaw).mockResolvedValue([]);
  rows = [];
  allocations = [];
  vi.mocked(prisma.$transaction).mockImplementation((callback) => {
    if (typeof callback !== 'function') throw new Error('Expected transaction callback');
    return callback(prisma);
  });
  vi.mocked(findSupplierByBankAccount).mockResolvedValue(supplier);
  vi.mocked(findSupplierIdByName).mockResolvedValue(supplier.id);
  vi.mocked(prisma.partnerBankAccount.findFirst).mockResolvedValue({ partner } as never);
  vi.mocked(prisma.partner.findMany).mockResolvedValue([partner] as never);
  vi.mocked(prisma.supplier.findUnique).mockResolvedValue(supplier as never);
  vi.mocked(prisma.partner.findUnique).mockResolvedValue(partner as never);
  vi.mocked(prisma.supplier.findUniqueOrThrow).mockResolvedValue(supplier as never);
  vi.mocked(prisma.partner.findUniqueOrThrow).mockResolvedValue(partner as never);
  vi.mocked(prisma.companyExpense.findMany).mockResolvedValue([expense] as never);
  vi.mocked(prisma.companyExpense.findUnique).mockResolvedValue(expense as never);
  vi.mocked(prisma.trip.findMany).mockResolvedValue([trip] as never);
  vi.mocked(prisma.trip.findUnique).mockResolvedValue(trip as never);
  vi.mocked(prisma.financeTransaction.findFirst).mockImplementation((args) => {
    const where = args?.where;
    const clauses = where?.OR ?? (where?.sourceId !== undefined ? [where] : []);
    const day = where?.occurredAt instanceof Date ? where.occurredAt.getTime() : null;
    const row = rows.find(
      (candidate) =>
        clauses.some(
          (clause) =>
            candidate.sourceId === clause.sourceId &&
            (!clause.bankReference || candidate.bankReference === clause.bankReference),
        ) &&
        (day === null || candidate.occurredAt.getTime() === day) &&
        (typeof where?.amount !== 'object' ||
          Math.abs(candidate.amount - ((where.amount as { gte: number }).gte + 0.005)) < 0.01),
    );
    return (row ? hydrate(row.id) : null) as never;
  });
  vi.mocked(prisma.financeTransaction.findUnique).mockImplementation(
    (args) =>
      (rows.some((row) => row.id === args.where.id) ? hydrate(args.where.id!) : null) as never,
  );
  vi.mocked(prisma.financeTransaction.findUniqueOrThrow).mockImplementation(
    (args) => hydrate(args.where.id!) as never,
  );
  vi.mocked(prisma.financeTransaction.create).mockImplementation((args) => {
    const row = {
      currency: 'RSD',
      currencyAmount: null,
      exchangeRate: null,
      ...args.data,
      id: `payment-${rows.length + 1}`,
      vehicle: null,
      driver: null,
      createdAt: date,
      updatedAt: date,
      paymentAllocations: [],
    } as FinanceTransactionRecord;
    rows.push(row);
    return hydrate(row.id) as never;
  });
  vi.mocked(prisma.financeTransaction.update).mockImplementation((args) => {
    const row = rows.find((candidate) => candidate.id === args.where.id)!;
    Object.assign(row, args.data);
    return hydrate(row.id) as never;
  });
  vi.mocked(prisma.paymentAllocation.groupBy).mockImplementation((args) => {
    const relevant = allocations.filter(
      (allocation) => allocation.targetType === args.where?.targetType,
    );
    const totals = new Map<string, number>();
    for (const allocation of relevant)
      totals.set(allocation.targetId, (totals.get(allocation.targetId) ?? 0) + allocation.amount);
    return [...totals].map(([targetId, amount]) => ({ targetId, _sum: { amount } })) as never;
  });
  vi.mocked(prisma.paymentAllocation.upsert).mockImplementation((args) => {
    const key = args.where.transactionId_targetType_targetId!;
    const existing = allocations.find(
      (item) =>
        item.transactionId === key.transactionId &&
        item.targetType === key.targetType &&
        item.targetId === key.targetId,
    );
    if (existing) {
      const amount = args.update.amount;
      existing.amount =
        typeof amount === 'number' ? amount : existing.amount + (amount?.increment ?? 0);
      return existing as never;
    }
    const allocation = {
      currencyAmount: null,
      exchangeDifference: null,
      ...args.create,
      id: `allocation-${allocations.length + 1}`,
      createdAt: date,
      updatedAt: date,
    } as (typeof allocations)[number];
    allocations.push(allocation);
    return allocation as never;
  });
  vi.mocked(prisma.paymentAllocation.findFirst).mockImplementation(
    () => (allocations.length ? { transaction: { occurredAt: date } } : null) as never,
  );
  vi.mocked(prisma.paymentAllocation.findMany).mockImplementation(() => [...allocations] as never);
  vi.mocked(prisma.financeTransaction.delete).mockImplementation((args) => {
    const record = hydrate(args.where.id!);
    rows = rows.filter((row) => row.id !== args.where.id);
    allocations = allocations.filter((allocation) => allocation.transactionId !== args.where.id);
    return record as never;
  });
});

describe('bank statement posting', () => {
  it('recommends and limits open bills to the supplier recognized on the payment', async () => {
    vi.mocked(prisma.financeTransaction.findUnique).mockResolvedValueOnce({
      type: 'EXPENSE',
      supplierId: supplier.id,
      supplier: supplier.name,
      partnerId: null,
      partner: null,
      currency: 'RSD',
    } as never);
    vi.mocked(prisma.companyExpense.findMany).mockResolvedValueOnce([
      {
        ...expense,
        id: 'other-bill',
        supplierId: 'other-supplier',
        supplier: 'Other Supplier',
        description: 'Other bill',
        createdAt: date,
      },
      { ...expense, description: 'Phone bill', createdAt: date },
    ] as never);

    const result = await listSettlementTargets(
      listSettlementTargetsQuerySchema.parse({
        transactionId: 'payment-1',
        search: 'Supplier',
      }),
    );

    expect(prisma.companyExpense.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          AND: [
            {
              OR: [
                { supplierId: supplier.id },
                {
                  supplierId: null,
                  supplier: { equals: supplier.name, mode: 'insensitive' },
                },
              ],
            },
          ],
        }),
      }),
    );
    expect(result.targets[0]).toMatchObject({
      targetId: expense.id,
      counterparty: supplier.name,
      recommended: true,
    });
  });

  it('previews account and invoice matches without writing financial data', async () => {
    const result = await previewBankStatementXml({ xml: xml(), rememberMatchedAccounts: true });

    expect(result.summary).toMatchObject({ total: 1, ready: 1, unallocated: 0 });
    expect(result.rows[0]).toMatchObject({
      status: 'READY',
      matchMethod: 'BANK_ACCOUNT',
      counterpartyId: supplier.id,
      allocatedAmount: 100,
      unallocatedAmount: 0,
    });
    expect(result.rows[0]?.allocations[0]).toMatchObject({
      targetType: 'COMPANY_EXPENSE',
      targetId: expense.id,
      amount: 100,
    });
    expect(prisma.financeTransaction.create).not.toHaveBeenCalled();
    expect(prisma.paymentAllocation.upsert).not.toHaveBeenCalled();
  });

  it('shows an unmatched reference as unallocated before import', async () => {
    const result = await previewBankStatementXml({
      xml: xml({ reference: 'wrong-reference' }),
      rememberMatchedAccounts: true,
    });

    expect(result.summary).toMatchObject({ total: 1, ready: 0, unallocated: 1 });
    expect(result.rows[0]).toMatchObject({
      status: 'UNALLOCATED',
      matchMethod: 'BANK_ACCOUNT',
      allocatedAmount: 0,
      unallocatedAmount: 100,
    });
  });

  it('previews multiple rows without a transaction, double allocation, or duplicate payments', async () => {
    const secondRow = xml({ amount: 60, fitId: 'bank-2' }).match(
      /<stmttrn>[\s\S]*?<\/stmttrn>/,
    )![0];
    const result = await previewBankStatementXml({
      xml: xml({ amount: 60 }).replace('</statement>', `${secondRow}${secondRow}</statement>`),
      rememberMatchedAccounts: true,
    });

    expect(result.summary).toMatchObject({ total: 3, ready: 1, partial: 1, duplicates: 1 });
    expect(
      result.rows.map((row) => [row.status, row.allocatedAmount, row.unallocatedAmount]),
    ).toEqual([
      ['READY', 60, 0],
      ['PARTIAL', 40, 20],
      ['DUPLICATE', 0, 0],
    ]);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(rows).toHaveLength(0);
    expect(allocations).toHaveLength(0);
    expect(prisma.companyExpense.updateMany).not.toHaveBeenCalled();
    expect(prisma.trip.updateMany).not.toHaveBeenCalled();
  });

  it('retains rows without a bank reference and deduplicates repeat imports', async () => {
    const input = {
      xml: xml().replace('<fitid>bank-1</fitid>', ''),
      rememberMatchedAccounts: false,
    };
    expect((await importBankStatementXml(input)).imported).toBe(1);
    expect(rows[0]?.sourceId).toContain(':xml:');
    expect((await importBankStatementXml(input)).duplicateSkipped).toBe(1);
    expect(rows).toHaveLength(1);
  });
  it.each(['debit', 'credit'])('books a %s with an own account as a transfer', async (benefit) => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValue({
      sefBankAccount: '160-12345-67',
    } as never);
    const input = { xml: xml({ benefit, reference: '123/26' }), rememberMatchedAccounts: false };

    const preview = await previewBankStatementXml(input);
    expect(preview.rows[0]).toMatchObject({
      status: 'READY',
      category: 'TRANSFER',
      counterpartyId: null,
      allocations: [],
      unallocatedAmount: 0,
    });

    const result = await importBankStatementXml(input);
    expect(result).toMatchObject({ imported: 1, allocated: 0, unallocated: 0 });
    expect(rows[0]).toMatchObject({ category: 'TRANSFER', partnerId: null, supplierId: null });
    expect(allocations).toHaveLength(0);
  });
  it('recognizes an own account by the statements imported for it', async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([{ account: '160000000001234567' }]);
    const preview = await previewBankStatementXml({ xml: xml(), rememberMatchedAccounts: false });
    expect(preview.rows[0]).toMatchObject({ status: 'READY', category: 'TRANSFER' });
  });
  it('lets a party picked by hand win over the own account', async () => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValue({
      sefBankAccount: '160-12345-67',
    } as never);
    const { rows: previewRows } = await previewBankStatementXml({ xml: xml() });
    await importBankStatementXml({
      xml: xml(),
      decisions: [{ rowId: previewRows[0]!.id, counterpartyId: supplier.id }],
    });
    expect(rows[0]).toMatchObject({ category: 'OTHER', supplierId: supplier.id });
    expect(allocations).toHaveLength(1);
  });
  it('does not confuse equal bank references from different own accounts', async () => {
    await importBankStatementXml({ xml: xml(), rememberMatchedAccounts: false });
    expect(
      (
        await importBankStatementXml({
          xml: xml().replace('160-555-01', '160-777-01'),
          rememberMatchedAccounts: false,
        })
      ).imported,
    ).toBe(1);
    expect(rows).toHaveLength(2);
  });
  it('does not silently normalize an invalid calendar date', async () => {
    const result = await importBankStatementXml({
      xml: xml().replace('2026-10-10', '2026-02-30'),
      rememberMatchedAccounts: false,
    });
    expect(result).toMatchObject({ imported: 0, invalidSkipped: 1 });
    expect(rows).toHaveLength(0);
  });
  it('posts a supplier payment, allocates it, and marks the bill paid on the bank date', async () => {
    const result = await importBankStatementXml({ xml: xml(), rememberMatchedAccounts: false });
    expect(result).toMatchObject({
      imported: 1,
      allocated: 1,
      unallocated: 0,
      matchedSuppliers: 1,
    });
    expect(result.transactions[0]).toMatchObject({
      supplierId: supplier.id,
      status: 'SETTLED',
      allocatedAmount: 100,
      unallocatedAmount: 0,
    });
    expect(allocations[0]).toMatchObject({
      targetType: 'COMPANY_EXPENSE',
      targetId: expense.id,
      amount: 100,
    });
    expect(prisma.companyExpense.updateMany).toHaveBeenCalledWith({
      where: { id: expense.id },
      data: { paidAt: date },
    });
    expect(prisma.companyExpense.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          paidAt: null,
          issuedAt: { lte: date },
          OR: expect.arrayContaining([{ supplierId: supplier.id }]),
        }),
      }),
    );
    expect(prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({ isolationLevel: 'Serializable' }),
    );
  });
  it('connects customer receipts and closes the outgoing invoice', async () => {
    const result = await importBankStatementXml({
      xml: xml({ benefit: 'credit', name: 'Customer DOO', reference: '123/26' }),
      rememberMatchedAccounts: false,
    });
    expect(result.transactions[0]).toMatchObject({
      partnerId: partner.id,
      type: 'INCOME',
      unallocatedAmount: 0,
    });
    expect(allocations[0]).toMatchObject({
      targetType: 'TRIP_INVOICE',
      targetId: trip.id,
      amount: 100,
    });
    expect(prisma.trip.updateMany).toHaveBeenCalledWith({
      where: { id: trip.id },
      data: { paidAt: date },
    });
  });
  it('matches shared Treasury receipts by name without learning the shared account', async () => {
    vi.mocked(prisma.partner.findMany).mockResolvedValue([partner] as never);
    const statementXml = xml({
      benefit: 'credit',
      name: 'Customer DOO',
      account: '840-0000000001620-21',
      reference: '123/26',
    });

    const preview = await previewBankStatementXml({
      xml: statementXml,
      rememberMatchedAccounts: true,
    });

    expect(preview.rows[0]).toMatchObject({
      status: 'REVIEW',
      matchMethod: 'NAME',
      counterpartyId: partner.id,
      willRememberAccount: false,
      allocatedAmount: 100,
    });
    expect(preview.rows[0]?.matchReason).toBe('Partner je pronađen samo po nazivu.');

    const result = await importBankStatementXml({
      xml: statementXml,
      rememberMatchedAccounts: true,
    });
    expect(result.transactions[0]).toMatchObject({ partnerId: partner.id, unallocatedAmount: 0 });
    expect(prisma.partnerBankAccount.findFirst).not.toHaveBeenCalled();
    expect(prisma.partnerBankAccount.create).not.toHaveBeenCalled();
  });
  it('leaves conflicting account and name matches unallocated for review', async () => {
    const otherPartner = {
      ...partner,
      id: 'partner-2',
      companyName: 'Other Customer DOO',
    };
    vi.mocked(prisma.partner.findMany).mockResolvedValue([otherPartner] as never);
    const statementXml = xml({
      benefit: 'credit',
      name: 'Other Customer DOO',
      reference: '123/26',
    });

    const preview = await previewBankStatementXml({
      xml: statementXml,
      rememberMatchedAccounts: true,
    });
    expect(preview.rows[0]).toMatchObject({
      status: 'REVIEW',
      matchMethod: 'NONE',
      counterpartyId: null,
      allocatedAmount: 0,
      unallocatedAmount: 100,
      willRememberAccount: false,
    });
    expect(preview.rows[0]?.matchReason).toContain('zahteva ručnu proveru');

    const result = await importBankStatementXml({
      xml: statementXml,
      rememberMatchedAccounts: true,
    });
    expect(result.transactions[0]).toMatchObject({
      partnerId: null,
      allocatedAmount: 0,
      unallocatedAmount: 100,
    });
    expect(result.transactions[0]?.note).toContain('zahteva ručnu proveru');
    expect(prisma.paymentAllocation.upsert).not.toHaveBeenCalled();
    expect(prisma.partnerBankAccount.create).not.toHaveBeenCalled();
  });
  it('closes all rows of a monthly series invoice together', async () => {
    vi.mocked(prisma.trip.findMany).mockResolvedValue([
      { ...trip, invoiceGroupId: 'group-1', invoiceGrossAmount: 40 },
      { ...trip, id: 'trip-2', invoiceGroupId: 'group-1', invoiceGrossAmount: 60 },
    ] as never);
    vi.mocked(prisma.trip.count).mockResolvedValue(2);
    const result = await importBankStatementXml({
      xml: xml({ benefit: 'credit' }),
      rememberMatchedAccounts: false,
    });
    expect(result.unallocated).toBe(0);
    expect(allocations[0]).toMatchObject({
      targetType: 'TRIP_SERIES_INVOICE',
      targetId: 'group-1',
      amount: 100,
    });
    expect(prisma.trip.updateMany).toHaveBeenCalledWith({
      where: { invoiceGroupId: 'group-1' },
      data: { paidAt: date },
    });
  });
  it('leaves a partially paid bill open and retains overpayments in the payment record', async () => {
    const partial = await importBankStatementXml({
      xml: xml({ amount: 40 }),
      rememberMatchedAccounts: false,
    });
    expect(partial.transactions[0]).toMatchObject({ allocatedAmount: 40, unallocatedAmount: 0 });
    expect(prisma.companyExpense.updateMany).toHaveBeenLastCalledWith({
      where: { id: expense.id },
      data: { paidAt: null },
    });
  });
  it('retains the unallocated balance of an overpayment', async () => {
    const result = await importBankStatementXml({
      xml: xml({ amount: 140 }),
      rememberMatchedAccounts: false,
    });
    expect(result).toMatchObject({ allocated: 1, unallocated: 1 });
    expect(result.transactions[0]).toMatchObject({ allocatedAmount: 100, unallocatedAmount: 40 });
  });
  it('does not pay the oldest bill while an earlier payment of the supplier is unlinked', async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([{ id: 'earlier-payment' }]);
    const preview = await previewBankStatementXml({ xml: xml() });
    expect(preview.rows[0]).toMatchObject({ status: 'UNALLOCATED', allocatedAmount: 0 });
    expect(preview.rows[0]?.matchReason).toContain('povežite je ručno');
    const result = await importBankStatementXml({
      xml: xml(),
      rememberMatchedAccounts: false,
    });
    expect(result).toMatchObject({ allocated: 0, unallocated: 1 });
    expect(allocations).toHaveLength(0);
  });
  it('still pays the quoted bill while an earlier payment of the supplier is unlinked', async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([{ id: 'earlier-payment' }]);
    const result = await importBankStatementXml({
      xml: xml({ reference: '123/26' }),
      rememberMatchedAccounts: false,
    });
    expect(result.unallocated).toBe(0);
    expect(allocations[0]).toMatchObject({ targetId: expense.id, amount: 100 });
  });
  it('keeps unknown counterparties as paid, unallocated transactions', async () => {
    vi.mocked(findSupplierByBankAccount).mockResolvedValue(null);
    vi.mocked(findSupplierIdByName).mockResolvedValue(null);
    const result = await importBankStatementXml({
      xml: xml({ name: 'Unknown supplier' }),
      rememberMatchedAccounts: false,
    });
    expect(result.transactions[0]).toMatchObject({
      supplierId: null,
      supplier: 'Unknown supplier',
      status: 'SETTLED',
      unallocatedAmount: 100,
    });
    expect(result.unallocated).toBe(1);
    expect(prisma.paymentAllocation.upsert).not.toHaveBeenCalled();
  });
  it('imports a row without linking or allocating when the user clears the suggested supplier', async () => {
    const preview = await previewBankStatementXml({ xml: xml() });
    const result = await importBankStatementXml({
      xml: xml(),
      decisions: [{ rowId: preview.rows[0]!.id, counterpartyId: null }],
    });

    expect(result.transactions[0]).toMatchObject({
      supplierId: null,
      supplier: 'Supplier DOO',
      unallocatedAmount: 100,
    });
    expect(prisma.paymentAllocation.upsert).not.toHaveBeenCalled();
  });
  it('keeps the recognized supplier but closes no bill when the user turns allocation off', async () => {
    const preview = await previewBankStatementXml({ xml: xml() });
    const result = await importBankStatementXml({
      xml: xml(),
      decisions: [{ rowId: preview.rows[0]!.id, allocate: false }],
    });

    expect(result.transactions[0]).toMatchObject({
      supplierId: supplier.id,
      unallocatedAmount: 100,
    });
    expect(prisma.paymentAllocation.upsert).not.toHaveBeenCalled();
    expect(result.transactions[0]?.note).toContain('Zatvaranje računa isključeno pri uvozu');
  });
  it('uses a manually selected partner and only then remembers its bank account', async () => {
    const correctedPartner = {
      ...partner,
      id: 'partner-corrected',
      companyName: 'Corrected buyer',
    };
    vi.mocked(prisma.partner.findUnique).mockResolvedValue(correctedPartner as never);
    vi.mocked(prisma.partnerBankAccount.create).mockResolvedValue({} as never);
    vi.mocked(prisma.trip.findMany).mockResolvedValue([
      { ...trip, partnerId: correctedPartner.id, partner: correctedPartner },
    ] as never);
    const statementXml = xml({ benefit: 'credit', name: 'Wrong buyer', reference: '123/26' });
    const preview = await previewBankStatementXml({ xml: statementXml });
    const result = await importBankStatementXml({
      xml: statementXml,
      decisions: [
        {
          rowId: preview.rows[0]!.id,
          counterpartyId: correctedPartner.id,
          rememberAccount: true,
        },
      ],
    });

    expect(result.transactions[0]).toMatchObject({
      partnerId: correctedPartner.id,
      partner: 'Corrected buyer',
    });
    expect(prisma.partnerBankAccount.create).toHaveBeenCalledWith({
      data: {
        organizationId: 'org-test',
        partnerId: correctedPartner.id,
        accountNumber: '160-12345-67',
      },
    });
  });
  it('does not learn a name-matched account from the legacy global flag', async () => {
    vi.mocked(findSupplierByBankAccount).mockResolvedValue(null);

    await importBankStatementXml({ xml: xml(), rememberMatchedAccounts: true });

    expect(rememberSupplierBankAccount).not.toHaveBeenCalled();
  });
  it('skips a statement row selected by the user', async () => {
    const preview = await previewBankStatementXml({ xml: xml() });
    const result = await importBankStatementXml({
      xml: xml(),
      decisions: [{ rowId: preview.rows[0]!.id, action: 'SKIP' }],
    });

    expect(result).toMatchObject({ imported: 0, userSkipped: 1, skipped: 1 });
    expect(rows).toHaveLength(0);
  });
  it('does not allocate an unknown reference to an unrelated bill', async () => {
    const result = await importBankStatementXml({
      xml: xml({ reference: 'other-invoice' }),
      rememberMatchedAccounts: false,
    });
    expect(result.transactions[0]).toMatchObject({
      supplierId: supplier.id,
      unallocatedAmount: 100,
    });
    expect(prisma.paymentAllocation.upsert).not.toHaveBeenCalled();
  });
  it('reimport does not duplicate payments or allocations', async () => {
    const input = { xml: xml(), rememberMatchedAccounts: false };
    await importBankStatementXml(input);
    const repeat = await importBankStatementXml(input);
    expect(repeat).toMatchObject({ imported: 0, duplicateSkipped: 1, unallocated: 0 });
    expect(rows).toHaveLength(1);
    expect(allocations).toHaveLength(1);
  });
  it('imports a later entry that reuses a bank FITID with another date and amount', async () => {
    const first = { xml: xml({ fitId: 'ODK-1' }), rememberMatchedAccounts: false };
    const later = {
      xml: xml({ fitId: 'ODK-1', amount: 50 }).replace('2026-10-10', '2026-11-02'),
      rememberMatchedAccounts: false,
    };
    await importBankStatementXml(first);

    const preview = await previewBankStatementXml(later);
    expect(preview.rows[0]?.status).not.toBe('DUPLICATE');
    expect(await importBankStatementXml(later)).toMatchObject({ imported: 1, duplicateSkipped: 0 });
    expect(rows).toHaveLength(2);
    expect(rows[1]?.sourceId).toBe('bank:160000000000055501:ODK-1:2026-11-02:50.00');
    expect(await importBankStatementXml(later)).toMatchObject({ imported: 0, duplicateSkipped: 1 });
    expect(await importBankStatementXml(first)).toMatchObject({ imported: 0, duplicateSkipped: 1 });
    expect(rows).toHaveLength(2);
  });
  it('reimport repairs previously unmatched entries without another cash movement', async () => {
    vi.mocked(findSupplierByBankAccount).mockResolvedValueOnce(null);
    vi.mocked(findSupplierIdByName).mockResolvedValueOnce(null);
    await importBankStatementXml({ xml: xml(), rememberMatchedAccounts: false });
    const result = await importBankStatementXml({ xml: xml(), rememberMatchedAccounts: false });
    expect(result).toMatchObject({ imported: 0, duplicateSkipped: 1, unallocated: 0 });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.supplierId).toBe(supplier.id);
    expect(allocations).toHaveLength(1);
  });
  it('manual allocation links the payment back to the supplier ledger', async () => {
    vi.mocked(findSupplierByBankAccount).mockResolvedValueOnce(null);
    vi.mocked(findSupplierIdByName).mockResolvedValueOnce(null);
    await importBankStatementXml({ xml: xml(), rememberMatchedAccounts: false });
    const result = await createPaymentAllocation(rows[0]!.id, {
      targetType: 'COMPANY_EXPENSE',
      targetId: expense.id,
      amount: 100,
      note: null,
    });
    expect(result.transaction).toMatchObject({ supplierId: supplier.id, unallocatedAmount: 0 });
  });
  it('rejects linking a payment to a different supplier', async () => {
    await importBankStatementXml({
      xml: xml({ reference: 'unmatched' }),
      rememberMatchedAccounts: false,
    });
    vi.mocked(prisma.companyExpense.findUnique).mockResolvedValue({
      ...expense,
      supplierId: 'different-supplier',
    } as never);
    await expect(
      createPaymentAllocation(rows[0]!.id, {
        targetType: 'COMPANY_EXPENSE',
        targetId: expense.id,
        amount: 100,
        note: null,
      }),
    ).rejects.toThrow('drugom dobavljaču');
    expect(allocations).toHaveLength(0);
  });
  it('does not allocate more than the remaining payment', async () => {
    await importBankStatementXml({
      xml: xml({ amount: 40, reference: 'unmatched' }),
      rememberMatchedAccounts: false,
    });
    await expect(
      createPaymentAllocation(rows[0]!.id, {
        targetType: 'COMPANY_EXPENSE',
        targetId: expense.id,
        amount: 50,
        note: null,
      }),
    ).rejects.toThrow('nerasknjiženog dela');
    expect(allocations).toHaveLength(0);
  });
  it('does not pay an invoice already marked paid outside allocation', async () => {
    await importBankStatementXml({
      xml: xml({ reference: 'unmatched' }),
      rememberMatchedAccounts: false,
    });
    vi.mocked(prisma.companyExpense.findUnique).mockResolvedValue({
      ...expense,
      paidAt: date,
    } as never);
    await expect(
      createPaymentAllocation(rows[0]!.id, {
        targetType: 'COMPANY_EXPENSE',
        targetId: expense.id,
        amount: 100,
        note: null,
      }),
    ).rejects.toThrow('već označen kao plaćen');
    expect(allocations).toHaveLength(0);
  });
  it('adds successive manual allocations without replacing the previously posted amount', async () => {
    await importBankStatementXml({
      xml: xml({ reference: 'unmatched' }),
      rememberMatchedAccounts: false,
    });
    const input = {
      targetType: 'COMPANY_EXPENSE' as const,
      targetId: expense.id,
      amount: 30,
      note: null,
    };
    const first = await createPaymentAllocation(rows[0]!.id, input);
    expect(first.transaction.unallocatedAmount).toBe(70);
    const second = await createPaymentAllocation(rows[0]!.id, { ...input, amount: 70 });
    expect(second.transaction).toMatchObject({
      allocatedAmount: 100,
      unallocatedAmount: 0,
      allocationCount: 1,
    });
    expect(allocations).toHaveLength(1);
    expect(prisma.companyExpense.updateMany).toHaveBeenLastCalledWith({
      where: { id: expense.id },
      data: { paidAt: date },
    });
  });
  it('preserves bank identity on edit and rejects changing allocated amounts', async () => {
    await importBankStatementXml({ xml: xml(), rememberMatchedAccounts: false });
    const input = bankStatementEntryWriteSchema.parse({
      type: 'EXPENSE',
      category: 'OTHER',
      amount: 100,
      occurredAt: '2026-10-10',
      supplier: supplier.name,
      note: 'Edited',
    });
    expect(await updateBankStatementEntry(rows[0]!.id, input)).toMatchObject({
      sourceId: 'bank:160000000000055501:bank-1',
      note: 'Edited',
    });
    await expect(updateBankStatementEntry(rows[0]!.id, { ...input, amount: 90 })).rejects.toThrow(
      'Rasknjiženoj stavci',
    );
  });
  it('reopens a bill after the corresponding statement payment is deleted', async () => {
    await importBankStatementXml({ xml: xml(), rememberMatchedAccounts: false });
    await deleteTransaction(rows[0]!.id);
    expect(allocations).toHaveLength(0);
    expect(prisma.companyExpense.updateMany).toHaveBeenLastCalledWith({
      where: { id: expense.id },
      data: { paidAt: null },
    });
  });
  it('filters unresolved balances before pagination, including partially allocated payments', async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([
      { id: 'partial-payment' },
      { id: 'unknown-payment' },
    ]);
    vi.mocked(prisma.financeTransaction.count).mockResolvedValue(2);
    vi.mocked(prisma.financeTransaction.findMany).mockResolvedValue([]);
    const result = await listTransactions(
      listTransactionsQuerySchema.parse({ unallocatedOnly: 'true', page: 2, limit: 1 }),
    );
    expect(result.pagination.total).toBe(2);
    expect(prisma.financeTransaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { in: ['partial-payment', 'unknown-payment'] } }),
        skip: 1,
        take: 1,
      }),
    );
    expect(listTransactionsQuerySchema.parse({ unallocatedOnly: 'false' }).unallocatedOnly).toBe(
      false,
    );
  });
  it('finds payments by amount as the office types it', async () => {
    vi.mocked(prisma.financeTransaction.count).mockResolvedValue(0);
    vi.mocked(prisma.financeTransaction.findMany).mockResolvedValue([]);

    await listTransactions(listTransactionsQuerySchema.parse({ search: '36.000,00' }));

    const where = vi.mocked(prisma.financeTransaction.findMany).mock.calls.at(-1)?.[0]?.where;
    expect(where?.OR).toEqual(
      expect.arrayContaining([{ amount: { gte: 35999.995, lt: 36000.005 } }]),
    );
  });

  it('finds a statement by its number, with or without leading zeros', async () => {
    vi.mocked(prisma.financeTransaction.count).mockResolvedValue(0);
    vi.mocked(prisma.financeTransaction.findMany).mockResolvedValue([]);

    await listTransactions(listTransactionsQuerySchema.parse({ search: '0157' }));

    const where = vi.mocked(prisma.financeTransaction.findMany).mock.calls.at(-1)?.[0]?.where;
    expect(where?.OR).toEqual(
      expect.arrayContaining([
        { statementNumber: { equals: '0157', mode: 'insensitive' } },
        { statementNumber: { equals: '157', mode: 'insensitive' } },
        { bankReference: { contains: '0157', mode: 'insensitive' } },
      ]),
    );
  });
});

describe('finance report invoice recognition', () => {
  it('books bills by supply month (issue month without one) and does not count their payment twice', async () => {
    vi.mocked(prisma.financeTransaction.findMany).mockResolvedValue([
      {
        type: 'EXPENSE',
        category: 'OTHER',
        amount: 100,
        occurredAt: new Date('2026-10-10'),
        paymentMethod: 'ACCOUNT',
        supplier: supplier.name,
        supplierId: supplier.id,
        partner: null,
        partnerId: null,
        partnerRef: null,
        route: null,
        vehicle: null,
        paymentAllocations: [{ targetType: 'COMPANY_EXPENSE', amount: 100 }],
      },
      {
        type: 'EXPENSE',
        category: 'BANK',
        amount: 20,
        occurredAt: new Date('2026-10-10'),
        paymentMethod: 'ACCOUNT',
        supplier: 'Banka',
        supplierId: null,
        partner: null,
        partnerId: null,
        partnerRef: null,
        route: null,
        vehicle: null,
        paymentAllocations: [],
      },
    ] as never);
    vi.mocked(prisma.companyExpense.findMany).mockResolvedValue([
      {
        ...expense,
        description: 'Prevoz grupe',
        scope: 'SUBCONTRACTOR',
        paymentMethod: 'ACCOUNT',
        vehicle: null,
        issuedAt: new Date('2026-06-02'),
        supplyDate: new Date('2026-05-31'),
      },
      {
        ...expense,
        id: 'bill-2',
        amountWithVat: 30,
        description: 'Održavanje računa',
        scope: 'BANK',
        paymentMethod: 'ACCOUNT',
        vehicle: null,
        issuedAt: new Date('2026-06-15'),
        supplyDate: null,
      },
    ] as never);
    vi.mocked(prisma.partner.findMany).mockResolvedValue([]);
    vi.mocked(prisma.supplier.findMany).mockResolvedValue([supplier] as never);

    const report = await getFinanceReport({
      from: '2026-05-01',
      to: '2026-10-10',
      paymentMethod: 'ACCOUNT',
    });

    expect(report.totals.expense).toBe(150);
    expect(report.monthly.find((month) => month.month === 5)?.expense).toBe(100);
    expect(report.monthly.find((month) => month.month === 6)?.expense).toBe(30);
    expect(report.monthly.find((month) => month.month === 10)?.expense).toBe(20);
    expect(report.byCategory).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ category: 'SUBCONTRACTOR', expense: 100 }),
        expect.objectContaining({ category: 'BANK', expense: 50 }),
      ]),
    );
  });
});

describe('finance report business result and cash flow', () => {
  const ledgerRow = (type: 'INCOME' | 'EXPENSE', amount: number, allocations: unknown[]) => ({
    type,
    category: 'OTHER',
    amount,
    occurredAt: new Date('2026-10-10'),
    paymentMethod: 'ACCOUNT',
    supplier: null,
    supplierId: null,
    partner: null,
    partnerId: null,
    partnerRef: null,
    route: null,
    vehicle: null,
    paymentAllocations: allocations,
  });

  it('counts an invoice once in the result and the payment only in the cash flow', async () => {
    vi.mocked(prisma.financeTransaction.findMany)
      // Ledger rows: a customer payment closing an invoice, other income, a bank fee.
      .mockResolvedValueOnce([
        ledgerRow('INCOME', 1_200, [{ targetType: 'TRIP_INVOICE', amount: 1_200 }]),
        ledgerRow('INCOME', 50, []),
        ledgerRow('EXPENSE', 300, [{ targetType: 'COMPANY_EXPENSE', amount: 300 }]),
        ledgerRow('EXPENSE', 20, []),
      ] as never)
      // Bank statement rows for the cash flow.
      .mockResolvedValueOnce([
        { type: 'INCOME', amount: 1_250 },
        { type: 'EXPENSE', amount: 320 },
      ] as never);
    vi.mocked(prisma.companyExpense.findMany).mockResolvedValue([
      {
        ...expense,
        amountWithVat: 400,
        description: 'Gorivo',
        scope: 'VEHICLE',
        paymentMethod: 'ACCOUNT',
        vehicle: null,
        issuedAt: new Date('2026-10-01'),
        supplyDate: new Date('2026-10-01'),
      },
    ] as never);
    vi.mocked(prisma.partner.findMany).mockResolvedValue([]);
    vi.mocked(prisma.supplier.findMany).mockResolvedValue([]);
    vi.mocked(prisma.trip.findMany).mockResolvedValue([
      { invoiceGrossAmount: 1_200, price: 1_000 },
      { invoiceGrossAmount: null, price: 600 },
    ] as never);

    const report = await getFinanceReport({
      from: '2026-10-01',
      to: '2026-10-31',
      paymentMethod: 'ACCOUNT',
    });

    // 1.200 + 600 invoiced + 50 other income; 400 bill + 20 fee (the 300 payment closes a bill).
    expect(report.businessResult).toEqual({ income: 1_850, expense: 420, result: 1_430 });
    expect(report.cashFlow).toEqual({ inflow: 1_250, outflow: 320, net: 930 });
    expect(prisma.financeTransaction.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ sourceType: 'BANK_STATEMENT', paymentMethod: 'ACCOUNT' }),
      }),
    );
  });

  it('leaves both empty for the cash view', async () => {
    vi.mocked(prisma.financeTransaction.findMany).mockResolvedValue([]);
    vi.mocked(prisma.companyExpense.findMany).mockResolvedValue([]);
    vi.mocked(prisma.partner.findMany).mockResolvedValue([]);
    vi.mocked(prisma.supplier.findMany).mockResolvedValue([]);

    const report = await getFinanceReport({
      from: '2026-10-01',
      to: '2026-10-31',
      paymentMethod: 'CASH',
    });

    expect(report.businessResult.result).toBe(0);
    expect(report.cashFlow.net).toBe(0);
    expect(prisma.trip.findMany).not.toHaveBeenCalled();
  });
});

describe('tenant isolation of transaction references', () => {
  const manualInput = {
    type: 'INCOME',
    category: 'OTHER',
    amount: 100,
    occurredAt: '2026-10-10',
    paymentMethod: 'ACCOUNT',
    vehicleId: null,
    driverId: null,
    partnerId: 'foreign-partner',
    contractId: null,
  } as never;

  it('rejects a partner that the caller organization does not own', async () => {
    // The lookup is tenant-scoped, so another organization's partner id finds nothing.
    vi.mocked(prisma.partner.findUnique).mockResolvedValue(null);

    await expect(createTransaction(manualInput)).rejects.toMatchObject({ statusCode: 400 });
    expect(prisma.financeTransaction.create).not.toHaveBeenCalled();
  });
});

describe('VAT report', () => {
  it('groups VAT by supply date and identifies historical rows without one', async () => {
    vi.mocked(prisma.companyExpense.findMany).mockResolvedValue([
      {
        issuedAt: new Date('2026-10-05'),
        supplyDate: new Date('2026-09-30'),
        vatAmount: 200,
      },
      {
        issuedAt: new Date('2026-09-28'),
        supplyDate: null,
        vatAmount: 100,
      },
    ] as never);
    vi.mocked(prisma.trip.findMany).mockResolvedValue([
      {
        invoicedAt: new Date('2026-10-05'),
        invoiceSupplyDate: new Date('2026-09-30'),
        invoiceVatAmount: 300,
      },
      {
        invoicedAt: new Date('2026-09-26'),
        invoiceSupplyDate: null,
        invoiceVatAmount: 50,
      },
    ] as never);

    const report = await getVatReport({ from: '2026-09-01', to: '2026-10-31' });

    expect(report.monthly.find((month) => month.month === 9)).toMatchObject({
      inputVat: 300,
      outputVat: 350,
      balance: 50,
    });
    expect(report.monthly.find((month) => month.month === 10)).toMatchObject({
      inputVat: 0,
      outputVat: 0,
      balance: 0,
    });
    expect(report.legacyInputCount).toBe(1);
    expect(report.legacyOutputCount).toBe(1);
  });
});

describe('confirmed allocation plans', () => {
  it('allocates 2000 across 1000, 500 and 800, leaving 300 on the third invoice', async () => {
    const bills = [1000, 500, 800].map((amountWithVat, index) => ({
      ...expense,
      id: `bill-${index}`,
      amountWithVat,
      issuedAt: new Date(`2026-10-0${index + 1}`),
    }));
    vi.mocked(prisma.companyExpense.findMany).mockResolvedValue(bills as never);
    vi.mocked(prisma.companyExpense.findUnique).mockImplementation(
      (args) => bills.find((row) => row.id === args.where.id) as never,
    );
    const result = await importBankStatementXml({
      xml: xml({ amount: 2000, reference: 'not-an-invoice' }),
      rememberMatchedAccounts: false,
    });
    const id = result.transactions[0]!.id;
    expect((await previewPaymentAllocation(id, { ignoreReference: false })).allocations).toEqual(
      [],
    );
    const plan = await previewPaymentAllocation(id, { ignoreReference: true });
    expect(plan.allocations.map((row) => row.amount)).toEqual([1000, 500, 500]);
    const updated = await confirmPaymentAllocation(id, {
      ignoreReference: true,
      token: plan.token,
    });
    expect(updated).toMatchObject({
      allocatedAmount: 2000,
      unallocatedAmount: 0,
      allocationCount: 3,
    });
    expect(prisma.companyExpense.updateMany).toHaveBeenLastCalledWith({
      where: { id: 'bill-2' },
      data: { paidAt: null },
    });
    await expect(
      confirmPaymentAllocation(id, { ignoreReference: true, token: plan.token }),
    ).rejects.toThrow('promenjeni');
    expect(allocations).toHaveLength(3);
  });

  it('preserves a surplus and refuses a plan when another payment changed the balance', async () => {
    const result = await importBankStatementXml({
      xml: xml({ amount: 150, reference: 'unknown' }),
      rememberMatchedAccounts: false,
    });
    const id = result.transactions[0]!.id;
    const plan = await previewPaymentAllocation(id, { ignoreReference: true });
    expect(plan).toMatchObject({ allocatedAmount: 100, remainingAmount: 50 });
    rows[0]!.amount = 80;
    await expect(
      confirmPaymentAllocation(id, { ignoreReference: true, token: plan.token }),
    ).rejects.toThrow('promenjeni');
    expect(allocations).toHaveLength(0);
  });

  it('links a payment to its party without allocating or changing its amount', async () => {
    const result = await importBankStatementXml({
      xml: xml({ reference: 'unknown' }),
      rememberMatchedAccounts: false,
    });
    const updated = await linkPaymentCounterparty(result.transactions[0]!.id, {
      partyType: 'SUPPLIER',
      partyId: supplier.id,
      rememberAccount: false,
    });
    expect(updated).toMatchObject({ amount: 100, supplierId: supplier.id, unallocatedAmount: 100 });
    expect(allocations).toHaveLength(0);
    expect(rows).toHaveLength(1);
  });

  it('refuses to remember the shared Treasury account during manual linking', async () => {
    const result = await importBankStatementXml({
      xml: xml({ reference: 'unknown', account: '840-0000000001620-21' }),
      rememberMatchedAccounts: false,
    });

    await expect(
      linkPaymentCounterparty(result.transactions[0]!.id, {
        partyType: 'SUPPLIER',
        partyId: supplier.id,
        rememberAccount: true,
      }),
    ).rejects.toThrow('Zajednički račun Uprave za trezor');
    expect(prisma.supplierBankAccount.create).not.toHaveBeenCalled();
  });

  it('rejects an inaccessible party and a bank account owned by another supplier', async () => {
    const result = await importBankStatementXml({
      xml: xml({ reference: 'unknown' }),
      rememberMatchedAccounts: false,
    });
    const id = result.transactions[0]!.id;
    vi.mocked(prisma.supplier.findUnique).mockResolvedValueOnce(null);
    await expect(
      linkPaymentCounterparty(id, {
        partyType: 'SUPPLIER',
        partyId: 'foreign-tenant-id',
        rememberAccount: false,
      }),
    ).rejects.toThrow('nije pronađen');
    vi.mocked(prisma.supplierBankAccount.findMany).mockResolvedValue([
      { supplierId: 'other', accountNumber: '160-12345-67' },
    ] as never);
    await expect(
      linkPaymentCounterparty(id, {
        partyType: 'SUPPLIER',
        partyId: supplier.id,
        rememberAccount: true,
      }),
    ).rejects.toThrow('drugim dobavljačem');
  });

  it('undoes a link, reopens the invoice and keeps the payment and audit record', async () => {
    const imported = await importBankStatementXml({ xml: xml(), rememberMatchedAccounts: false });
    const allocation = allocations[0]!;
    vi.mocked(prisma.paymentAllocation.findFirst).mockResolvedValueOnce(allocation as never);
    vi.mocked(prisma.paymentAllocation.delete).mockImplementation(() => {
      allocations = [];
      return allocation as never;
    });
    const updated = await reversePaymentAllocation(
      imported.transactions[0]!.id,
      allocation.id,
      'Pogrešan račun',
    );
    expect(updated).toMatchObject({ amount: 100, unallocatedAmount: 100, allocationCount: 0 });
    expect(rows).toHaveLength(1);
    expect(prisma.companyExpense.updateMany).toHaveBeenLastCalledWith({
      where: { id: expense.id },
      data: { paidAt: null },
    });
    expect(prisma.financeAuditEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'ALLOCATION_REVERSED', reason: 'Pogrešan račun' }),
      }),
    );
  });
});

describe('rounding a payment onto its invoice', () => {
  const importOverpayment = async (amount: number) => {
    const vatTrip = {
      ...trip,
      invoiceNetAmount: 90.91,
      invoiceVatAmount: 9.09,
      priceIncludesVat: false,
    };
    vi.mocked(prisma.trip.findMany).mockResolvedValue([vatTrip] as never);
    vi.mocked(prisma.trip.findUnique).mockResolvedValue(vatTrip as never);
    vi.mocked(prisma.trip.findFirstOrThrow).mockResolvedValue(vatTrip as never);
    vi.mocked(prisma.financeAuditEvent.findMany).mockResolvedValue([]);
    vi.mocked(prisma.paymentAllocation.update).mockImplementation((args) => {
      const allocation = allocations.find((item) => item.id === args.where.id)!;
      const amount = args.data.amount as { increment: number };
      allocation.amount = Math.round((allocation.amount + amount.increment) * 100) / 100;
      return allocation as never;
    });
    const result = await importBankStatementXml({
      xml: xml({ amount, benefit: 'credit', name: 'Customer DOO', reference: '123/26' }),
      rememberMatchedAccounts: false,
    });
    return result.transactions[0]!.id;
  };

  it('offers and adds a few para of leftover to the fully paid invoice, as VAT', async () => {
    const id = await importOverpayment(100.12);
    expect((await listPaymentAllocations(id)).rounding).toMatchObject({ amount: 0.12 });

    const updated = await roundPaymentToInvoice(id);

    expect(prisma.trip.update).toHaveBeenCalledWith({
      where: { id: trip.id },
      data: {
        invoiceGrossAmount: 100.12,
        price: 100.12,
        invoiceNetAmount: 90.91,
        invoiceVatAmount: 9.21,
      },
    });
    expect(allocations[0]).toMatchObject({ amount: 100.12 });
    expect(updated).toMatchObject({ unallocatedAmount: 0 });
    expect(prisma.financeAuditEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: 'ALLOCATION_ROUNDED' }) }),
    );
  });

  it('refuses a leftover above 1 RSD', async () => {
    const id = await importOverpayment(101.5);
    expect((await listPaymentAllocations(id)).rounding).toBeNull();
    await expect(roundPaymentToInvoice(id)).rejects.toThrow('do 1 RSD');
    expect(prisma.trip.update).not.toHaveBeenCalled();
  });

  it('splits a gross-price difference by the VAT rate and keeps untaxed trips untaxed', () => {
    expect(splitRounding(0.2, { invoiceVatAmount: 85_272.6, priceIncludesVat: true })).toEqual({
      net: 0.18,
      vat: 0.02,
    });
    expect(splitRounding(0.12, { invoiceVatAmount: 0, priceIncludesVat: false })).toEqual({
      net: 0.12,
      vat: 0,
    });
  });
});

const openingRecord = {
  id: 'opening-1',
  organizationId: 'org-test',
  partnerId: null,
  supplierId: 'supplier-1',
  kind: 'DEBT',
  amount: 100,
  asOfDate: new Date('2026-01-01'),
  status: 'DRAFT',
  note: null,
};
describe('opening balances', () => {
  it('blocks linking an older bank payment to an invoice after confirming its opening balance', async () => {
    const imported = await importBankStatementXml({
      xml: xml({ reference: 'unknown' }),
      rememberMatchedAccounts: false,
    });
    vi.mocked(prisma.openingBalance.findFirst).mockResolvedValue({
      ...openingRecord,
      status: 'CONFIRMED',
    } as never);
    await expect(
      createPaymentAllocation(imported.transactions[0]!.id, {
        targetType: 'COMPANY_EXPENSE',
        targetId: expense.id,
        amount: 100,
        note: null,
      }),
    ).rejects.toThrow('početnim stanjem');
    expect(allocations).toHaveLength(0);
  });

  it('allows the opening credit itself to settle a later invoice', async () => {
    const imported = await importBankStatementXml({
      xml: xml({ reference: 'unknown' }),
      rememberMatchedAccounts: false,
    });
    rows[0]!.sourceType = 'OPENING_BALANCE';
    vi.mocked(prisma.openingBalance.findFirst).mockResolvedValue({
      ...openingRecord,
      status: 'CONFIRMED',
      kind: 'CREDIT',
    } as never);
    const result = await createPaymentAllocation(imported.transactions[0]!.id, {
      targetType: 'COMPANY_EXPENSE',
      targetId: expense.id,
      amount: 100,
      note: null,
    });
    expect(result.transaction.unallocatedAmount).toBe(0);
    expect(allocations).toHaveLength(1);
  });

  it('saves a draft without creating a payment and refuses edits after confirmation', async () => {
    vi.mocked(prisma.openingBalance.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.openingBalance.create).mockResolvedValue(openingRecord as never);
    const input = {
      partyType: 'SUPPLIER' as const,
      partyId: supplier.id,
      kind: 'DEBT' as const,
      amount: 100,
      asOfDate: '2026-01-01',
      note: '',
    };
    await saveOpeningBalance(input);
    expect(prisma.financeTransaction.create).not.toHaveBeenCalled();
    vi.mocked(prisma.openingBalance.findUnique).mockResolvedValue({
      ...openingRecord,
      status: 'CONFIRMED',
    } as never);
    await expect(saveOpeningBalance(input, openingRecord.id)).rejects.toThrow('Potvrđeno stanje');
  });

  it('rejects a second active opening and overlapping already recorded balances', async () => {
    vi.mocked(prisma.openingBalance.findFirst).mockResolvedValue(openingRecord as never);
    await expect(
      saveOpeningBalance({
        partyType: 'SUPPLIER',
        partyId: supplier.id,
        kind: 'DEBT',
        amount: 100,
        asOfDate: '2026-01-01',
        note: '',
      }),
    ).rejects.toThrow('već postoji');
    vi.mocked(prisma.openingBalance.findUnique).mockResolvedValue(openingRecord as never);
    vi.mocked(prisma.financeTransaction.count).mockResolvedValue(1);
    await expect(confirmOpeningBalance(openingRecord.id)).rejects.toThrow('već postoje');
    expect(prisma.openingBalance.update).not.toHaveBeenCalled();
  });

  it('creates a separately classified credit, not a new bank payment', async () => {
    vi.mocked(prisma.openingBalance.findUnique).mockResolvedValue({
      ...openingRecord,
      kind: 'CREDIT',
    } as never);
    vi.mocked(prisma.financeTransaction.count).mockResolvedValue(0);
    vi.mocked(prisma.companyExpense.count).mockResolvedValue(0);
    await confirmOpeningBalance(openingRecord.id);
    expect(rows[0]).toMatchObject({
      sourceType: 'OPENING_BALANCE',
      sourceId: openingRecord.id,
      amount: 100,
    });
    expect(prisma.openingBalance.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'CONFIRMED' }) }),
    );
  });

  it('rejects an opening balance overlapping old fuel or maintenance costs', async () => {
    vi.mocked(prisma.openingBalance.findUnique).mockResolvedValue(openingRecord as never);
    vi.mocked(prisma.financeTransaction.count).mockResolvedValue(0);
    vi.mocked(prisma.companyExpense.count).mockResolvedValue(0);
    for (const [fuel, maintenance] of [
      [1, 0],
      [0, 1],
    ]) {
      vi.mocked(prisma.fuelLog.count).mockResolvedValue(fuel!);
      vi.mocked(prisma.vehicleMaintenance.count).mockResolvedValue(maintenance!);
      await expect(confirmOpeningBalance(openingRecord.id)).rejects.toThrow('već postoje');
    }
    expect(prisma.openingBalance.update).not.toHaveBeenCalled();
  });

  it('includes confirmed initial debt in automatic oldest-first allocation', async () => {
    const opening = { ...openingRecord, status: 'CONFIRMED', supplier };
    vi.mocked(prisma.openingBalance.findMany).mockResolvedValue([opening] as never);
    vi.mocked(prisma.openingBalance.findUnique).mockResolvedValue(opening as never);
    const preview = await previewBankStatementXml({
      xml: xml({ amount: 150 }),
      rememberMatchedAccounts: false,
    });
    expect(preview.rows[0]!.allocations.map((row) => [row.targetType, row.amount])).toEqual([
      ['OPENING_BALANCE', 100],
      ['COMPANY_EXPENSE', 50],
    ]);
  });

  it('blocks reversal of an allocated initial balance and preserves reversal history', async () => {
    vi.mocked(prisma.openingBalance.findUnique).mockResolvedValue({
      ...openingRecord,
      status: 'CONFIRMED',
    } as never);
    vi.mocked(prisma.financeTransaction.findMany).mockResolvedValue([]);
    vi.mocked(prisma.paymentAllocation.count).mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    await expect(reverseOpeningBalance(openingRecord.id, 'Pogrešan iznos')).rejects.toThrow(
      'Prvo poništite',
    );
    await reverseOpeningBalance(openingRecord.id, 'Pogrešan iznos');
    expect(prisma.openingBalance.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'REVERSED',
          activeKey: null,
          reversalReason: 'Pogrešan iznos',
        }),
      }),
    );
    vi.mocked(prisma.openingBalance.findMany).mockResolvedValue([
      { ...openingRecord, status: 'REVERSED', reversalReason: 'Pogrešan iznos' },
    ] as never);
    const entries = await openingLedgerEntries({ partyType: 'SUPPLIER', partyId: supplier.id });
    expect(entries).toHaveLength(2);
    expect(entries.reduce((sum, row) => sum + row.debit - row.credit, 0)).toBe(0);
  });
});

describe('EUR invoices and payments', () => {
  const eurTrip = {
    ...trip,
    id: 'trip-eur',
    invoiceCurrency: 'EUR',
    invoiceExchangeRate: 117.4007,
    invoiceCurrencyGrossAmount: 2_143,
    invoiceGrossAmount: 251_589.7,
    price: 251_589.7,
  };

  const createEurPayment = async (currencyAmount: number, exchangeRate: number) =>
    createTransaction({
      type: 'INCOME',
      category: 'CONTRACT',
      amount: 1,
      occurredAt: '2026-10-10',
      paymentMethod: 'ACCOUNT',
      note: null,
      supplier: null,
      partner: partner.companyName,
      partnerId: partner.id,
      route: null,
      vehicleId: null,
      driverId: null,
      contractId: null,
      isAdvance: false,
      currency: 'EUR',
      currencyAmount,
      exchangeRate,
    });

  beforeEach(() => {
    vi.mocked(prisma.trip.findMany).mockResolvedValue([eurTrip] as never);
    vi.mocked(prisma.trip.findUnique).mockResolvedValue(eurTrip as never);
  });

  it('stores the dinar value of an EUR payment at the payment rate', async () => {
    const payment = await createEurPayment(2_143, 117.2);

    expect(payment).toMatchObject({
      currency: 'EUR',
      currencyAmount: 2_143,
      exchangeRate: 117.2,
      amount: 251_159.6,
      unallocatedCurrencyAmount: 2_143,
    });
  });

  it('closes the whole EUR invoice and records the exchange loss', async () => {
    const payment = await createEurPayment(2_143, 117.2);

    const result = await createPaymentAllocation(payment.id, {
      targetType: 'TRIP_INVOICE',
      targetId: eurTrip.id,
      amount: 1,
      currencyAmount: 2_143,
      note: null,
    });

    expect(result.allocation).toMatchObject({
      amount: 251_589.7,
      currencyAmount: 2_143,
      exchangeDifference: -430.1,
    });
    expect(result.transaction).toMatchObject({
      unallocatedAmount: 0,
      unallocatedCurrencyAmount: 0,
    });
  });

  it('rejects a dinar payment against an EUR invoice', async () => {
    await importBankStatementXml({
      xml: xml({ benefit: 'credit', reference: 'unmatched' }),
      rememberMatchedAccounts: false,
    });

    await expect(
      createPaymentAllocation(rows[0]!.id, {
        targetType: 'TRIP_INVOICE',
        targetId: eurTrip.id,
        amount: 100,
        note: null,
      }),
    ).rejects.toThrow('samo uplatom u EUR');
    expect(allocations).toHaveLength(0);
  });

  it('rejects covering more euros than the payment holds', async () => {
    const payment = await createEurPayment(1_000, 117.2);

    await expect(
      createPaymentAllocation(payment.id, {
        targetType: 'TRIP_INVOICE',
        targetId: eurTrip.id,
        amount: 1,
        currencyAmount: 1_500,
        note: null,
      }),
    ).rejects.toThrow('uplate u EUR');
  });
});

describe('bank statement currency guard', () => {
  it('refuses a statement that is not in dinars', async () => {
    const eurStatement = xml().replace('<statement>', '<statement><curdef>EUR</curdef>');

    await expect(
      importBankStatementXml({ xml: eurStatement, rememberMatchedAccounts: false }),
    ).rejects.toThrow('valuti EUR');
    expect(rows).toHaveLength(0);
  });

  it('accepts a statement that states RSD', async () => {
    const rsdStatement = xml().replace('<statement>', '<statement><curdef>RSD</curdef>');

    await expect(
      importBankStatementXml({ xml: rsdStatement, rememberMatchedAccounts: false }),
    ).resolves.toMatchObject({ imported: 1 });
  });
});

describe('VAT returns', () => {
  const payableReturn = {
    id: 'vat-2026-09',
    year: 2026,
    month: 9,
    kind: 'PAYABLE',
    amount: 120_000,
    documentNumber: 'PP-09',
    filedAt: new Date('2026-10-15'),
    note: null,
    createdAt: date,
    updatedAt: date,
  };

  const createVatPayment = async (type: 'INCOME' | 'EXPENSE', category: 'VAT' | 'OTHER' = 'VAT') =>
    createTransaction({
      type,
      category,
      amount: 120_000,
      occurredAt: '2026-10-15',
      paymentMethod: 'ACCOUNT',
      note: null,
      supplier: null,
      partner: null,
      partnerId: null,
      route: null,
      vehicleId: null,
      driverId: null,
      contractId: null,
      isAdvance: false,
      currency: 'RSD',
      currencyAmount: null,
      exchangeRate: null,
    });

  beforeEach(() => {
    vi.mocked(prisma.vatReturn.findUnique).mockResolvedValue(payableReturn as never);
  });

  it('settles a VAT payment against the payable return', async () => {
    const payment = await createVatPayment('EXPENSE');

    const result = await createPaymentAllocation(payment.id, {
      targetType: 'VAT_RETURN',
      targetId: payableReturn.id,
      amount: 120_000,
      note: null,
    });

    expect(result.allocation).toMatchObject({ targetType: 'VAT_RETURN', amount: 120_000 });
    expect(result.transaction.unallocatedAmount).toBe(0);
  });

  it('does not let a VAT refund close a payable return', async () => {
    const refund = await createVatPayment('INCOME');

    await expect(
      createPaymentAllocation(refund.id, {
        targetType: 'VAT_RETURN',
        targetId: payableReturn.id,
        amount: 100,
        note: null,
      }),
    ).rejects.toThrow('rashodom');
  });

  it('keeps VAT and ordinary payments apart', async () => {
    const vatPayment = await createVatPayment('EXPENSE');
    const ordinary = await createVatPayment('EXPENSE', 'OTHER');

    await expect(
      createPaymentAllocation(vatPayment.id, {
        targetType: 'COMPANY_EXPENSE',
        targetId: expense.id,
        amount: 100,
        note: null,
      }),
    ).rejects.toThrow('samo sa PDV prijavom');
    await expect(
      createPaymentAllocation(ordinary.id, {
        targetType: 'VAT_RETURN',
        targetId: payableReturn.id,
        amount: 100,
        note: null,
      }),
    ).rejects.toThrow('kategorije PDV');
    expect(allocations).toHaveLength(0);
  });

  it('shows the filed return and its open amount on the VAT report month', async () => {
    vi.mocked(prisma.companyExpense.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.trip.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.vatReturn.findMany).mockResolvedValue([payableReturn] as never);
    allocations.push({
      id: 'allocation-vat',
      transactionId: 'payment-x',
      targetType: 'VAT_RETURN' as never,
      targetId: payableReturn.id,
      amount: 20_000,
      currencyAmount: null,
      exchangeDifference: null,
      note: null,
      createdAt: date,
      updatedAt: date,
    });

    const report = await getVatReport({ from: '2026-09-01', to: '2026-09-30' });

    expect(report.monthly[0]?.vatReturn).toMatchObject({
      kind: 'PAYABLE',
      amount: 120_000,
      settledAmount: 20_000,
      openAmount: 100_000,
      filedAt: '2026-10-15',
    });
  });
});

describe('supplier advance safeguards', () => {
  it('lists only manual supplier advances', async () => {
    vi.mocked(prisma.financeTransaction.findMany).mockResolvedValue([]);

    expect(await listUnsettledAdvances({ supplier: undefined })).toEqual({ groups: [] });
    expect(prisma.financeTransaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          advanceType: 'SUPPLIER_ADVANCE',
          status: 'OPEN',
          supplier: { not: null },
        },
      }),
    );
  });

  it('refuses a driver advance even if it reaches the supplier settlement service', async () => {
    vi.mocked(prisma.financeTransaction.findMany).mockResolvedValue([
      {
        sourceType: 'TRIP_DRIVER_ADVANCE',
        isAdvance: true,
        advanceType: 'DRIVER_ADVANCE',
        supplier: 'OMV',
      },
    ] as never);

    await expect(
      settleAdvances({
        supplier: 'OMV',
        occurredAt: '2026-10-31',
        paymentMethod: 'ACCOUNT',
        advanceIds: ['driver-advance'],
        amount: undefined,
        note: null,
        from: undefined,
        to: undefined,
      }),
    ).rejects.toThrow('Vozačke akontacije');
    expect(prisma.financeTransaction.create).not.toHaveBeenCalled();
  });
});

describe('open items totals', () => {
  it('counts every open bill, not only the first 100', async () => {
    const bills = Array.from({ length: 150 }, (_, index) => ({
      ...expense,
      id: `bill-${index}`,
      createdAt: date,
    }));
    vi.mocked(prisma.companyExpense.findMany).mockResolvedValue(bills as never);
    vi.mocked(prisma.trip.findMany).mockResolvedValue([] as never);

    const totals = await getOpenItemsTotals();

    expect(totals.payables).toEqual({ total: 15_000, count: 150 });
    expect(totals.receivables).toEqual({ total: 0, count: 0 });
  });
});

describe('documents missing a supply date', () => {
  it('lists bills and invoices without one, a series invoice only once', async () => {
    vi.mocked(prisma.companyExpense.findMany).mockResolvedValue([
      { ...expense, supplyDate: null, description: 'Gorivo', createdAt: date },
    ] as never);
    vi.mocked(prisma.trip.findMany).mockResolvedValue([
      { ...trip, id: 'single', origin: 'NS', destination: 'BG' },
      { ...trip, id: 'day-1', invoiceGroupId: 'series:a:2026-09', invoiceGrossAmount: 50 },
      { ...trip, id: 'day-2', invoiceGroupId: 'series:a:2026-09', invoiceGrossAmount: 70 },
    ] as never);

    const result = await getMissingSupplyDates();

    expect(result.expenses).toEqual([
      expect.objectContaining({ id: expense.id, issuedAt: '2026-10-01', description: 'Gorivo' }),
    ]);
    expect(result.invoices).toEqual([
      expect.objectContaining({ tripId: 'single', route: 'NS – BG', isSeriesInvoice: false }),
      expect.objectContaining({ tripId: 'day-1', amount: 120, isSeriesInvoice: true }),
    ]);
  });
});
