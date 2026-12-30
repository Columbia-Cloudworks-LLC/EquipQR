import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UNASSIGNED_TEAM_ID } from '@/contexts/selected-team-context';
import { applySelectedTeamFilter } from '@/features/dashboard/utils/dashboardTeamScope';
import { getTeamBasedDashboardStats } from '@/features/teams/services/teamBasedDashboardService';

type DashboardQueryChain = {
  select: ReturnType<typeof vi.fn>;
  eq: ReturnType<typeof vi.fn>;
  in: ReturnType<typeof vi.fn>;
  is: ReturnType<typeof vi.fn>;
  or: ReturnType<typeof vi.fn>;
  not: ReturnType<typeof vi.fn>;
  then: Promise<{ data: unknown; error: null }>['then'];
};

function createQueryChain(resolved: { data: unknown; error: null; count?: number | null }): DashboardQueryChain {
  const chain: DashboardQueryChain = {
    select: vi.fn(),
    eq: vi.fn(),
    in: vi.fn(),
    is: vi.fn(),
    or: vi.fn().mockReturnThis(),
    not: vi.fn(),
    then(onFulfilled, onRejected) {
      const count = Array.isArray(resolved.data) ? resolved.data.length : null;
      return Promise.resolve({ count, ...resolved }).then(onFulfilled, onRejected);
    },
  };
  chain.select.mockReturnValue(chain);
  chain.eq.mockReturnValue(chain);
  chain.in.mockReturnValue(chain);
  chain.is.mockReturnValue(chain);
  chain.not.mockReturnValue(chain);
  return chain;
}

let responses: DashboardQueryChain[] = [];
let equipmentChain = createQueryChain({ data: [{ id: 'eq-1' }], error: null });
let workOrderChain = createQueryChain({ data: [{ status: 'submitted', due_date: null }], error: null });

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: vi.fn((table: string) => {
      if (table === 'equipment') return equipmentChain;
      if (table === 'work_orders') return responses.shift() ?? workOrderChain;
      throw new Error(`Unexpected table ${table}`);
    }),
  },
}));

