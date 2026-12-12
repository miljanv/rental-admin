import type {
  AdvanceType,
  PaymentMethod,
  TransactionCategory,
  TransactionSourceType,
} from '@rental-admin/shared';

import type { TransactionClient } from '../config/prisma';
import { financeWrite } from '../utils/finance-write';
import { requireOrganizationId } from '../utils/tenant-context';
import { findSupplierIdByName } from './supplier.service';

const parseDate = (isoDate: string): Date => new Date(`${isoDate}T00:00:00.000Z`);

export type OperationalSourceType = Exclude<TransactionSourceType, 'MANUAL' | 'BANK_STATEMENT'>;

export interface OperationalPostingInput {
  sourceType: OperationalSourceType;
  sourceId: string;
  category: TransactionCategory;
  amount: number | null | undefined;
  paymentMethod: PaymentMethod | null | undefined;
  occurredAt: string;
  vehicleId?: string | null;
  driverId?: string | null;
  supplier?: string | null;
  partner?: string | null;
  route?: string | null;
  note?: string | null;
  /** Advances are balance-sheet movements, not final profit/loss expenses. */
  advanceType?: AdvanceType | null;
  /** When set, the source owns open/settled. Omitted calls leave a settled row untouched. */
  status?: 'OPEN' | 'SETTLED';
}

const postedFields = (
  amount: number | null | undefined,
  paymentMethod: PaymentMethod | null | undefined,
): { amount: number; paymentMethod: PaymentMethod } | null => {
  if (
    amount === null ||
    amount === undefined ||
    amount <= 0 ||
    paymentMethod === null ||
    paymentMethod === undefined
  ) {
    return null;
  }

  return { amount, paymentMethod };
};

const applyOperationalPosting = async (
  tx: TransactionClient,
  type: 'INCOME' | 'EXPENSE',
  input: OperationalPostingInput,
): Promise<void> => {
  const existing = await tx.financeTransaction.findFirst({
    where: { sourceType: input.sourceType, sourceId: input.sourceId },
    select: { id: true, status: true },
  });
  const posted = postedFields(input.amount, input.paymentMethod);

  if (!posted) {
    if (existing && existing.status !== 'SETTLED') {
      await tx.financeTransaction.delete({ where: { id: existing.id } });
    }
    return;
  }

  const advanceType = input.advanceType ?? null;
  const data = {
    type,
    category: input.category,
    amount: posted.amount,
    occurredAt: parseDate(input.occurredAt),
    paymentMethod: posted.paymentMethod,
    note: input.note ?? null,
    supplier: input.supplier ?? null,
    supplierId: await findSupplierIdByName(input.supplier),
    partner: input.partner ?? null,
    route: input.route ?? null,
    vehicleId: input.vehicleId ?? null,
    driverId: input.driverId ?? null,
    isAdvance: advanceType !== null,
    advanceType,
    status: input.status ?? 'OPEN',
    sourceType: input.sourceType,
    sourceId: input.sourceId,
  };

  if (existing) {
    if (existing.status === 'SETTLED' && input.status === undefined) return;
    await tx.financeTransaction.update({ where: { id: existing.id }, data });
    return;
  }

  await tx.financeTransaction.create({
    data: { ...data, organizationId: requireOrganizationId() },
  });
};

const postOperational = (
  type: 'INCOME' | 'EXPENSE',
  input: OperationalPostingInput,
  tx?: TransactionClient,
): Promise<void> =>
  tx
    ? applyOperationalPosting(tx, type, input)
    : financeWrite((client) => applyOperationalPosting(client, type, input));

export const postOperationalExpense = (
  input: OperationalPostingInput,
  tx?: TransactionClient,
): Promise<void> => postOperational('EXPENSE', input, tx);

export const postOperationalIncome = (
  input: OperationalPostingInput,
  tx?: TransactionClient,
): Promise<void> => postOperational('INCOME', input, tx);

export const deleteOperationalPosting = (
  sourceType: OperationalSourceType,
  sourceId: string,
  options?: { includeSettled?: boolean },
  tx?: TransactionClient,
): Promise<void> => {
  const remove = async (client: TransactionClient): Promise<void> => {
    await client.financeTransaction.deleteMany({
      where: {
        sourceType,
        sourceId,
        ...(options?.includeSettled ? {} : { status: { not: 'SETTLED' as const } }),
      },
    });
  };

  return tx ? remove(tx) : financeWrite(remove);
};
