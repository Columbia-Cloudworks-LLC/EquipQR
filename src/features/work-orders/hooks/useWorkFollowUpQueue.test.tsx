import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { isDashboardQuery } from '@/lib/queryKeys/dashboard';
import { workOrders } from '@/lib/queryKeys';
import { useWorkFollowUpQueue } from './useWorkFollowUpQueue';

const { query, from, state, rpc } = vi.hoisted(() => {
  const query = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), range: vi.fn(),
  };
  return {
    query, rpc: vi.fn(), from: vi.fn(() => query),
    state: { online: true, role: 'owner', teamRole: 'manager', current: 'shop', id: 'dispatcher', loading: false },
  };
});

vi.mock('@/integrations/supabase/client', () => ({ supabase: { from, rpc } }));
vi.mock('@/hooks/useBrowserOnline', () => ({ useBrowserOnline: () => state.online }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: state.id } }) }));
vi.mock('@/hooks/useUnifiedPermissions', () => ({
  useUnifiedPermissions: () => ({
    context: {
      userId: 'dispatcher', organizationId: 'shop', userRole: state.role,
      teamMemberships: [
        { role: state.teamRole, teamId: 'east' }, { role: 'technician', teamId: 'west' },
        { role: 'manager', teamId: 'revoked' },
      ],
    },
  }),
}));
vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({
    currentOrganization: { id: state.current, userRole: state.role, userStatus: 'active' },
  }),
}));
vi.mock('@/features/teams/hooks/useTeamMembership', () => ({
  useTeamMembership: () => ({ getUserTeamIds: () => ['west', 'east'], isLoading: state.loading }),
}));

const row = {
  id: 'order', title: 'Oil leak', equipment_name: 'Loader', assignee_id: null,
  on_hold: true, progress_review: false, parts_state: 'waiting_for_part', needs_check: true, next_check_at: null, due_count: 4,
  since_at: '2027-01-01T02:00:00Z', since_estimated: false, has_pm: false, follow_up_key: 'order-v1',
};

