import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

import { env } from '../config/env';

/**
 * A firm's SEF API key is stored AES-256-GCM encrypted, the same way driver links are: the key is
 * derived from JWT_SECRET and never stored, so a leaked database alone does not reveal SEF keys.
 * The organization id is bound in as associated data, so a ciphertext copied onto another firm's
 * row does not decrypt. Rotating JWT_SECRET makes saved keys unreadable; firms then re-enter them.
 */
const sefKey = (): Buffer =>
  Buffer.from(hkdfSync('sha256', env.JWT_SECRET, 'rental-admin', 'sef-api-key', 32));

export const encryptSefApiKey = (apiKey: string, organizationId: string): string => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', sefKey(), iv);
  cipher.setAAD(Buffer.from(organizationId, 'utf8'));
  const encrypted = Buffer.concat([cipher.update(apiKey, 'utf8'), cipher.final()]);

  return [iv, encrypted, cipher.getAuthTag()].map((part) => part.toString('base64url')).join('.');
};

/** Null when the value was encrypted with another secret, for another firm, or was tampered with. */
export const decryptSefApiKey = (value: string, organizationId: string): string | null => {
  const [iv, encrypted, tag] = value.split('.').map((part) => Buffer.from(part, 'base64url'));

  if (!iv || !encrypted || !tag) {
    return null;
  }

  try {
    const decipher = createDecipheriv('aes-256-gcm', sefKey(), iv);
    decipher.setAAD(Buffer.from(organizationId, 'utf8'));
    decipher.setAuthTag(tag);

    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
};

/** What the office sees of a saved key: its last four characters. */
export const sefApiKeyHint = (apiKey: string): string => `…${apiKey.slice(-4)}`;
