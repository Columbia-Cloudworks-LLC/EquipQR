import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { OfflineQueueService } from '@/services/offlineQueueService';
import { PendingSyncBanner } from './PendingSyncBanner';

// Mock the offline queue context
const mockSyncNow = vi.fn().mockResolvedValue({ succeeded: 1, failed: 0, remaining: 0 });
const mockRetryFailed = vi.fn().mockResolvedValue({ succeeded: 1, failed: 0, remaining: 0 });
const mockClearQueue = vi.fn();

const queue = new OfflineQueueService('user', 'shop');
let mockContextValue = {
  queueServiceInstance: queue,
  queuedItems: queue.getAll(),
  pendingCount: 0,
  failedCount: 0,
  isOnline: true,
  isSyncing: false,
  enqueue: vi.fn(),
  syncNow: mockSyncNow,
  removeItem: vi.fn(),
  clearQueue: mockClearQueue,
  retryFailed: mockRetryFailed,
};

// Has its own tests; it needs auth and organization context this banner does not.
vi.mock('@/features/offline-queue/components/OfflineCopyStatus', () => ({
  OfflineCopyStatus: () => null,
}));

vi.mock('@/contexts/OfflineQueueContext', () => ({
  useOfflineQueue: () => mockContextValue,
}));

describe('PendingSyncBanner', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockContextValue = {
      queueServiceInstance: queue,
      queuedItems: queue.getAll(),
      pendingCount: 0,
      failedCount: 0,
      isOnline: true,
      isSyncing: false,
      enqueue: vi.fn(),
      syncNow: mockSyncNow,
      removeItem: vi.fn(),
      clearQueue: mockClearQueue,
      retryFailed: mockRetryFailed,
    };
  });

  it('renders nothing when online with no pending items', () => {
    const { container } = render(<PendingSyncBanner />);
    expect(container.innerHTML).toBe('');
  });

  it('shows offline indicator when offline with no items', () => {
    mockContextValue.isOnline = false;
    render(<PendingSyncBanner />);

    expect(screen.getByText(/you are currently offline/i)).toBeInTheDocument();
  });

  it('shows offline with queued items count', () => {
    mockContextValue.isOnline = false;
    mockContextValue.pendingCount = 3;
    render(<PendingSyncBanner />);

    expect(screen.getByText(/you are offline/i)).toBeInTheDocument();
    expect(screen.getByText(/3 items saved locally/i)).toBeInTheDocument();
  });

  it('shows online with pending items and Sync Now button', () => {
    mockContextValue.pendingCount = 2;
    render(<PendingSyncBanner />);

    expect(screen.getByText(/back online/i)).toBeInTheDocument();
    expect(screen.getByText(/2 items pending sync/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /sync now/i })).toBeInTheDocument();
  });

  it('calls syncNow when Sync Now button is clicked', async () => {
    mockContextValue.pendingCount = 1;
    render(<PendingSyncBanner />);

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /sync now/i }));

    expect(mockSyncNow).toHaveBeenCalledOnce();
  });

  it('shows syncing state with spinner', () => {
    mockContextValue.isSyncing = true;
    mockContextValue.pendingCount = 3;
    render(<PendingSyncBanner />);

    // Title "Syncing" and description both contain the word
    const matches = screen.getAllByText(/syncing/i);
    expect(matches.length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/3 offline item/i)).toBeInTheDocument();
  });

  it('offers a retry without a destructive dismissal', () => {
    mockContextValue.failedCount = 2;
    render(<PendingSyncBanner />);

    expect(screen.getByText(/sync issue/i)).toBeInTheDocument();
    expect(screen.getByText(/2 items failed to sync/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /dismiss/i })).not.toBeInTheDocument();
  });

  it('calls retryFailed when Retry is clicked', async () => {
    mockContextValue.failedCount = 1;
    render(<PendingSyncBanner />);

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /retry/i }));

    expect(mockRetryFailed).toHaveBeenCalledOnce();
  });

  it('preserves pending and failed work when the user handles a sync issue', async () => {
    mockContextValue.failedCount = 1;
    mockContextValue.pendingCount = 1;
    render(<PendingSyncBanner />);

    expect(screen.getByText(/1 more pending/)).toBeInTheDocument();
    const user = userEvent.setup();
    for (const action of screen.getAllByRole('button')) await user.click(action);
    expect(mockRetryFailed).toHaveBeenCalledOnce();
    expect(mockClearQueue).not.toHaveBeenCalled();
  });

  it.each([false, true])('confirms only the named failed status and protects a concurrent retry (%s)', async retrying => {
    const scope = { organizationId: 'shop', userId: 'user' };
    const failed = queue.enqueue({ ...scope, type: 'work_order_status',
      payload: { workOrderId: 'abcd1234-1234', newStatus: 'in_progress', serverUpdatedAt: 'v1' } });
    queue.updateStatus(failed.id, 'failed', 'Conflict');
    const pending = queue.enqueue({ ...scope, type: 'equipment_hours', payload: { equipmentId: 'lift', newHours: 2 } });
    mockContextValue.queuedItems = queue.getAll();
    mockContextValue.failedCount = 1;
    mockContextValue.pendingCount = 1;
    render(<PendingSyncBanner />);

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /review change/i }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('WO-ABCD1234');
    expect(screen.getByRole('alertdialog')).toHaveTextContent('In Progress');
    await user.click(screen.getByRole('button', { name: /keep change/i }));
    expect(queue.getCount()).toBe(2);

    await user.click(screen.getByRole('button', { name: /review change/i }));
    if (retrying) queue.retryFailedItems();
    await user.click(screen.getByRole('button', { name: /discard status change/i }));
    expect(queue.getAll().map(item => item.id)).toEqual(retrying ? [failed.id, pending.id] : [pending.id]);
    expect(mockClearQueue).not.toHaveBeenCalled();
  });

  it('shows singular text for 1 item', () => {
    mockContextValue.pendingCount = 1;
    render(<PendingSyncBanner />);

    expect(screen.getByText(/1 item pending sync/i)).toBeInTheDocument();
  });
});