function fixture(page = 1) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const hook = renderHook(() => useWorkFollowUpQueue(page), {
    wrapper: ({ children }: PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  return { ...hook, client };
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(state, { online: true, role: 'owner', teamRole: 'manager', current: 'shop', id: 'dispatcher', loading: false });
  rpc.mockResolvedValue({ data: true, error: null });
  query.range.mockResolvedValue({ data: [row], count: 6, error: null });
});

it('orders by the check time and id and reads the full due count with each page', async () => {
  const { result, client } = fixture(2);
  await waitFor(() => expect(result.current.data).toEqual({ rows: [row], total: 6, due: 4 }));
  expect(from).toHaveBeenCalledWith('work_orders_needing_follow_up');
  expect(query.eq).toHaveBeenCalledWith('organization_id', 'shop');
  expect(query.in).not.toHaveBeenCalled();
  expect(query.order.mock.calls).toEqual([['sort_at', { ascending: true }], ['id', { ascending: true }]]);
  expect(query.range).toHaveBeenCalledWith(5, 9);
  const [key] = client.getQueryCache().getAll();
  expect(isDashboardQuery(key.queryKey, 'shop')).toBe(true);
  expect(isDashboardQuery(key.queryKey, 'other')).toBe(false);
  query.range.mockResolvedValue({ data: [], count: 0 });
  await act(() => client.invalidateQueries({ queryKey: workOrders.pagedList('shop') }));
  await waitFor(() => expect(result.current.data).toEqual({ rows: [], total: 0, due: 0 }));
});

it('shows the person to call once for work needing both progress and parts checks', async () => {
  const job = {
    ...row, on_hold: false, progress_review: true, due_count: 1,
    assignee_id: 'tech', assignee: { name: 'Lee Martin' },
  };
  query.range.mockResolvedValueOnce({ data: [job], count: 1 });
  const { result } = fixture();
  await waitFor(() => expect(result.current.data?.total).toBe(1));
  expect(query.select).toHaveBeenCalledWith(expect.stringContaining(
    'assignee:profiles!work_orders_assignee_id_fkey(name)',
  ), { count: 'exact' });
  expect(result.current.data?.rows).toEqual([expect.objectContaining({
    progress_review: true, parts_state: 'waiting_for_part', assignee_name: 'Lee Martin',
  })]);
});

it('keeps returning holds if the app deploys before the new view column', async () => {
  query.range.mockResolvedValueOnce({ data: [{ ...row, progress_review: undefined, due_count: 1 }], count: 1 });
  const { result } = fixture();
  await waitFor(() => expect(result.current.data?.rows[0]).toMatchObject({ on_hold: true, progress_review: false }));
  expect(query.select).toHaveBeenCalledWith(expect.not.stringContaining('progress_review'), { count: 'exact' });
});

it('keeps a progress check when the technician profile is unavailable', async () => {
  const job = {
    ...row, on_hold: false, parts_state: null, progress_review: true,
    assignee_id: 'tech', assignee: null, due_count: 1,
  };
  query.range.mockResolvedValueOnce({ data: [job], count: 1 });
  const { result } = fixture();
  await waitFor(() => expect(result.current.data?.due).toBe(1));
  expect(result.current.data?.rows[0]).toMatchObject({ id: 'order', assignee_id: 'tech', progress_review: true });
});

it('only queries managed teams and blocks new edits after a change of role', async () => {
  state.role = 'member';
  const { result, rerender } = fixture();
  await waitFor(() => expect(result.current.data?.due).toBe(4));
  expect(query.in).toHaveBeenCalledWith('team_id', ['east']);
  state.teamRole = 'technician';
  rerender();
  expect(result.current.data).toBeUndefined();
  await expect(result.current.saveCheck(row, null)).rejects.toThrow();
  expect(rpc).not.toHaveBeenCalled();
});

it('saves a private next check against the reviewed version and clears it without a new alert', async () => {
  const { result } = fixture();
  await waitFor(() => expect(result.current.data?.total).toBe(6));
  const next = '2032-02-07T15:00:00Z';
  const changed = { ...row, next_check_at: next, needs_check: false, follow_up_key: 'order-v2', due_count: 3 };
  query.range.mockResolvedValue({ data: [changed], count: 6 });
  await act(() => result.current.saveCheck(row, next));
  expect(rpc).toHaveBeenCalledWith('set_work_order_follow_up', {
    p_organization_id: 'shop', p_work_order_id: 'order', p_follow_up_key: 'order-v1', p_next_check_at: next,
  });
  await waitFor(() => expect(result.current.data?.due).toBe(3));
  await act(() => result.current.saveCheck(changed, null));
  expect(rpc).toHaveBeenLastCalledWith('set_work_order_follow_up', expect.objectContaining({
    p_follow_up_key: 'order-v2', p_next_check_at: undefined,
  }));
  expect(rpc).toHaveBeenCalledTimes(2);
});

it('rejects a stale save and refreshes the row without retrying the write', async () => {
  const { result } = fixture();
  await waitFor(() => expect(result.current.data?.total).toBe(6));
  rpc.mockResolvedValue({ error: { code: '40001' } });
  query.range.mockResolvedValue({ data: [], count: 0 });
  await expect(result.current.saveCheck(row, null)).rejects.toMatchObject({ code: '40001' });
  await waitFor(() => expect(result.current.data?.total).toBe(0));
  expect(rpc).toHaveBeenCalledOnce();
});

it('reloads the count when the only job on the last page leaves the list', async () => {
  query.range.mockResolvedValueOnce({ error: { code: 'PGRST103' } })
    .mockResolvedValueOnce({ data: [{ ...row, due_count: 1 }], count: 1 });
  const { result } = fixture(2);
  await waitFor(() => expect(result.current.data).toEqual({ total: 1, rows: [], due: 1 }));
});

it('treats a missing due count as a failed load instead of clearing the reminder', async () => {
  query.range.mockResolvedValueOnce({ data: [{ ...row, due_count: null }], count: 1 });
  const { result } = fixture();
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(result.current.data).toBeUndefined();
});
