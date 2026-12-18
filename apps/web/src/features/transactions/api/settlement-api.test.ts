import { beforeEach, describe, expect, it, vi } from 'vitest';

const post = vi.hoisted(() => vi.fn());

vi.mock('@/lib/api-client', () => ({
  apiClient: { post },
  unwrap: (body: { data: unknown }) => body.data,
}));

import { reverseAllocations } from './settlement-api';

const ok = (allocationId: string) => ({ data: { success: true, data: { id: allocationId } } });

beforeEach(() => {
  post.mockReset();
});

describe('reverseAllocations', () => {
  it('undoes every ticked link of the payment with the same reason', async () => {
    post.mockImplementation(async (url: string) => ok(url));

    await reverseAllocations({ id: 'tx-1', allocationIds: ['a', 'b', 'c'], reason: 'Pogrešno' });

    expect(post.mock.calls.map(([url, body]) => [url, body])).toEqual([
      ['/transactions/tx-1/allocations/a/reverse', { reason: 'Pogrešno' }],
      ['/transactions/tx-1/allocations/b/reverse', { reason: 'Pogrešno' }],
      ['/transactions/tx-1/allocations/c/reverse', { reason: 'Pogrešno' }],
    ]);
  });

  it('stops at the first refusal and says how many were already undone', async () => {
    post
      .mockResolvedValueOnce(ok('a'))
      .mockRejectedValueOnce(new Error('Period je zaključan.'));

    await expect(
      reverseAllocations({ id: 'tx-1', allocationIds: ['a', 'b', 'c'], reason: 'Pogrešno' }),
    ).rejects.toThrow('Poništeno je 1 od 3 povezivanja.');
    expect(post).toHaveBeenCalledTimes(2);
  });
});
