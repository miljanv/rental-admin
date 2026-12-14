import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock, pingSefMock } = vi.hoisted(() => ({
  prismaMock: { organization: { findUniqueOrThrow: vi.fn(), update: vi.fn() } },
  pingSefMock: vi.fn(),
}));

vi.mock('../config/prisma', () => ({ prisma: prismaMock, prismaUnscoped: prismaMock }));
vi.mock('./audit.service', () => ({ recordAuditEvent: vi.fn() }));
vi.mock('./sef-client', () => ({ pingSef: pingSefMock }));

import { encryptSefApiKey } from '../utils/sef-api-key';
import { runWithTenant } from '../utils/tenant-context';
import { recordAuditEvent } from './audit.service';
import {
  deleteSefApiKey,
  getSefSettings,
  testSefConnection,
  updateSefSettings,
} from './sef.service';

const KEY = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';
const asFirm = <T>(work: () => Promise<T>): Promise<T> =>
  runWithTenant({ userId: 'usr_1', organizationId: 'org_1' }, work);

const record = (overrides: Record<string, unknown> = {}) => ({
  sefEnvironment: 'DEMO',
  sefApiKeyEncrypted: null,
  sefApiKeyUpdatedAt: null,
  sefBankAccount: null,
  sefPaymentDays: 15,
  sefInvoiceSeries: null,
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('getSefSettings', () => {
  it('never returns the key, only that it is saved and its last four characters', async () => {
    prismaMock.organization.findUniqueOrThrow.mockResolvedValue(
      record({
        sefApiKeyEncrypted: encryptSefApiKey(KEY, 'org_1'),
        sefApiKeyUpdatedAt: new Date('2026-12-11T10:00:00Z'),
      }),
    );

    const dto = await asFirm(getSefSettings);

    expect(dto).toEqual({
      environment: 'DEMO',
      apiKeyConfigured: true,
      apiKeyHint: '…3301',
      apiKeyUpdatedAt: '2026-12-11T10:00:00.000Z',
      bankAccount: null,
      paymentDays: 15,
      invoiceSeries: null,
    });
    expect(JSON.stringify(dto)).not.toContain(KEY);
  });
});

describe('updateSefSettings', () => {
  it('stores the key encrypted and audits without the key', async () => {
    prismaMock.organization.findUniqueOrThrow.mockResolvedValue(record());
    prismaMock.organization.update.mockImplementation(({ data }) =>
      Promise.resolve(record(data as Record<string, unknown>)),
    );

    const dto = await asFirm(() =>
      updateSefSettings({
        environment: 'PRODUCTION',
        apiKey: KEY,
        bankAccount: null,
        paymentDays: 15,
        invoiceSeries: null,
      }),
    );

    const data = prismaMock.organization.update.mock.calls[0]![0].data;
    expect(data.sefEnvironment).toBe('PRODUCTION');
    expect(data.sefApiKeyEncrypted).not.toContain(KEY);
    expect(dto.apiKeyHint).toBe('…3301');
    expect(JSON.stringify(vi.mocked(recordAuditEvent).mock.calls)).not.toContain(KEY);
    expect(vi.mocked(recordAuditEvent).mock.calls[0]![0].metadata).toEqual({
      environment: { from: 'DEMO', to: 'PRODUCTION' },
      keyReplaced: true,
    });
  });

  it('keeps the saved key when none is typed', async () => {
    prismaMock.organization.findUniqueOrThrow.mockResolvedValue(record());
    prismaMock.organization.update.mockResolvedValue(record());

    await asFirm(() =>
      updateSefSettings({
        environment: 'DEMO',
        apiKey: null,
        bankAccount: null,
        paymentDays: 15,
        invoiceSeries: null,
      }),
    );

    expect(prismaMock.organization.update.mock.calls[0]![0].data).toEqual({
      sefEnvironment: 'DEMO',
      sefBankAccount: null,
      sefPaymentDays: 15,
      sefInvoiceSeries: null,
    });
    expect(recordAuditEvent).not.toHaveBeenCalled();
  });
});

describe('deleteSefApiKey', () => {
  it('clears the key', async () => {
    prismaMock.organization.findUniqueOrThrow.mockResolvedValue(
      record({ sefApiKeyEncrypted: encryptSefApiKey(KEY, 'org_1') }),
    );
    prismaMock.organization.update.mockResolvedValue(record());

    const dto = await asFirm(deleteSefApiKey);

    expect(prismaMock.organization.update.mock.calls[0]![0].data).toEqual({
      sefApiKeyEncrypted: null,
      sefApiKeyUpdatedAt: null,
    });
    expect(dto.apiKeyConfigured).toBe(false);
  });
});

describe('testSefConnection', () => {
  it('asks for a key first when none is saved', async () => {
    prismaMock.organization.findUniqueOrThrow.mockResolvedValue(record());

    await expect(asFirm(testSefConnection)).rejects.toThrow(
      'Prvo unesite i sačuvajte SEF API ključ.',
    );
    expect(pingSefMock).not.toHaveBeenCalled();
  });

  it('calls SEF with the decrypted key and explains a rejected key', async () => {
    prismaMock.organization.findUniqueOrThrow.mockResolvedValue(
      record({ sefEnvironment: 'PRODUCTION', sefApiKeyEncrypted: encryptSefApiKey(KEY, 'org_1') }),
    );
    pingSefMock.mockResolvedValue({ kind: 'rejected', status: 401 });

    const result = await asFirm(testSefConnection);

    expect(pingSefMock).toHaveBeenCalledWith('PRODUCTION', KEY);
    expect(result.ok).toBe(false);
    expect(result.message).toContain('SEF je odbio ključ');
  });

  it('reports a working connection', async () => {
    prismaMock.organization.findUniqueOrThrow.mockResolvedValue(
      record({ sefApiKeyEncrypted: encryptSefApiKey(KEY, 'org_1') }),
    );
    pingSefMock.mockResolvedValue({ kind: 'ok' });

    expect((await asFirm(testSefConnection)).ok).toBe(true);
  });
});
