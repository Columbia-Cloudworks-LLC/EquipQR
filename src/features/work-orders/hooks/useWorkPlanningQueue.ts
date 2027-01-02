import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import { workOrders } from '@/lib/queryKeys';
import { type DispatchAccess, scopeDispatch, useDispatchQueue } from './useDispatchQueue';

export const PLANNING_PAGE_SIZE = 5;

type ViewRow = Tables<'work_orders_needing_planning'>;
export type PlanningRow = Pick<ViewRow, 'in_shop' | 'assignee_id' | 'scheduled_for' | 'in_shop_since' | 'start_check_at'> & {
  [K in 'id' | 'title' | 'equipment_name' | 'has_pm' | 'created_date' | 'visit_passed']: NonNullable<ViewRow[K]>
} & { assignee_name: string | null };
type PlanningPage = { rows: PlanningRow[]; total: number; starts: number | null };

async function getPlanningPage(access: DispatchAccess, page: number, previousView = false): Promise<PlanningPage> {
  const first = (page - 1) * PLANNING_PAGE_SIZE;
  const query = supabase.from('work_orders_needing_planning')
    .select('*, assignee:profiles!work_orders_assignee_id_fkey(name)', { count: 'exact' });
  const scoped = scopeDispatch(query, access);
  // Sort before slicing the page. An older unscheduled backlog must not bury a missed visit.
  const ordered = previousView
    ? scoped.order('visit_passed', { ascending: false })
    : scoped.order('start_check_at', { ascending: true, nullsFirst: false });
  const { data, count, error } = await ordered
    .order('created_date', { ascending: true })
    .order('id', { ascending: true })
    .range(first, first + PLANNING_PAGE_SIZE - 1);

  // Keep the existing queue available if the app deploys ahead of the view.
  if (!previousView && error?.code === '42703' && error.message?.includes('start_check_at')) {
    return getPlanningPage(access, page, true);
  }
  if (error?.code === 'PGRST103' && page > 1) {
    const current = await getPlanningPage(access, 1, previousView);
    return { ...current, rows: [] };
  }
  if (error) throw error;
  if (!data || count === null) throw new Error('Planning queue unavailable');
  const starts = count === 0 ? 0 : previousView ? null : data[0]?.start_check_count ?? null;
  if (!previousView && (starts == null || starts < 0 || starts > count)) throw new Error('Start count unavailable');
  const rows = data.map(({ assignee, ...row }): PlanningRow => {
    const { id, title, equipment_name, has_pm, created_date, visit_passed } = row;
    if (!id || title === null || equipment_name === null || has_pm === null ||
        !created_date || visit_passed === null) throw new Error('Incomplete planning record');
    return {
      ...row, id, title, equipment_name, has_pm, created_date, visit_passed,
      assignee_name: assignee?.name ?? null, in_shop_since: row.in_shop_since ?? null,
      start_check_at: row.start_check_at ?? (visit_passed ? row.scheduled_for : null),
    };
  });
  return { rows, total: count, starts };
}

export function useWorkPlanningQueue(page: number, onDashboard = false) {
  return useDispatchQueue(page, onDashboard, workOrders.planning, getPlanningPage).queue;
}