describe('dashboard team scope (#1075)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    responses = [];
    equipmentChain = createQueryChain({ data: [{ id: 'eq-1' }], error: null });
    workOrderChain = createQueryChain({ data: [{ status: 'submitted', due_date: null }], error: null });
  });

  it.each(['equipment', 'work orders'])('rejects a missing %s count instead of trusting the first page', async kind => {
    const incomplete = createQueryChain({ data: [{ status: 'active' }], count: null, error: null });
    if (kind === 'equipment') equipmentChain = incomplete;
    else workOrderChain = incomplete;
    await expect(getTeamBasedDashboardStats('org-1', [], true)).rejects.toThrow('Missing dashboard count');
  });

  it('rejects a missing equipment status count after a capped first page', async () => {
    equipmentChain = createQueryChain({ data: [{ status: 'active' }], count: 1234, error: null });
    equipmentChain.eq.mockImplementation((field: string) => field === 'status'
      ? createQueryChain({ data: null, count: null, error: null }) : equipmentChain);
    await expect(getTeamBasedDashboardStats('org-1', [], true)).rejects.toThrow('Missing dashboard count');
  });

  it('counts a past time today but gives all-day work through tonight', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 3, 5, 12));
      const morning = new Date(2026, 3, 5, 8).toISOString();
      workOrderChain = createQueryChain({ data: [
        { status: 'submitted', due_date: morning, due_date_has_time: true },
        { status: 'submitted', due_date: morning, due_date_has_time: false },
      ], count: 2, error: null });
      expect((await getTeamBasedDashboardStats('org-1', [], true)).overdueWorkOrders).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('counts a complete response locally without additional requests', async () => {
    const rows = ['submitted', 'assigned', 'accepted', 'in_progress', 'on_hold', 'cancelled', 'completed']
      .map(status => ({ status, due_date: '2000-01-01T00:00:00Z' }));
    workOrderChain = createQueryChain({ data: rows, count: rows.length, error: null });
    const stats = await getTeamBasedDashboardStats('org-1', [], true);
    expect(stats).toMatchObject({
      totalWorkOrders: 7, openWorkOrders: 5, overdueWorkOrders: 5, completedWorkOrders: 1,
    });
    expect(workOrderChain.select).toHaveBeenCalledTimes(1);
    expect(workOrderChain.select).toHaveBeenCalledWith('status, due_date, due_date_has_time', { count: 'exact', head: false });
  });

  it('keeps archived machines out of exact counts when the equipment response is capped', async () => {
    equipmentChain = createQueryChain({ data: [{ status: 'active' }], count: 1234, error: null });
    const stats = await getTeamBasedDashboardStats('org-1', [], true);
    expect(stats.totalEquipment).toBe(1234);
    expect(equipmentChain.select).toHaveBeenCalledWith('status', { count: 'exact', head: true });
    expect(equipmentChain.is).toHaveBeenCalledWith('service_released_at', null);
  });

  it('counts work orders beyond a capped API response in the selected team', async () => {
    equipmentChain = createQueryChain({ data: [{ id: 'eq-1' }], error: null });
    const capped = Array.from({ length: 1000 }, () => ({ status: 'completed', due_date: null }));
    const open = createQueryChain({ data: null, count: 23, error: null });
    const overdue = createQueryChain({ data: null, count: 5, error: null });
    const completed = createQueryChain({ data: null, count: 1000, error: null });
    const calls = [createQueryChain({ data: capped, count: 1025, error: null }), open, overdue, completed];
    responses = [...calls];
    const stats = await getTeamBasedDashboardStats('org-1', [], true, 'team-a');
    expect(stats).toMatchObject({
      totalWorkOrders: 1025, openWorkOrders: 23, overdueWorkOrders: 5, completedWorkOrders: 1000,
    });
    for (const query of calls) {
      expect(query.eq).toHaveBeenCalledWith('organization_id', 'org-1');
      expect(query.eq).toHaveBeenCalledWith('equipment.team_id', 'team-a');
    }
    for (const query of [open, overdue, completed]) {
      expect(query.select).toHaveBeenCalledWith(expect.stringContaining('!inner(team_id)'), { count: 'exact', head: true });
    }
    for (const query of [open, overdue]) {
      expect(query.in).toHaveBeenCalledWith('status', ['submitted', 'accepted', 'assigned', 'in_progress', 'on_hold']);
    }
    expect(overdue.or).toHaveBeenCalledWith(expect.stringContaining('due_date_has_time.eq.true'));
    expect(completed.eq).toHaveBeenCalledWith('status', 'completed');
  });

  it('applySelectedTeamFilter scopes equipment queries to a team uuid', () => {
    const query = { eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis() };
    applySelectedTeamFilter(query, 'team-a');
    expect(query.eq).toHaveBeenCalledWith('team_id', 'team-a');
  });

  it('applySelectedTeamFilter scopes equipment queries to unassigned', () => {
    const query = { eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis() };
    applySelectedTeamFilter(query, UNASSIGNED_TEAM_ID);
    expect(query.is).toHaveBeenCalledWith('team_id', null);
  });

  it('getTeamBasedDashboardStats applies team filter for org admins', async () => {
    equipmentChain = createQueryChain({ data: [{ id: 'eq-1', status: 'active' }], error: null });

    await getTeamBasedDashboardStats('org-1', [], true, 'team-a');

    expect(equipmentChain.eq).toHaveBeenCalledWith('team_id', 'team-a');
  });

  it('getTeamBasedDashboardStats scopes All teams to memberships for non-admins (RT-19)', async () => {
    equipmentChain = createQueryChain({ data: [{ id: 'eq-cs', status: 'active' }], error: null });
    workOrderChain = createQueryChain({ data: [{ status: 'submitted', due_date: null }], error: null });

    await getTeamBasedDashboardStats('org-1', ['team-cs'], false, null);

    expect(workOrderChain.in).toHaveBeenCalledWith('equipment.team_id', ['team-cs']);
    expect(equipmentChain.in).toHaveBeenCalledWith('team_id', ['team-cs']);
  });
});
