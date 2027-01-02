import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { useBatchAssignUnassignedWorkOrders } from './useBatchAssignUnassignedWorkOrders';

const mocks = vi.hoisted(() => ({
  eq: vi.fn(), is: vi.fn(), not: vi.fn(), ids: vi.fn(), update: vi.fn(), memberCount: 1, info: vi.fn(),
}));
vi.mock('@/lib/authClaims', () => ({ getAuthClaims: async () => ({ sub: 'me' }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: mocks.info } }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => table === 'organizations'
      ? { select() { return this; }, eq() { return this; }, single: async () => ({ data: { member_count: mocks.memberCount } }) }
      : { update: mocks.update, eq: mocks.eq, is: mocks.is, not: mocks.not, in: mocks.ids },
  },
}));

function setup() {
  const client = new QueryClient();
  for (const fn of [mocks.update, mocks.eq, mocks.is, mocks.not]) fn.mockReturnThis();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const hook = renderHook(useBatchAssignUnassignedWorkOrders, {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  return { ...hook, invalidate };
}

describe('Assign All to Me', () => {
  it('guards the write and reports the actual number changed when an order was already taken', async () => {
    mocks.memberCount = 1;
    mocks.ids.mockResolvedValueOnce({ count: 1, error: null });
    const { result, invalidate } = setup();
    await act(async () => {
      const count = await result.current.mutateAsync({ organizationId: 'org', ids: ['offered', 'taken'] });
      expect(count).toBe(1);
    });
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ assignee_id: 'me', status: 'assigned' }), { count: 'exact' });
    expect(mocks.eq).toHaveBeenCalledWith('organization_id', 'org');
    expect(mocks.eq).toHaveBeenCalledWith('status', 'submitted');
    expect(mocks.is).toHaveBeenCalledWith('assignee_id', null);
    expect(mocks.ids).toHaveBeenCalledWith('id', ['offered', 'taken']);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['team-based-work-orders', 'org'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['work-orders', 'detail', 'org'] });
    expect(mocks.info).toHaveBeenCalledWith(expect.stringContaining('1 of 2'));
  });

  it('refuses the write if a second member has joined', async () => {
    mocks.memberCount = 2;
    mocks.update.mockClear();
    const { result } = setup();
    await act(async () => {
      await expect(result.current.mutateAsync({ organizationId: 'org', ids: ['offered'] })).rejects.toThrow('single-user');
    });
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
