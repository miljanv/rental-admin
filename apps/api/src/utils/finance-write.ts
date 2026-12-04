import { prisma, type TransactionClient } from '../config/prisma';

const DEFAULT_TIMEOUT_MS = 30_000;

/**
 * Retry concurrent imports/allocations against a fresh, serializable snapshot.
 * `timeout` is per transaction. Statement import raises it: one payment can close many invoices,
 * and each allocation is several round trips, which adds up on a slow database link.
 */
export const financeWrite = async <T>(
  work: (tx: TransactionClient) => Promise<T>,
  options: { timeout?: number } = {},
): Promise<T> => {
  const timeout = options.timeout ?? DEFAULT_TIMEOUT_MS;
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await prisma.$transaction(work, {
        isolationLevel: 'Serializable',
        timeout,
        maxWait: 10_000,
      });
    } catch (error) {
      if (
        attempt >= 3 ||
        typeof error !== 'object' ||
        error === null ||
        !('code' in error) ||
        error.code !== 'P2034'
      )
        throw error;
    }
  }
};
