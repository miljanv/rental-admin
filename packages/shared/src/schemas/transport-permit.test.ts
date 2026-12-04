import { describe, expect, it } from 'vitest';

import { listTransportPermitsQuerySchema, transportPermitWriteSchema } from './transport-permit';

describe('transportPermitWriteSchema', () => {
  it('nulls empty optional fields', () => {
    const parsed = transportPermitWriteSchema.parse({
      number: ' 123/26 ',
      country: '',
      assignedAt: '2026-01-15',
      returnedAt: '',
      note: '',
    });

    expect(parsed).toEqual({
      number: '123/26',
      country: null,
      assignedAt: '2026-01-15',
      returnedAt: null,
      note: null,
    });
    // The form sends parsed output; the API parses it again.
    expect(transportPermitWriteSchema.parse(parsed)).toEqual(parsed);
  });

  it('requires a number and rejects a return before assignment', () => {
    expect(
      transportPermitWriteSchema.safeParse({ number: '', assignedAt: '2026-01-15' }).success,
    ).toBe(false);
    expect(
      transportPermitWriteSchema.safeParse({
        number: '1',
        assignedAt: '2026-01-15',
        returnedAt: '2026-01-14',
      }).success,
    ).toBe(false);
  });
});

describe('listTransportPermitsQuerySchema', () => {
  it('defaults to the active scope', () => {
    expect(listTransportPermitsQuerySchema.parse({}).scope).toBe('active');
  });
});
