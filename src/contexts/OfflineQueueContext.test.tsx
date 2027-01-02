import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/hooks/useAuth', () => ({
  useAuth: vi.fn(() => ({ user: { id: 'user-1' } })),
}));

vi.mock('@/hooks/useBrowserOnline', () => ({
  useBrowserOnline: vi.fn(() => false),
}));

vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));

// Stands in for a sync run that gets every queued item onto the server.
vi.mock('@/services/offlineQueueProcessor', () => ({
  OfflineQueueProcessor: class {
    constructor(private queue: { getAll: () => { id: string }[]; remove: (id: string) => void }) {}
    async processAll() {
      const items = this.queue.getAll();
      items.forEach((item) => this.queue.remove(item.id));
      return { succeeded: items.length, failed: 0, remaining: 0, conflicts: [] };
    }
  },
}));

import {
  OfflineQueueProviderForOrganization,
  useOfflineQueue,
} from './OfflineQueueContext';
import { OfflineQueueService } from '@/services/offlineQueueService';
import { OfflineQueueProcessor } from '@/services/offlineQueueProcessor';
import { toast } from 'sonner';
import { useBrowserOnline } from '@/hooks/useBrowserOnline';
import { SessionContext } from '@/contexts/SessionContext';

function PendingCount() {
  const { pendingCount, syncNow } = useOfflineQueue();
  return <><p>pending: {pendingCount}</p><button onClick={() => void syncNow()}>Sync now</button></>;
}

function renderForOrganization(organizationId: string | null, client = new QueryClient()) {
  return render(
    <QueryClientProvider client={client}>
      <OfflineQueueProviderForOrganization organizationId={organizationId}>
        <PendingCount />
      </OfflineQueueProviderForOrganization>
    </QueryClientProvider>,
  );
}

