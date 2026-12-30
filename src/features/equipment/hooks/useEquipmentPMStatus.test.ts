import { expect, it, vi } from 'vitest';
import { fetchDashboardPMStatuses, getPMComplianceLevel, type EquipmentPMStatus } from './useEquipmentPMStatus';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc } }));

it('requests only scoped IDs in disjoint batches and surfaces a failed page', async () => {
  const ids = Array.from({ length: 1001 }, (_, i) => String(i));
  expect(await fetchDashboardPMStatuses('shop', [])).toEqual([]);
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockImplementation((_name, args) => ({
    data: args.p_equipment_ids.map((equipment_id: string) => ({ equipment_id })), error: null,
  }));
  expect((await fetchDashboardPMStatuses('shop', ids)).map(s => s.equipment_id)).toEqual(ids);
  expect(rpc).toHaveBeenCalledTimes(3);
  expect(rpc).toHaveBeenLastCalledWith('get_dashboard_pm_statuses', {
    p_organization_id: 'shop', p_equipment_ids: ['1000'],
  });
  rpc.mockResolvedValueOnce({ data: [], error: null })
    .mockResolvedValueOnce({ data: null, error: new Error('offline') });
  await expect(fetchDashboardPMStatuses('shop', ids)).rejects.toThrow('offline');
});

it('uses the calendar interval from the server even before 24 hours have elapsed', () => {
  const status: EquipmentPMStatus = {
    equipment_id: 'eq', interval_type: 'days', interval_value: 1, days_overdue: 0, hours_overdue: null,
    last_pm_completed_at: new Date(Date.now() - 3600000).toISOString(), is_overdue: false,
    source: 'team_policy', template_name: 'Daily',
  };
  expect(getPMComplianceLevel(status)).toBe('due_soon');
  expect(getPMComplianceLevel({ ...status, days_overdue: -1 })).toBe('current');
  expect(getPMComplianceLevel({ ...status, days_overdue: 1, is_overdue: true })).toBe('overdue');
});
