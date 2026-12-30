import { expect, it, vi } from 'vitest';
import { getFleetEfficiency } from './teamFleetEfficiencyService';

const request = vi.hoisted(() => ({ order: vi.fn().mockReturnThis(), range: vi.fn() }));
const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc } }));

it('pages through all matching teams in a stable order', async () => {
  rpc.mockReturnValue(request);
  const row = { team_id: 'east', team_name: 'East', equipment_count: 5, active_work_orders_count: 2 };
  request.range.mockResolvedValueOnce({ data: Array(1000).fill(row) })
    .mockResolvedValueOnce({ data: [{ ...row, team_id: 'west' }] });
  const result = await getFleetEfficiency('org', [], true);
  expect(result).toHaveLength(1001);
  expect(result[1000].teamId).toBe('west');
  expect(request.order.mock.calls).toEqual([['team_name'], ['team_id']]);
  expect(request.range).toHaveBeenLastCalledWith(1000, 1999);
});