describe('OfflineQueueProviderForOrganization', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('runs the queue of the organization it is given, without an organization provider', () => {
    new OfflineQueueService('user-1', 'org-1').enqueue({
      type: 'equipment_scan',
      payload: { scanId: 'scan-1', equipmentId: 'eq-1', scannedAt: '2026-11-22T10:15:00.000Z' },
      organizationId: 'org-1',
      userId: 'user-1',
    });

    renderForOrganization('org-1');

    expect(screen.getByText('pending: 1')).toBeInTheDocument();
  });

  it('reports conflicts as needing review when other items synced', async () => {
    const result = vi.spyOn(OfflineQueueProcessor.prototype, 'processAll').mockResolvedValueOnce({
      succeeded: 1, remaining: 0, failed: 1, interrupted: false,
      conflicts: [{ type: 'status_conflict', workOrderId: 'wo', details: 'Work order changed.' }],
    });
    const warning = vi.spyOn(toast, 'warning');
    const success = vi.spyOn(toast, 'success');
    renderForOrganization('org-1');
    await act(async () => screen.getByText('Sync now').click());
    expect(success).toHaveBeenCalledWith('Synced 1 offline item');
    expect(warning).toHaveBeenCalledWith('Sync conflict needs review', { description: 'Work order changed.' });
    result.mockRestore();
    warning.mockRestore();
    success.mockRestore();
  });

  it('notices changes saved through another service instance (the scan page actions)', async () => {
    renderForOrganization('org-1');
    expect(screen.getByText('pending: 0')).toBeInTheDocument();

    act(() => {
      new OfflineQueueService('user-1', 'org-1').enqueue({
        type: 'equipment_hours',
        payload: { equipmentId: 'eq-1', newHours: 125 },
        organizationId: 'org-1',
        userId: 'user-1',
      });
    });

    await waitFor(() => expect(screen.getByText('pending: 1')).toBeInTheDocument());
  });

  it('waits for the sync lock and retries an interrupted item after the other tab closes', async () => {
    const queue = new OfflineQueueService('user-1', 'org-1');
    const item = queue.enqueue({
      type: 'equipment_hours',
      payload: { equipmentId: 'eq-1', newHours: 125 },
      organizationId: 'org-1',
      userId: 'user-1',
    });
    queue.updateStatus(item.id, 'processing');
    let busy = true;
    const request = vi.fn((_name: string, _options: object, run: (lock: object | null) => Promise<unknown>) =>
      run(busy ? null : {}));
    vi.useFakeTimers();
    vi.stubGlobal('navigator', { ...navigator, locks: { request } });
    vi.mocked(useBrowserOnline).mockReturnValue(true);
    const process = vi.spyOn(OfflineQueueProcessor.prototype, 'processAll');
    try {
      renderForOrganization('org-1');
      await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
      expect(process).not.toHaveBeenCalled();
      expect(queue.getAll()[0].status).toBe('processing');
      busy = false;
      await act(async () => { await vi.advanceTimersByTimeAsync(4999); });
      expect(process).not.toHaveBeenCalled();
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });
      expect(process).toHaveBeenCalledTimes(1);
      expect(queue.getCount()).toBe(0);
    } finally {
      process.mockRestore();
      vi.mocked(useBrowserOnline).mockReturnValue(false);
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('updates pending work and the saved equipment view after another tab syncs', async () => {
    const queue = new OfflineQueueService('user-1', 'org-1');
    queue.enqueue({
      type: 'equipment_hours',
      payload: { equipmentId: 'eq-1', newHours: 125 },
      organizationId: 'org-1',
      userId: 'user-1',
    });
    const key = 'equipqr_offline_queue_user-1_org-1';
    const value = localStorage.getItem(key);
    if (!value) throw new Error('Missing test queue');
    localStorage.removeItem(key);
    const client = new QueryClient();
    client.setQueryData(['equipment', 'org-1'], []);
    renderForOrganization('org-1', client);
    expect(screen.getByText('pending: 0')).toBeInTheDocument();

    // Storage events fire in the receiving tab without a local queue event.
    localStorage.setItem(key, value);
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: value }));
    await waitFor(() => expect(screen.getByText('pending: 1')).toBeInTheDocument());
    expect(client.getQueryState(['equipment', 'org-1'])?.isInvalidated).toBe(false);

    localStorage.removeItem(key);
    window.dispatchEvent(new StorageEvent('storage', { key, oldValue: value }));
    await waitFor(() => expect(screen.getByText('pending: 0')).toBeInTheDocument());
    expect(client.getQueryState(['equipment', 'org-1'])?.isInvalidated).toBe(true);
  });

  it('does not show another organization’s queue', () => {
    new OfflineQueueService('user-1', 'org-2').enqueue({
      type: 'equipment_hours',
      payload: { equipmentId: 'eq-9', newHours: 5 },
      organizationId: 'org-2',
      userId: 'user-1',
    });

    renderForOrganization('org-1');

    expect(screen.getByText('pending: 0')).toBeInTheDocument();
  });

  it('reloads the session after a team created offline syncs, so it shows in the team switcher', async () => {
    const refreshSession = vi.fn().mockResolvedValue(undefined);
    const session: React.ContextType<typeof SessionContext> = {
      sessionData: null,
      isLoading: false,
      error: null,
      getCurrentOrganization: () => null,
      switchOrganization: () => undefined,
      hasTeamRole: () => false,
      hasTeamAccess: () => false,
      canManageTeam: () => false,
      getUserTeamIds: () => [],
      refreshSession,
      clearSession: () => undefined,
    };
    const queue = new OfflineQueueService('user-1', 'org-1');
    const enqueueHours = () =>
      queue.enqueue({
        type: 'equipment_hours',
        payload: { equipmentId: 'eq-1', newHours: 125 },
        organizationId: 'org-1',
        userId: 'user-1',
      });
    enqueueHours();

    function SyncButton() {
      const { syncNow } = useOfflineQueue();
      return <button onClick={() => void syncNow()}>sync</button>;
    }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SessionContext.Provider value={session}>
          <OfflineQueueProviderForOrganization organizationId="org-1">
            <SyncButton />
            <PendingCount />
          </OfflineQueueProviderForOrganization>
        </SessionContext.Provider>
      </QueryClientProvider>,
    );

    // A sync with no team in it leaves the session alone.
    await act(async () => screen.getByText('sync').click());
    await waitFor(() => expect(screen.getByText('pending: 0')).toBeInTheDocument());
    expect(refreshSession).not.toHaveBeenCalled();

    act(() => {
      queue.enqueue({
        type: 'team_create',
        payload: { team: { id: 'team-1', name: 'Night crew', organization_id: 'org-1' }, creatorId: 'user-1' },
        organizationId: 'org-1',
        userId: 'user-1',
      });
    });
    await waitFor(() => expect(screen.getByText('pending: 1')).toBeInTheDocument());
    await act(async () => screen.getByText('sync').click());

    await waitFor(() => expect(refreshSession).toHaveBeenCalledWith(true));
  });
});
