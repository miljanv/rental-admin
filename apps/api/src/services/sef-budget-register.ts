import type { SefEnvironment } from '@rental-admin/shared';

import { logger } from '../utils/logger';
import {
  fetchSefBudgetUsers,
  SefApiError,
  type SefBudgetUser,
  type SefConnection,
} from './sef-client';

/**
 * Public institutions (schools, municipalities…) registered on SEF, with their JBKJS. The list is
 * public and the same for every firm, so it is kept per SEF environment in memory: downloading it
 * takes about half a minute.
 */
const FRESH_MS = 24 * 60 * 60 * 1000;
/** After a failed download, wait before trying again instead of asking SEF on every preview. */
const RETRY_AFTER_FAILURE_MS = 5 * 60 * 1000;

interface Register {
  loadedAt: number;
  byTaxId: Map<string, SefBudgetUser[]>;
}

interface EnvironmentState {
  register: Register | null;
  loading: Promise<Register> | null;
  failedAt: number | null;
}

const states = new Map<SefEnvironment, EnvironmentState>();

const stateFor = (environment: SefEnvironment): EnvironmentState => {
  let state = states.get(environment);

  if (!state) {
    state = { register: null, loading: null, failedAt: null };
    states.set(environment, state);
  }

  return state;
};

const toRegister = (users: SefBudgetUser[]): Register => {
  const byTaxId = new Map<string, SefBudgetUser[]>();

  for (const user of users) {
    byTaxId.set(user.taxId, [...(byTaxId.get(user.taxId) ?? []), user]);
  }

  return { loadedAt: Date.now(), byTaxId };
};

/** Starts a download unless one is running, the list is fresh, or the last one just failed. */
const ensureLoading = (
  connection: SefConnection,
  fetchImpl: typeof fetch,
): Promise<Register> | null => {
  const state = stateFor(connection.environment);
  const now = Date.now();

  if (state.register && now - state.register.loadedAt < FRESH_MS) {
    return Promise.resolve(state.register);
  }

  if (state.loading) {
    return state.loading;
  }

  if (state.failedAt && now - state.failedAt < RETRY_AFTER_FAILURE_MS) {
    // A stale list is still better than none.
    return state.register ? Promise.resolve(state.register) : null;
  }

  const startedAt = now;
  state.loading = fetchSefBudgetUsers(connection, fetchImpl)
    .then((users) => {
      const register = toRegister(users);
      state.register = register;
      state.failedAt = null;
      logger.info('SEF budget user register loaded', {
        environment: connection.environment,
        count: users.length,
        ms: Date.now() - startedAt,
      });
      return register;
    })
    .catch((error: unknown) => {
      state.failedAt = Date.now();
      logger.warn('SEF budget user register failed', {
        environment: connection.environment,
        status: error instanceof SefApiError ? error.status : null,
      });
      throw error;
    })
    .finally(() => {
      state.loading = null;
    });
  // Nobody may be waiting when it fails; the failure is already logged.
  state.loading.catch(() => undefined);

  return state.loading;
};

export type JbkjsLookup =
  | { kind: 'FOUND'; jbkjs: string; name: string }
  | { kind: 'AMBIGUOUS'; options: SefBudgetUser[] }
  | { kind: 'NOT_FOUND' }
  /** Still downloading after `waitMs`: ask again shortly. */
  | { kind: 'LOADING' }
  | { kind: 'UNAVAILABLE' };

const LOADING = Symbol('loading');

/**
 * Finds a public institution's JBKJS by PIB (and matični broj, when several institutions share
 * one PIB). Waits at most `waitMs` for a download, so a request never outlives the client timeout.
 */
export const findJbkjs = async (
  connection: SefConnection,
  buyer: { taxId: string; registrationNumber: string | null },
  waitMs: number,
  fetchImpl: typeof fetch = fetch,
): Promise<JbkjsLookup> => {
  const loading = ensureLoading(connection, fetchImpl);

  if (!loading) {
    return { kind: 'UNAVAILABLE' };
  }

  let timer: NodeJS.Timeout | undefined;
  let register: Register | typeof LOADING;

  try {
    register = await Promise.race([
      loading,
      new Promise<typeof LOADING>((resolve) => {
        timer = setTimeout(() => resolve(LOADING), waitMs);
      }),
    ]);
  } catch {
    return { kind: 'UNAVAILABLE' };
  } finally {
    clearTimeout(timer);
  }

  if (register === LOADING) {
    return { kind: 'LOADING' };
  }

  const sameTaxId = register.byTaxId.get(buyer.taxId) ?? [];
  const sameCompany = buyer.registrationNumber
    ? sameTaxId.filter((user) => user.registrationNumber === buyer.registrationNumber)
    : [];
  const candidates = sameCompany.length > 0 ? sameCompany : sameTaxId;
  const [only] = candidates;

  if (!only) {
    return { kind: 'NOT_FOUND' };
  }

  return candidates.length === 1
    ? { kind: 'FOUND', jbkjs: only.jbkjs, name: only.name }
    : { kind: 'AMBIGUOUS', options: candidates };
};

/** For tests: forget every downloaded list. */
export const resetSefBudgetRegister = (): void => {
  states.clear();
};
