import { createElement, type ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveStatusAfterAssignment, useQuickWorkOrderAssignment } from '@/hooks/useQuickWorkOrderAssignment';
import { OfflineQueueService } from '@/services/offlineQueueService';

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'dispatcher' } }) }));
vi.mock('@/contexts/OfflineQueueContext', () => ({ useOfflineQueueOptional: () => null }));

describe('offline quick assignment', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  function renderAssignment() {
    vi.stubGlobal('navigator', { ...navigator, onLine: false });
    const client = new QueryClient();
    return renderHook(useQuickWorkOrderAssignment, {
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(QueryClientProvider, { client }, children),
    }).result;
  }

  const variables = {
    organizationId: 'shop', workOrderId: 'order', currentStatus: 'accepted' as const, assigneeId: 'tech',
  };

  it('queues the revision the dispatcher saw for the replay conflict check', async () => {
    const result = renderAssignment();
    const edit = { ...variables, serverUpdatedAt: '2026-12-30T12:00:00Z' };
    await act(async () => {
      expect(await result.current.mutateAsync(edit)).toMatchObject({ queuedOffline: true });
    });
    expect(new OfflineQueueService('dispatcher', 'shop').getAll()).toMatchObject([{
      type: 'work_order_status',
      payload: { workOrderId: 'order', newStatus: 'assigned', assigneeId: 'tech', serverUpdatedAt: edit.serverUpdatedAt },
    }]);
  });

  it('does not promise to sync an existing order without a revision', async () => {
    const result = renderAssignment();
    await act(async () => {
      await expect(result.current.mutateAsync({ ...variables, serverUpdatedAt: undefined })).rejects.toThrow(/refresh/i);
    });
    expect(new OfflineQueueService('dispatcher', 'shop').getAll()).toEqual([]);
  });

  it('allows a local draft whose server revision will come from its queued create', async () => {
    const result = renderAssignment();
    await act(async () => {
      expect(await result.current.mutateAsync({
        ...variables, workOrderId: 'offline-new', serverUpdatedAt: undefined,
      })).toMatchObject({ queuedOffline: true });
    });
  });
});

describe('resolveStatusAfterAssignment', () => {
  it('preserves in_progress when reassigning', () => {
    expect(resolveStatusAfterAssignment('in_progress', 'user-2')).toBe('in_progress');
  });

  it('preserves on_hold when reassigning', () => {
    expect(resolveStatusAfterAssignment('on_hold', 'user-2')).toBe('on_hold');
  });

  it('moves accepted to assigned when assigning', () => {
    expect(resolveStatusAfterAssignment('accepted', 'user-2')).toBe('assigned');
  });

  it('moves assigned to accepted when unassigning', () => {
    expect(resolveStatusAfterAssignment('assigned', null)).toBe('accepted');
  });

  it('moves in_progress to accepted when unassigning', () => {
    expect(resolveStatusAfterAssignment('in_progress', null)).toBe('accepted');
  });
});
