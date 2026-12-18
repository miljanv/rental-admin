import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: { sefInvoice: { findFirst: vi.fn() } },
}));

vi.mock('../config/prisma', () => ({ prisma: prismaMock, prismaUnscoped: prismaMock }));

import { assertNoActiveSefInvoice, assertTripInvoiceNotVoided } from './sef-invoice-lock';

beforeEach(() => {
  prismaMock.sefInvoice.findFirst.mockReset();
});

describe('assertNoActiveSefInvoice', () => {
  it('blocks a change while the invoice stands on SEF', async () => {
    prismaMock.sefInvoice.findFirst.mockResolvedValue({
      invoiceNumber: 'RC-2026-0007',
      status: 'SENT',
    });

    await expect(
      assertNoActiveSefInvoice({ tripIds: ['trip-1'], groupIds: ['group-1', null] }),
    ).rejects.toMatchObject({
      statusCode: 409,
      message:
        'Račun RC-2026-0007 je poslat na SEF (status: poslat). Pre izmene ga otkažite ili stornirajte na SEF-u.',
    });

    const where = prismaMock.sefInvoice.findFirst.mock.calls[0]![0].where;
    expect(where.OR).toEqual([
      { targetType: 'TRIP', targetId: { in: ['trip-1'] } },
      { targetType: 'TRIP_SERIES_MONTH', targetId: { in: ['group-1'] } },
    ]);
    expect(where.status.in).toContain('PENDING');
    expect(where.status.in).not.toContain('CANCELLED');
  });

  it('lets it through when nothing active is found, and skips the query with no targets', async () => {
    prismaMock.sefInvoice.findFirst.mockResolvedValue(null);

    await expect(assertNoActiveSefInvoice({ tripIds: ['trip-1'] })).resolves.toBeUndefined();
    await expect(assertNoActiveSefInvoice({ groupIds: [null] })).resolves.toBeUndefined();
    expect(prismaMock.sefInvoice.findFirst).toHaveBeenCalledTimes(1);
  });
});

describe('assertTripInvoiceNotVoided', () => {
  it('refuses a new invoice on a trip whose invoice was rejected or stornoed', () => {
    expect(() => assertTripInvoiceNotVoided({ invoiceVoidStatus: 'REJECTED' })).toThrow(
      'napravite novu vožnju',
    );
    expect(() => assertTripInvoiceNotVoided({ invoiceVoidStatus: null })).not.toThrow();
  });
});
