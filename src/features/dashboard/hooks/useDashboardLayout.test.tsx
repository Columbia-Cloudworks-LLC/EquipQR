import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useDashboardLayout } from './useDashboardLayout';

const mocks = vi.hoisted(() => ({
  upsert: vi.fn().mockResolvedValue({ error: null }),
  read: vi.fn(),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'user' } }) }));
vi.mock('@/contexts/CookieConsentContext', () => ({ useWhenPreferenceStorageAllowed: vi.fn() }));
vi.mock('@/features/dashboard/registry/widgetRegistry', () => ({
  generateDefaultLayout: () => ({ activeWidgets: ['default'] }),
  WIDGET_REGISTRY: new Set(['default', 'custom']),
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => ({
      select() { return this; },
      eq() { return this; },
      maybeSingle: mocks.read,
      upsert: mocks.upsert,
    }),
  },
}));

function setup(activeWidgets: string[], reload = false, sharedClient?: QueryClient) {
  if (!reload) localStorage.clear();
  localStorage.setItem('equipqr:cookie-consent', 'accepted');
  mocks.read.mockResolvedValue({
    data: { active_widgets: activeWidgets, updated_at: '2025-12-01T00:00:00Z' },
    error: null,
  });
  const client = sharedClient ?? new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => useDashboardLayout('shop'), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
}

describe('dashboard layout persistence', () => {
  it.each([{ widgets: ['custom'] }, { widgets: [] }])('restores server choices on a new browser ($widgets)', async ({ widgets }) => {
    const { result } = setup(widgets);
    await waitFor(() => expect(result.current.activeWidgets).toEqual(widgets));
  });

  it('can retry a failed preferences read without overwriting the saved layout', async () => {
    mocks.read.mockResolvedValueOnce({ data: null, error: new Error('offline') });
    const { result } = setup(['custom', 'removed', 'custom']);
    await waitFor(() => expect(result.current.syncError).toBe(true));
    expect(mocks.upsert).not.toHaveBeenCalled();
    await act(async () => { await result.current.retrySync(); });
    await waitFor(() => expect(result.current.activeWidgets).toEqual(['custom']));
    expect(result.current.syncError).toBe(false);
  });

  it('retries a failed write using the current layout', async () => {
    mocks.upsert.mockClear().mockResolvedValueOnce({ error: new Error('offline') });
    const { result } = setup(['default']);
    await waitFor(() => expect(result.current.syncPending).toBe(false));
    act(() => result.current.updateWidgetOrder(['custom']));
    await waitFor(() => expect(result.current.retrySave).toBeDefined());
    act(() => result.current.retrySave?.());
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalledTimes(2));
    expect(mocks.upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({ organization_id: 'shop', active_widgets: ['custom'] }), expect.anything(),
    );
    expect(result.current.activeWidgets).toEqual(['custom']);
  });

  it('does not replace the newest draft with a late response from a previous save', async () => {
    let finishFirst!: (value: { error: null }) => void;
    mocks.upsert.mockClear()
      .mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }))
      .mockResolvedValueOnce({ error: new Error('offline') });
    const { result } = setup(['default']);
    await waitFor(() => expect(result.current.syncPending).toBe(false));
    act(() => result.current.updateWidgetOrder(['custom']));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalledOnce());
    act(() => result.current.updateWidgetOrder([]));
    mocks.read.mockResolvedValue({ data: { active_widgets: ['custom'], updated_at: '2099-01-01T00:00:00Z' }, error: null });
    await act(async () => { finishFirst({ error: null }); });
    await waitFor(() => expect(result.current.retrySave).toBeDefined());
    await act(async () => { await result.current.retrySync(); });
    expect(result.current.activeWidgets).toEqual([]);
    act(() => result.current.retrySave?.());
    await waitFor(() => expect(mocks.upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({ active_widgets: [] }), expect.anything(),
    ));
  });

  it('does not report an unfinished or successful first insert as a failed save after remount', async () => {
    const client = new QueryClient();
    let finish!: (value: { error: null }) => void;
    mocks.upsert.mockClear().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const first = setup(['default'], false, client);
    await waitFor(() => expect(first.result.current.syncPending).toBe(false));
    act(() => first.result.current.updateWidgetOrder(['custom']));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalledOnce());
    first.unmount();
    const second = setup(['default'], true, client);
    await waitFor(() => expect(second.result.current.activeWidgets).toEqual(['custom']));
    expect(second.result.current.retrySave).toBeUndefined();
    const saved = mocks.upsert.mock.calls[0][0];
    mocks.read.mockResolvedValue({ data: saved, error: null });
    await act(async () => { finish({ error: null }); });
    await waitFor(() => expect(client.isMutating()).toBe(0));
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(second.result.current.retrySave).toBeUndefined();
    expect(second.result.current.activeWidgets).toEqual(['custom']);
  });

  it('offers a retry when an in-flight first insert fails after remount', async () => {
    const client = new QueryClient();
    let finish!: (value: { error: Error }) => void;
    mocks.upsert.mockClear().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const first = setup(['default'], false, client);
    await waitFor(() => expect(first.result.current.syncPending).toBe(false));
    act(() => first.result.current.updateWidgetOrder(['custom']));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalledOnce());
    first.unmount();
    const second = setup(['default'], true, client);
    await waitFor(() => expect(second.result.current.activeWidgets).toEqual(['custom']));
    expect(second.result.current.retrySave).toBeUndefined();
    await act(async () => { finish({ error: new Error('offline') }); });
    await waitFor(() => expect(second.result.current.retrySave).toBeDefined());
    expect(second.result.current.activeWidgets).toEqual(['custom']);
  });

  it('keeps a failed write retryable after reloading the dashboard', async () => {
    mocks.upsert.mockClear().mockResolvedValueOnce({ error: new Error('offline') });
    const first = setup(['default']);
    await waitFor(() => expect(first.result.current.syncPending).toBe(false));
    act(() => first.result.current.updateWidgetOrder(['custom']));
    await waitFor(() => expect(first.result.current.retrySave).toBeDefined());
    first.unmount();

    const second = setup(['default'], true);
    await waitFor(() => expect(second.result.current.retrySave).toBeDefined());
    expect(second.result.current.activeWidgets).toEqual(['custom']);
    act(() => second.result.current.retrySave?.());
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(second.result.current.retrySave).toBeUndefined());
    second.unmount();
    const third = setup(['custom'], true);
    await waitFor(() => expect(third.result.current.syncPending).toBe(false));
    expect(third.result.current.retrySave).toBeUndefined();
  });

  it('still submits a save when the dashboard immediately unmounts', async () => {
    const { result, unmount } = setup(['default']);
    act(() => result.current.updateWidgetOrder(['custom']));
    unmount();
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: 'user', organization_id: 'shop', active_widgets: ['custom'] }),
      expect.anything(),
    ));
  });
});
