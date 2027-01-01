import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { useUpdateNotificationSettings } from './useNotificationSettings';

const { from, remove, eq } = vi.hoisted(() => {
  const eq = vi.fn().mockReturnThis();
  const remove = vi.fn(() => ({ eq, error: null }));
  return { from: vi.fn(() => ({ delete: remove })), remove, eq };
});
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from } }));
vi.mock('@/lib/authClaims', () => ({ getAuthClaims: async () => ({ sub: 'current-user' }) }));

it('restores only the selected team and shop for the signed-in user', async () => {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const { result } = renderHook(useUpdateNotificationSettings, {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await act(async () => {
    await result.current.mutateAsync({ organizationId: 'org', teamId: 'team', standard: true });
  });
  expect(from).toHaveBeenCalledWith('notification_settings');
  expect(remove).toHaveBeenCalledTimes(1);
  expect(eq.mock.calls).toEqual([['user_id', 'current-user'], ['organization_id', 'org'], ['team_id', 'team']]);
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['notification-settings'] });
});
