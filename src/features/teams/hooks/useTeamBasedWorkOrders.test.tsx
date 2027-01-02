import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createWorkOrderFixture } from '@/features/work-orders/utils/createWorkOrderFixture';
import { getTeamBasedWorkOrders } from '../services/teamBasedWorkOrderService';
import { useTeamBasedWorkOrders } from './useTeamBasedWorkOrders';

const { state, from } = vi.hoisted(() => ({
  state: { online: true, user: 'tech', role: 'technician' },
  from: vi.fn(),
}));

vi.mock('@/integrations/supabase/client', () => ({ supabase: { from } }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: state.user } }) }));
vi.mock('@/hooks/useBrowserOnline', () => ({ useBrowserOnline: () => state.online }));
vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrganization: { id: 'org-1', userRole: 'member', userStatus: 'active' } }),
}));
vi.mock('./useTeamMembership', () => ({
  useTeamMembership: () => ({
    getUserTeamIds: () => ['team'],
    teamMemberships: [{ team_id: 'team', role: state.role }],
    isLoading: false,
  }),
}));
vi.mock('@/services/imageUploadService', () => ({ batchResolveEquipmentDisplayImageUrls: async () => [] }));

const scheduled = { milestone: 'scheduled', scheduled_for: '2027-02-07T11:00:00Z', created_at: '2027-02-03T11:00:00Z' };
const row = { ...createWorkOrderFixture({ status: 'assigned', title: 'Replace line $59' }), plan: [scheduled] };

function result() {
  return {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), range: vi.fn(),
    data: [row], count: 1, error: null,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  Object.assign(state, { online: true, user: 'tech', role: 'technician' });
});

afterEach(() => { vi.useRealTimers(); });

it('keeps scoped parent pages intact, selects one latest visible plan per job and retains field redaction', async () => {
  const q = { ...result(), count: 3, data: [{ ...row, id: 'without', plan: [] }] };
  q.range.mockResolvedValueOnce({ data: [row], error: null })
    .mockResolvedValueOnce({ data: [{ ...row, id: 'older', plan: [{ ...scheduled, milestone: 'in_shop', scheduled_for: null }] }], error: null });
  from.mockReturnValue(q);
  const rows = await getTeamBasedWorkOrders('org-1', ['team'], false, { allPages: true });
  expect(from).toHaveBeenCalledExactlyOnceWith('work_orders');
  expect(q.select).toHaveBeenCalledWith(expect.stringContaining('plan:work_order_milestones('), { count: 'exact' });
  expect(q.eq).toHaveBeenCalledWith('organization_id', 'org-1');
  expect(q.eq).toHaveBeenCalledWith('scope.organization_id', 'org-1');
  expect(q.eq).toHaveBeenCalledWith('plan.organization_id', 'org-1');
  expect(q.in).toHaveBeenCalledWith('scope.team_id', ['team']);
  expect(q.in).toHaveBeenCalledWith('plan.milestone', ['scheduled', 'in_shop']);
  expect(q.order.mock.calls).toEqual([
    ['created_at', { referencedTable: 'plan', ascending: false }],
    ['id', { referencedTable: 'plan', ascending: false }],
    ['created_date', { ascending: false }], ['id'],
  ]);
  expect(q.limit).toHaveBeenCalledExactlyOnceWith(1, { referencedTable: 'plan' });
  expect(q.range.mock.calls).toEqual([[1, 2], [2, 2]]);
  expect(rows.map(r => r.visitPlan)).toEqual([
    undefined, { kind: 'scheduled', at: scheduled.scheduled_for }, { kind: 'in_shop', at: scheduled.created_at },
  ]);
  expect(rows[1].title).toBe('Replace line [price hidden]');
});

it('never fetches visits for a team outside the current memberships', async () => {
  expect(await getTeamBasedWorkOrders('org-1', ['team'], false, { allPages: true }, 'another-team')).toEqual([]);
  expect(from).not.toHaveBeenCalled();
});

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook((enabled: boolean) => useTeamBasedWorkOrders({}, { enabled }), { wrapper, initialProps: true });
}

it('picks up an office rebooking while open and stops polling off the calendar', async () => {
  vi.useFakeTimers();
  const second = '2027-02-10T17:30:00Z';
  from.mockReturnValueOnce(result()).mockReturnValue({
    ...result(), data: [{ ...row, plan: [{ ...scheduled, scheduled_for: second }] }],
  });
  const { result: read, rerender } = mount();
  await act(async () => { await vi.advanceTimersByTimeAsync(50); });
  expect(read.current.data?.[0].visitPlan?.at).toBe(scheduled.scheduled_for);
  await act(async () => { await vi.advanceTimersByTimeAsync(60_050); });
  expect(read.current.data?.[0].visitPlan?.at).toBe(second);
  rerender(false);
  await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
  expect(from).toHaveBeenCalledTimes(2);
});

it('does not reuse an appointment after the active account or team role changes', async () => {
  from.mockReturnValueOnce(result()).mockReturnValue({ ...result(), data: [{ ...row, plan: [] }] });
  const { result: read, rerender } = mount();
  await waitFor(() => expect(read.current.data?.[0].visitPlan?.at).toBe(scheduled.scheduled_for));
  state.role = 'viewer';
  rerender(true);
  expect(read.current.data).toBeUndefined();
  await waitFor(() => expect(read.current.isSuccess).toBe(true));
  expect(read.current.data?.[0].visitPlan).toBeUndefined();
  state.user = 'someone-else';
  rerender(true);
  expect(read.current.data).toBeUndefined();
  await waitFor(() => expect(read.current.isSuccess).toBe(true));
  expect(from).toHaveBeenCalledTimes(3);
});
