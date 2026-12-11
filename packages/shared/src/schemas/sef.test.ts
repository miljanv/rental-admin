import { describe, expect, it } from 'vitest';

import { sefSettingsWriteSchema } from './sef';

const KEY = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';

describe('sefSettingsWriteSchema', () => {
  it('accepts an environment with a GUID-style key and trims it', () => {
    expect(sefSettingsWriteSchema.parse({ environment: 'DEMO', apiKey: `  ${KEY} ` })).toEqual({
      environment: 'DEMO',
      apiKey: KEY,
      bankAccount: null,
      paymentDays: 15,
    });
  });

  it('treats a blank or missing key as "keep the saved one"', () => {
    expect(sefSettingsWriteSchema.parse({ environment: 'PRODUCTION', apiKey: '  ' }).apiKey).toBe(
      null,
    );
    expect(sefSettingsWriteSchema.parse({ environment: 'PRODUCTION' }).apiKey).toBe(null);
  });

  it('rejects a short key, odd characters and an unknown environment', () => {
    expect(sefSettingsWriteSchema.safeParse({ environment: 'DEMO', apiKey: 'abc' }).success).toBe(
      false,
    );
    expect(
      sefSettingsWriteSchema.safeParse({ environment: 'DEMO', apiKey: `${KEY}<script>` }).success,
    ).toBe(false);
    expect(sefSettingsWriteSchema.safeParse({ environment: 'TEST', apiKey: KEY }).success).toBe(
      false,
    );
  });
});

describe('SEF bank account and payment days', () => {
  it('normalizes a short account to the long form', () => {
    const parsed = sefSettingsWriteSchema.parse({
      environment: 'DEMO',
      bankAccount: ' 160-123456-78 ',
      paymentDays: '30',
    });

    expect(parsed.bankAccount).toBe('160-0000000123456-78');
    expect(parsed.paymentDays).toBe(30);
  });

  it('keeps the long form and rejects letters', () => {
    expect(
      sefSettingsWriteSchema.parse({ environment: 'DEMO', bankAccount: '160000000012345678' })
        .bankAccount,
    ).toBe('160-0000000123456-78');
    expect(
      sefSettingsWriteSchema.safeParse({ environment: 'DEMO', bankAccount: '160-ABC-78' }).success,
    ).toBe(false);
  });

  it('defaults the payment term to 15 days', () => {
    expect(sefSettingsWriteSchema.parse({ environment: 'DEMO' }).paymentDays).toBe(15);
  });
});
