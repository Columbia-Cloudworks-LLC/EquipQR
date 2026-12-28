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

function setup(activeWidgets: string[]) {
  localStorage.clear();
  localStorage.setItem('equipqr:cookie-consent', 'accepted');
  mocks.read.mockResolvedValue({
    data: { active_widgets: activeWidgets, updated_at: '2025-12-01T00:00:00Z' },
    error: null,
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => useDashboardLayout('shop'), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
}

describe('dashboard layout persistence', () => {
  it.each([{ widgets: ['custom'] }, { widgets: [] }])('restores server choices on a new browser ($widgets)', async ({ widgets }) => {
    const { result } = setup(widgets);
    await waitFor(() => expect(result.current.activeWidgets).toEqual(widgets));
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
