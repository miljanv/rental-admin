import { describe, expect, it } from 'vitest';

import { decryptSefApiKey, encryptSefApiKey, sefApiKeyHint } from './sef-api-key';

const KEY = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';

describe('SEF API key encryption', () => {
  it('round-trips for the same organization and never stores the key in clear text', () => {
    const encrypted = encryptSefApiKey(KEY, 'org-1');

    expect(encrypted).not.toContain(KEY);
    expect(decryptSefApiKey(encrypted, 'org-1')).toBe(KEY);
  });

  it('uses a fresh IV, so the same key encrypts differently each time', () => {
    expect(encryptSefApiKey(KEY, 'org-1')).not.toBe(encryptSefApiKey(KEY, 'org-1'));
  });

  it('does not decrypt for another organization or after tampering', () => {
    const encrypted = encryptSefApiKey(KEY, 'org-1');
    const [iv, body, tag] = encrypted.split('.');
    const tampered = [iv, `${body?.slice(0, -2)}AA`, tag].join('.');

    expect(decryptSefApiKey(encrypted, 'org-2')).toBeNull();
    expect(decryptSefApiKey(tampered, 'org-1')).toBeNull();
    expect(decryptSefApiKey('garbage', 'org-1')).toBeNull();
  });

  it('shows only the last four characters', () => {
    expect(sefApiKeyHint(KEY)).toBe('…3301');
  });
});
