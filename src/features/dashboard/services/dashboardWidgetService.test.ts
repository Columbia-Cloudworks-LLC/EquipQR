import { describe, it, expect, vi, beforeEach } from 'vitest';
import { equipmentCreationTrend, fetchDashboardEquipment, fetchDashboardOrders, fetchPMComplianceData } from '@/features/dashboard/services/dashboardWidgetService';
import { UNASSIGNED_TEAM_ID } from '@/contexts/selected-team-context';
import { supabase } from '@/integrations/supabase/client';

function createQueryChain(resolved: { data: unknown; error: null }) {
  const chain: {
    select: ReturnType<typeof vi.fn>;
    eq: ReturnType<typeof vi.fn>;
    is: ReturnType<typeof vi.fn>;
    in: ReturnType<typeof vi.fn>;
    order: ReturnType<typeof vi.fn>;
    limit: ReturnType<typeof vi.fn>;
    or: ReturnType<typeof vi.fn>;
    not: ReturnType<typeof vi.fn>;
    gte: ReturnType<typeof vi.fn>;
    range: ReturnType<typeof vi.fn>;
    then: Promise<{ data: unknown; error: null }>['then'];
  } = {
    select: vi.fn(),
    eq: vi.fn(),
    is: vi.fn(),
    in: vi.fn(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    or: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValue(resolved),
    then(onFulfilled, onRejected) {
      return Promise.resolve(resolved).then(onFulfilled, onRejected);
    },
  };
  chain.select.mockReturnValue(chain);
  chain.eq.mockReturnValue(chain);
  chain.is.mockReturnValue(chain);
  chain.in.mockReturnValue(chain);
  return chain;
}

let equipmentChain = createQueryChain({ data: [{ status: 'active' }], error: null });

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: vi.fn(() => equipmentChain),
  },
}));

describe('fetchDashboardEquipment team scope (#1075)', () => {
  beforeEach(() => {
    equipmentChain = createQueryChain({ data: [{ status: 'active' }], error: null });
    vi.mocked(supabase.from).mockClear();
    vi.mocked(supabase.from).mockReturnValue(equipmentChain as never);
  });

  it('builds equipment history from current machines and compares additions separately', () => {
    const machines = ['2025-01-01', '2026-12-27', '2026-12-28', '2026-12-30']
      .map(created_at => ({ created_at }));
    expect(equipmentCreationTrend(machines, 2, Date.parse('2026-12-30T01:00:00Z'))).toEqual({
      sparkline: [3, 4], direction: 'down', delta: -50,
    });
  });

  it('distinguishes all-day and timed checklist deadlines today', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 2, 20, 12));
      const order = { due_date: new Date(2026, 2, 20, 0).toISOString(), status: 'in_progress' };
      equipmentChain.range.mockResolvedValueOnce({ data: [
        { id: 'all-day', status: 'pending', work_orders: { ...order, due_date_has_time: false } },
        { id: 'timed', status: 'pending', work_orders: { ...order, due_date_has_time: true } },
      ], error: null });
      const { overdueRows } = await fetchPMComplianceData('org-1', null, [], true);
      expect(overdueRows).toEqual([{ id: 'timed' }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('bounds recent work and scopes the open-order projection without image paths', async () => {
    await fetchDashboardOrders('org-1', null, [], true, false);
    expect(equipmentChain.limit).toHaveBeenCalledWith(6);
    await fetchDashboardOrders('org-1', 'east', ['east'], false, true);
    expect(equipmentChain.eq).toHaveBeenCalledWith('equipment.team_id', 'east');
    expect(equipmentChain.not).toHaveBeenCalledWith('status', 'in', '(completed,cancelled)');
    expect(equipmentChain.or).toHaveBeenCalledWith(expect.stringContaining('due_date.lt.'));
    expect(equipmentChain.order).toHaveBeenCalledWith('priority', { ascending: false });
    expect(equipmentChain.limit).toHaveBeenCalledTimes(3);
    expect(equipmentChain.range).not.toHaveBeenCalled();
    expect(equipmentChain.select.mock.calls[1][0]).not.toMatch(/image_url|avatar_url|estimated_hours|\*/);
  });

  it('applies personal and high priority constraints before taking bounded results', async () => {
    await fetchDashboardOrders('org-1', null, [], true, true, { field: 'created_by', userId: 'reader' });
    expect(equipmentChain.eq).toHaveBeenCalledWith('created_by', 'reader');
    await fetchDashboardOrders('org-1', null, [], true, true, 'high');
    expect(equipmentChain.eq).toHaveBeenCalledWith('priority', 'high');
    expect(equipmentChain.range).not.toHaveBeenCalled();
  });

  it.each(['998', '1000'])('restarts after an insertion or deletion moves the page boundary to %s', async id => {
    const full = { data: Array.from({ length: 1000 }, (_, i) => ({ id: String(i) })), error: null };
    const shifted = { data: [{ id }], error: null };
    equipmentChain.range.mockResolvedValueOnce(full).mockResolvedValueOnce(shifted)
      .mockResolvedValueOnce({ data: [{ id: 'current' }], error: null });
    expect(await fetchDashboardEquipment('org-1', null, [], true)).toEqual([{ id: 'current' }]);
    expect(equipmentChain.range).toHaveBeenLastCalledWith(0, 999);
    equipmentChain.range.mockResolvedValueOnce(full).mockResolvedValueOnce(shifted)
      .mockResolvedValueOnce(full).mockResolvedValueOnce(shifted);
    await expect(fetchDashboardEquipment('org-1', null, [], true)).rejects.toThrow(/changed during refresh/);
  });

  it('includes the 1,001st machine and rejects a failed second page', async () => {
    const full = { data: Array.from({ length: 1000 }, (_, i) => ({ id: String(i) })), error: null };
    equipmentChain.range.mockResolvedValueOnce(full).mockResolvedValueOnce({ data: [{ id: '999' }, { id: 'oldest' }], error: null });
    const machines = await fetchDashboardEquipment('org-1', null, [], true);
    expect(machines).toHaveLength(1001);
    expect(machines[1000].id).toBe('oldest');
    expect(equipmentChain.range).toHaveBeenLastCalledWith(999, 1998);
    equipmentChain.range.mockResolvedValueOnce(full).mockResolvedValueOnce({ data: null, error: new Error('No signal') });
    await expect(fetchDashboardEquipment('org-1', null, [], true)).rejects.toThrow('No signal');
  });

  it('filters by team uuid when selected', async () => {
    await fetchDashboardEquipment('org-1', 'team-a', ['team-a'], false);
    expect(equipmentChain.eq).toHaveBeenCalledWith('team_id', 'team-a');
  });

  it('filters unassigned equipment when sentinel selected', async () => {
    await fetchDashboardEquipment('org-1', UNASSIGNED_TEAM_ID, [], true);
    expect(equipmentChain.is).toHaveBeenCalledWith('team_id', null);
  });

  it('scopes non-admin All teams to accessible team ids', async () => {
    await fetchDashboardEquipment('org-1', null, ['team-a', 'team-b'], false);
    expect(equipmentChain.in).toHaveBeenCalledWith('team_id', ['team-a', 'team-b']);
  });

  it('returns empty for non-admin unassigned selection without querying', async () => {
    const rows = await fetchDashboardEquipment('org-1', UNASSIGNED_TEAM_ID, ['team-a'], false);
    expect(rows).toEqual([]);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('returns empty for non-admin with no team memberships on All teams', async () => {
    const rows = await fetchDashboardEquipment('org-1', null, [], false);
    expect(rows).toEqual([]);
  });
});
