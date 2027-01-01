import { act, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { useOrganizationNotifications } from '@/hooks/useOrganizationNotifications';
import Notifications from './Notifications';

const { on, removeChannel, limit } = vi.hoisted(() => ({
  on: vi.fn(),
  removeChannel: vi.fn(),
  limit: vi.fn(),
}));

vi.mock('@/integrations/supabase/client', () => {
  const channel = { on: on.mockReturnThis(), subscribe: vi.fn().mockReturnThis() };
  return {
    supabase: {
      realtime: { setAuth: vi.fn() },
      channel: () => channel,
      removeChannel,
      from: () => ({
        select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(), limit,
      }),
    },
  };
});
vi.mock('@/lib/authClaims', () => ({ getAuthClaims: async () => ({ sub: 'user' }) }));
vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ organizationId: 'org' }) }));
vi.mock('@/hooks/useFormatTimestamp', () => ({ useFormatTimestamp: () => ({ formatDate: vi.fn(), formatTime: vi.fn() }) }));

function Bell() {
  const { unreadCount } = useOrganizationNotifications('org');
  return <span>Bell {unreadCount}</span>;
}

it('shares live updates with history and keeps the bell connected after leaving that page', async () => {
  let count = 0;
  limit.mockImplementation((size: number) => ({
    data: size === 100 ? Array.from({ length: count }, (_, id) => ({
      id: String(id), title: 'Service requested', message: 'Lift', type: 'work_order_submitted',
      data: { work_order_id: 'job' }, created_at: '2027-01-01T02:00:00Z', read: false,
    })) : [],
  }));
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const shell = (history: boolean) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Bell />
        {history && <Notifications />}
      </MemoryRouter>
    </QueryClientProvider>
  );
  const { rerender, unmount } = render(shell(true));
  await screen.findByText('No notifications found');
  await waitFor(() => expect(on).toHaveBeenCalledTimes(1));
  expect(on).toHaveBeenCalledWith('broadcast', { event: 'new_notification' }, expect.any(Function));
  const broadcast = on.mock.calls[0][2];
  count = 1;
  act(() => { broadcast({}); });
  await screen.findByText('1 unread');
  expect(screen.getByText('Bell 1')).toBeVisible();
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['work-orders', 'detail', 'org'] });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['request-updates', 'org'] });

  rerender(shell(false));
  expect(removeChannel).not.toHaveBeenCalled();
  count = 2;
  act(() => { broadcast({}); });
  expect(await screen.findByText('Bell 2')).toBeVisible();
  unmount();
  expect(removeChannel).toHaveBeenCalledTimes(1);
});
