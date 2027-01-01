import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { isDashboardQuery } from '@/lib/queryKeys/dashboard';
import { workOrders } from '@/lib/queryKeys';
import { useWorkPlanningQueue } from './useWorkPlanningQueue';

const { query, from, state } = vi.hoisted(() => {
  const query = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), range: vi.fn(),
  };
  return {
    query, from: vi.fn(() => query),
    state: { online: true, role: 'owner', teamRole: 'manager', current: 'shop', id: 'dispatcher', loading: false },
  };
});

vi.mock('@/integrations/supabase/client', () => ({ supabase: { from } }));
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
  scheduled_for: null, in_shop: false, visit_passed: false, created_date: '2027-01-01T02:00:00Z', has_pm: false,
};

function fixture(page = 1) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const hook = renderHook(() => useWorkPlanningQueue(page), {
    wrapper: ({ children }: PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  return { ...hook, client };
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(state, { online: true, role: 'owner', teamRole: 'manager', current: 'shop', id: 'dispatcher', loading: false });
  query.range.mockResolvedValue({ data: [row], count: 6, error: null });
});

it('loads an exact total and deterministic later page for the whole shop', async () => {
  const { result } = fixture(2);
  await waitFor(() => expect(result.current.data).toEqual({ rows: [row], total: 6 }));
  expect(from).toHaveBeenCalledWith('work_orders_needing_planning');
  expect(query.select).toHaveBeenCalledWith(expect.any(String), { count: 'exact' });
  expect(query.eq).toHaveBeenCalledWith('organization_id', 'shop');
  expect(query.in).not.toHaveBeenCalled();
  expect(query.order.mock.calls).toEqual([['created_date', { ascending: true }], ['id', { ascending: true }]]);
  expect(query.range).toHaveBeenCalledWith(5, 9);
});

it('only includes current manager memberships and drops the visible rows on role loss', async () => {
  state.role = 'member';
  const { result, rerender } = fixture();
  await waitFor(() => expect(result.current.data?.total).toBe(6));
  expect(query.in).toHaveBeenCalledWith('team_id', ['east']);
  expect(result.current.managedTeamsOnly).toBe(true);
  state.teamRole = 'technician';
  rerender();
  expect(result.current.data).toBeUndefined();
  expect(result.current.isPending).toBe(false);
  result.current.refetch();
  expect(from).toHaveBeenCalledOnce();
});

it.each([{ online: false }, { current: 'different' }, { id: 'new' }, { loading: true }])(
  'clears the previous queue when the session changes %o', async patch => {
    const { result, rerender } = fixture();
    await waitFor(() => expect(result.current.data?.total).toBe(6));
    Object.assign(state, patch);
    rerender();
    expect(result.current.data).toBeUndefined();
    expect(result.current.isPending).toBe(false);
    expect(result.current.isError).toBe(false);
    expect(from).toHaveBeenCalledOnce();
  },
);

it('recovers the new total when the final row on a later page gets assigned or booked', async () => {
  query.range.mockResolvedValueOnce({ error: { code: 'PGRST103' } })
    .mockResolvedValueOnce({ data: [row], count: 1 });
  const { result } = fixture(2);
  await waitFor(() => expect(result.current.data).toEqual({ rows: [], total: 1 }));
  expect(query.range.mock.calls).toEqual([[5, 9], [0, 4]]);
});

it('does not mistake a failed count for zero, and can retry', async () => {
  query.range.mockResolvedValueOnce({ data: [], count: null });
  const { result } = fixture();
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(result.current.data).toBeUndefined();
  act(() => result.current.refetch());
  await waitFor(() => expect(result.current.data?.total).toBe(6));
});

it('joins the dashboard clock and refreshes with paged work after staff actions', async () => {
  const { result, client } = fixture();
  await waitFor(() => expect(result.current.data?.total).toBe(6));
  const [key] = client.getQueryCache().getAll();
  expect(isDashboardQuery(key.queryKey, 'shop')).toBe(true);
  expect(isDashboardQuery(key.queryKey, 'other')).toBe(false);
  expect(isDashboardQuery(workOrders.pagedList('shop'), 'shop')).toBe(false);
  query.range.mockResolvedValue({ data: [], count: 0 });
  await act(() => client.invalidateQueries({ queryKey: workOrders.pagedList('shop') }));
  await waitFor(() => expect(result.current.data).toEqual({ rows: [], total: 0 }));
});
