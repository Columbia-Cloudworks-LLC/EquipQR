import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { useOrganizationNotifications } from '@/hooks/useOrganizationNotifications';
import { useSubmittedRequests } from '@/features/work-orders/hooks/useSubmittedRequests';
import { useWorkOrderList } from '@/features/work-orders/hooks/useWorkOrderList';
import { getFilteredList, getSubmittedRequestCounts } from '@/features/work-orders/services/workOrderListService';
import Notifications from './Notifications';

vi.mock('@/features/work-orders/services/workOrderListService', () => ({
  getFilteredList: vi.fn(), getSubmittedRequestCounts: vi.fn(),
}));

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

it('refreshes an open review and its PM count on the same broadcast as the bell', async () => {
  on.mockClear();
  limit.mockReturnValue({ data: [] });
  const client = new QueryClient();
  const scope: Parameters<typeof useSubmittedRequests>[0] = {
    organization: {
      id: 'org', name: 'Shop', userStatus: 'active', userRole: 'owner', plan: 'free',
      memberCount: 3, maxMembers: 10, features: [], billingCycle: 'monthly', scanLocationCollectionEnabled: true,
    },
    user: { userId: 'user', organizationId: 'org', userRole: 'owner', teamMemberships: [] },
    selectedTeamId: 'service', userTeamIds: [],
  };
  const planning = ['work-orders', 'org', 'paged', 'planning', 'user', true, [], 1];
  client.setQueryData(planning, 1);
  const followUp = ['work-orders', 'org', 'paged', 'follow-up', 'user', true, [], 1];
  client.setQueryData(followUp, 1);
  const unrelated = [
    ['work-orders', 'org', 'paged', 'follow-up', 'other-user'],
    ['work-orders', 'other-shop', 'paged', 'follow-up', 'user'],
    ['work-orders', 'org', 'paged', 'planning', 'other-user'],
    ['work-orders', 'other-shop', 'paged', 'planning', 'user'],
    ['work-orders', 'org', 'paged', 'submitted-count', 'other-user'],
    ['work-orders', 'other-shop', 'paged', 'submitted-count', 'user'],
    ['work-orders', 'other-shop', 'paged', { contract: { submittedReview: true } }],
    ['work-orders', 'org', 'paged', { contract: { status: 'completed' } }],
  ];
  for (const key of unrelated) client.setQueryData(key, 1);

  let pm = 1;
  vi.mocked(getSubmittedRequestCounts).mockImplementation(async () => ({ total: pm, pm }));
  vi.mocked(getFilteredList).mockImplementation(async () => ({ count: pm, data: [] }));
  const { result } = renderHook(() => {
    useOrganizationNotifications('org');
    const { contract, summary } = useSubmittedRequests(scope, true);
    const review = useWorkOrderList(contract, { page: 1, pageSize: 12, sortField: 'created', sortDirection: 'asc' });
    return [summary?.counts?.pm, review.data?.count];
  }, { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  await waitFor(() => expect(result.current).toEqual([1, 1]));
  expect(on).toHaveBeenCalledOnce();
  const broadcast = on.mock.calls[0][2];
  pm = 2;
  act(() => { broadcast({ payload: { type: 'work_order_request' } }); });
  expect(client.getQueryState(planning)?.isInvalidated).toBe(true);
  expect(client.getQueryState(followUp)?.isInvalidated).toBe(true);
  client.setQueryData(followUp, 2);
  client.setQueryData(planning, 2);
  expect(getSubmittedRequestCounts).toHaveBeenCalledOnce();
  expect(getFilteredList).toHaveBeenCalledOnce();
  act(() => { broadcast({ payload: { type: 'work_order_submitted' } }); });
  await waitFor(() => expect(result.current).toEqual([2, 2]));
  expect(client.getQueryState(planning)?.isInvalidated).toBe(true);
  expect(client.getQueryState(followUp)?.isInvalidated).toBe(true);
  pm = 1;
  act(() => { broadcast({ payload: { type: 'work_order_accepted' } }); });
  await waitFor(() => expect(result.current).toEqual([1, 1]));
  expect(on).toHaveBeenCalledOnce();
  for (const key of unrelated) expect(client.getQueryState(key)?.isInvalidated).toBe(false);
});
