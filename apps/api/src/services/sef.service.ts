import type {
  SefConnectionTestDto,
  SefEnvironment,
  SefSettingsDto,
  SefSettingsWriteRequest,
} from '@rental-admin/shared';

import { prismaUnscoped } from '../config/prisma';
import { badRequest } from '../utils/app-error';
import { logger } from '../utils/logger';
import { decryptSefApiKey, encryptSefApiKey, sefApiKeyHint } from '../utils/sef-api-key';
import { requireOrganizationId } from '../utils/tenant-context';
import { recordAuditEvent } from './audit.service';
import { pingSef } from './sef-client';

const settingsSelect = {
  sefEnvironment: true,
  sefApiKeyEncrypted: true,
  sefApiKeyUpdatedAt: true,
  sefBankAccount: true,
  sefPaymentDays: true,
} as const;

interface SettingsRecord {
  sefEnvironment: SefEnvironment;
  sefApiKeyEncrypted: string | null;
  sefApiKeyUpdatedAt: Date | null;
  sefBankAccount: string | null;
  sefPaymentDays: number;
}

const loadSettings = (organizationId: string): Promise<SettingsRecord> =>
  prismaUnscoped.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: settingsSelect,
  });

const toSefSettingsDto = (record: SettingsRecord, organizationId: string): SefSettingsDto => {
  const apiKey = record.sefApiKeyEncrypted
    ? decryptSefApiKey(record.sefApiKeyEncrypted, organizationId)
    : null;

  return {
    environment: record.sefEnvironment,
    apiKeyConfigured: record.sefApiKeyEncrypted !== null,
    // A key that no longer decrypts (JWT_SECRET rotated) still counts as saved, without a hint.
    apiKeyHint: apiKey ? sefApiKeyHint(apiKey) : null,
    apiKeyUpdatedAt: record.sefApiKeyUpdatedAt?.toISOString() ?? null,
    bankAccount: record.sefBankAccount,
    paymentDays: record.sefPaymentDays,
  };
};

export const getSefSettings = async (): Promise<SefSettingsDto> => {
  const organizationId = requireOrganizationId();

  return toSefSettingsDto(await loadSettings(organizationId), organizationId);
};

/** Saves the environment and, when one is typed, a new key. The key is never logged or audited. */
export const updateSefSettings = async (
  input: SefSettingsWriteRequest,
): Promise<SefSettingsDto> => {
  const organizationId = requireOrganizationId();
  const before = await loadSettings(organizationId);

  const record = await prismaUnscoped.organization.update({
    where: { id: organizationId },
    data: {
      sefEnvironment: input.environment,
      sefBankAccount: input.bankAccount,
      sefPaymentDays: input.paymentDays,
      ...(input.apiKey
        ? {
            sefApiKeyEncrypted: encryptSefApiKey(input.apiKey, organizationId),
            sefApiKeyUpdatedAt: new Date(),
          }
        : {}),
    },
    select: settingsSelect,
  });

  const environmentChanged = before.sefEnvironment !== input.environment;
  const paymentChanged =
    before.sefBankAccount !== input.bankAccount || before.sefPaymentDays !== input.paymentDays;

  if (environmentChanged || paymentChanged || input.apiKey) {
    logger.info('SEF settings updated', {
      organizationId,
      environment: input.environment,
      keyReplaced: Boolean(input.apiKey),
    });
    await recordAuditEvent({
      action: 'SEF_SETTINGS_CHANGED',
      entityType: 'Organization',
      entityId: organizationId,
      metadata: {
        ...(environmentChanged
          ? { environment: { from: before.sefEnvironment, to: input.environment } }
          : {}),
        ...(input.apiKey ? { keyReplaced: true } : {}),
        ...(paymentChanged
          ? { bankAccount: input.bankAccount, paymentDays: input.paymentDays }
          : {}),
      },
    });
  }

  return toSefSettingsDto(record, organizationId);
};

export const deleteSefApiKey = async (): Promise<SefSettingsDto> => {
  const organizationId = requireOrganizationId();
  const before = await loadSettings(organizationId);

  const record = await prismaUnscoped.organization.update({
    where: { id: organizationId },
    data: { sefApiKeyEncrypted: null, sefApiKeyUpdatedAt: null },
    select: settingsSelect,
  });

  if (before.sefApiKeyEncrypted) {
    logger.info('SEF API key removed', { organizationId });
    await recordAuditEvent({
      action: 'SEF_SETTINGS_CHANGED',
      entityType: 'Organization',
      entityId: organizationId,
      metadata: { keyRemoved: true },
    });
  }

  return toSefSettingsDto(record, organizationId);
};

/** The saved key in clear text, for calls to SEF. Throws a readable error when there is none. */
export const loadSefCredentials = async (): Promise<{
  environment: SefEnvironment;
  apiKey: string;
}> => {
  const { environment, apiKey, keyProblem } = await loadSefConfiguration();

  if (!apiKey) {
    throw badRequest(keyProblem ?? 'Prvo unesite i sačuvajte SEF API ključ.');
  }

  return { environment, apiKey };
};

export interface SefConfiguration {
  environment: SefEnvironment;
  /** Null when no key is saved or it no longer decrypts; `keyProblem` then says why. */
  apiKey: string | null;
  keyProblem: string | null;
  bankAccount: string | null;
  paymentDays: number;
}

/** Everything a SEF invoice needs from the firm's settings, without throwing. */
export const loadSefConfiguration = async (): Promise<SefConfiguration> => {
  const organizationId = requireOrganizationId();
  const record = await loadSettings(organizationId);
  const apiKey = record.sefApiKeyEncrypted
    ? decryptSefApiKey(record.sefApiKeyEncrypted, organizationId)
    : null;

  return {
    environment: record.sefEnvironment,
    apiKey,
    keyProblem: !record.sefApiKeyEncrypted
      ? 'Prvo unesite i sačuvajte SEF API ključ.'
      : apiKey
        ? null
        : 'Sačuvani SEF API ključ više ne može da se pročita. Unesite ga ponovo u Podešavanja → SEF.',
    bankAccount: record.sefBankAccount,
    paymentDays: record.sefPaymentDays,
  };
};

const ENVIRONMENT_NAME: Record<SefEnvironment, string> = {
  DEMO: 'demo',
  PRODUCTION: 'produkcionom',
};

export const testSefConnection = async (): Promise<SefConnectionTestDto> => {
  const { environment, apiKey } = await loadSefCredentials();
  const result = await pingSef(environment, apiKey);
  const checkedAt = new Date().toISOString();

  logger.info('SEF connection tested', {
    organizationId: requireOrganizationId(),
    environment,
    result: result.kind,
  });

  switch (result.kind) {
    case 'ok':
      return {
        ok: true,
        message: `Veza sa SEF-om radi (${ENVIRONMENT_NAME[environment]} okruženje).`,
        checkedAt,
      };
    case 'rejected':
      return {
        ok: false,
        message: `SEF je odbio ključ. Proverite da li je ključ ispravan i da li je za ${ENVIRONMENT_NAME[environment]} okruženje.`,
        checkedAt,
      };
    case 'error':
      return {
        ok: false,
        message: `SEF je vratio grešku (${result.status}). Pokušajte ponovo kasnije.`,
        checkedAt,
      };
    case 'unreachable':
      return {
        ok: false,
        message: 'SEF trenutno nije dostupan. Pokušajte ponovo kasnije.',
        checkedAt,
      };
  }
};
