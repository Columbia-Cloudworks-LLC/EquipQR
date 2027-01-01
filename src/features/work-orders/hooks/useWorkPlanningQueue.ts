import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import { workOrders } from '@/lib/queryKeys';
import { type DispatchAccess, scopeDispatch, useDispatchQueue } from './useDispatchQueue';

export const PLANNING_PAGE_SIZE = 5;

type ViewRow = Tables<'work_orders_needing_planning'>;
export type PlanningRow = Pick<ViewRow, 'in_shop' | 'assignee_id' | 'scheduled_for'> & {
  [K in 'id' | 'title' | 'equipment_name' | 'has_pm' | 'created_date' | 'visit_passed']: NonNullable<ViewRow[K]>
};

// Request the count with the same filters as the page. A deadline, a bell read
// or a missing assignee name says nothing about whether a visit was confirmed.
async function getPlanningPage(access: DispatchAccess, page: number): Promise<{ rows: PlanningRow[]; total: number }> {
  const first = (page - 1) * PLANNING_PAGE_SIZE;
  const query = supabase.from('work_orders_needing_planning')
    .select('id, title, equipment_name, assignee_id, scheduled_for, has_pm, created_date, visit_passed, in_shop',
      { count: 'exact' });
  const { data, count, error } = await scopeDispatch(query, access)
    .order('created_date', { ascending: true })
    .order('id', { ascending: true })
    .range(first, first + PLANNING_PAGE_SIZE - 1);

  // Completing the last job on a later page can put the offset beyond the end.
  // Recover the new total rather than suggesting the whole shop is caught up.
  if (error?.code === 'PGRST103' && page > 1) {
    const current = await getPlanningPage(access, 1);
    return { rows: [], total: current.total };
  }
  if (error) throw error;
  if (!data || count === null) throw new Error('Planning queue unavailable');
  const rows: PlanningRow[] = data.map(row => {
    const { id, title, equipment_name, has_pm, created_date, visit_passed } = row;
    if (!id || title === null || equipment_name === null || has_pm === null ||
        !created_date || visit_passed === null) throw new Error('Incomplete planning record');
    return { ...row, id, title, equipment_name, has_pm, created_date, visit_passed };
  });
  return { rows, total: count };
}

export function useWorkPlanningQueue(page: number, onDashboard = false) {
  return useDispatchQueue(page, onDashboard, workOrders.planning, getPlanningPage).queue;
}
