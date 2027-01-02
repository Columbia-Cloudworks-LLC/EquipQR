import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkOrderAcceptance } from './useWorkOrderAcceptance';

const mocks = vi.hoisted(() => ({
  select: vi.fn(), update: vi.fn(), eq: vi.fn(), is: vi.fn(), single: vi.fn(), maybeSingle: vi.fn(),
  success: vi.fn(), error: vi.fn(), queued: false, queueStatus: vi.fn(),
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: () => mocks } }));
vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrganization: { id: 'shop', memberCount: 1, userRole: 'owner', userStatus: 'active' } }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
vi.mock('@/contexts/OfflineQueueContext', () => ({ useOfflineQueueOptional: () => null }));
vi.mock('@/services/offlineAwareService', () => ({
  UNKNOWN_SERVER_VERSION: 'unknown',
  OfflineAwareWorkOrderService: class {
    shouldQueue() { return mocks.queued; }
    updateStatus = mocks.queueStatus;
  },
}));
vi.mock('./useWorkOrders', () => ({ workOrderKeys: {
  all: ['work-orders'], lists: () => ['work-orders', 'list'],
  detail: (org: string, id: string) => ['work-orders', 'detail', org, id],
} }));
vi.mock('sonner', () => ({ toast: { success: mocks.success, error: mocks.error } }));

const input = { organizationId: 'shop', workOrderId: 'order', serverUpdatedAt: 'seen', assigneeId: 'me' };

function renderMutation() {
  const client = new QueryClient();
  return renderHook(useWorkOrderAcceptance, {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  }).result;
}

describe('accepting a submitted order', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const fn of [mocks.select, mocks.update, mocks.eq, mocks.is]) fn.mockReturnThis();
    mocks.single.mockResolvedValue({ data: { member_count: 1 } });
    mocks.queued = false;
  });

  it('rejects a stale acceptance without announcing success', async () => {
    mocks.queueStatus.mockRejectedValueOnce(new Error('Work order already changed'));
    const result = renderMutation();
    await act(async () => {
      await expect(result.current.mutateAsync(input)).rejects.toThrow(/already changed/);
    });
    expect(mocks.queueStatus).toHaveBeenCalledWith('order', 'in_progress', 'seen', 'me', { expectedAssigneeId: null });
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.success).not.toHaveBeenCalled();
    expect(mocks.error).toHaveBeenCalledOnce();
  });

  it('stops when membership cannot be checked', async () => {
    mocks.single.mockResolvedValue({ error: new Error('offline') });
    const result = renderMutation();
    await act(async () => {
      await expect(result.current.mutateAsync(input)).rejects.toThrow('offline');
    });
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.queueStatus).not.toHaveBeenCalled();
  });

  it('leaves an accepted assignment unstarted when a new member has joined', async () => {
    mocks.single.mockResolvedValue({ data: { member_count: 2 } });
    mocks.queueStatus.mockResolvedValueOnce({ queuedOffline: false, data: { id: 'order', status: 'assigned' } });
    const result = renderMutation();
    await act(async () => { await result.current.mutateAsync(input); });
    expect(mocks.queueStatus).toHaveBeenCalledWith('order', 'assigned', 'seen', 'me', { expectedAssigneeId: null });
  });

  it('confirms the solo start once', async () => {
    mocks.queueStatus.mockResolvedValueOnce({ queuedOffline: false, data: { id: 'order', status: 'in_progress' } });
    const result = renderMutation();
    await act(async () => { await result.current.mutateAsync(input); });
    expect(mocks.queueStatus).toHaveBeenCalledWith('order', 'in_progress', 'seen', 'me', { expectedAssigneeId: null });
    expect(mocks.success).toHaveBeenCalledOnce();
  });

  it('queues with the last version and only reports the offline outcome', async () => {
    mocks.queued = true;
    const result = renderMutation();
    await act(async () => { await result.current.mutateAsync(input); });
    expect(mocks.queueStatus).toHaveBeenCalledWith('order', 'assigned', 'seen', 'me', { expectedAssigneeId: null });
    expect(mocks.success).toHaveBeenCalledOnce();
    expect(mocks.success).toHaveBeenCalledWith('Saved offline', {
      description: 'Acceptance is queued. You can start the work offline.',
    });
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
