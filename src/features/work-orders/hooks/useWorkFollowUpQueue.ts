import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import { workOrders } from '@/lib/queryKeys';
import { type DispatchAccess, scopeDispatch, useDispatchQueue } from './useDispatchQueue';

export const FOLLOW_UP_PAGE_SIZE = 5;

type ViewRow = Tables<'work_orders_needing_follow_up'>;
export type FollowUpRow = Pick<ViewRow, 'assignee_id' | 'parts_state' | 'next_check_at'> & {
  [K in 'id' | 'title' | 'equipment_name' | 'has_pm' | 'on_hold' | 'progress_review' | 'since_at' | 'since_estimated'
    | 'needs_check' | 'follow_up_key']: NonNullable<ViewRow[K]>
} & { assignee_name?: string | null };
type FollowUpPage = { rows: FollowUpRow[]; total: number; due: number };

async function getFollowUpPage(access: DispatchAccess, page: number): Promise<FollowUpPage> {
  const first = (page - 1) * FOLLOW_UP_PAGE_SIZE;
  // Read the dispatch view's own columns. During a staggered rollout the previous
  // view can still return holds and parts, but selecting progress_review by name fails.
  const query = supabase.from('work_orders_needing_follow_up')
    .select('*, assignee:profiles!work_orders_assignee_id_fkey(name)', { count: 'exact' });
  const { data, count, error } = await scopeDispatch(query, access)
    .order('sort_at', { ascending: true })
    .order('id', { ascending: true })
    .range(first, first + FOLLOW_UP_PAGE_SIZE - 1);

  // A check on the last page may have cleared in another tab.
  if (error?.code === 'PGRST103' && page > 1) {
    const current = await getFollowUpPage(access, 1);
    return { ...current, rows: [] };
  }
  if (error) throw error;
  if (!data || count === null) throw new Error('Follow-up list unavailable');
  const due = count === 0 ? 0 : data[0]?.due_count;
  if (due == null || due < 0 || due > count) throw new Error('Follow-up count unavailable');
  const rows = data.map(({ assignee, ...row }): FollowUpRow => {
    const { id, title, equipment_name, has_pm, on_hold, since_at, since_estimated, needs_check, follow_up_key } = row;
    const progress_review = row.progress_review ?? false;
    if (!id || title === null || equipment_name === null || has_pm === null || on_hold === null ||
        !since_at || since_estimated === null || needs_check === null || !follow_up_key) {
      throw new Error('Incomplete follow-up record');
    }
    return {
      ...row, id, title, equipment_name, has_pm, on_hold, progress_review, since_at, since_estimated,
      needs_check, follow_up_key, assignee_name: assignee?.name,
    };
  });
  return { rows, total: count, due };
}

export function useWorkFollowUpQueue(page: number, onDashboard = false) {
  const client = useQueryClient();
  const { queue, access } = useDispatchQueue(page, onDashboard, workOrders.followUp, getFollowUpPage);
  const saveCheck = async (job: FollowUpRow, nextCheckAt: string | null) => {
    if (!access || !navigator.onLine) throw new Error('Connect to save a follow-up');
    // Tie the edit to the exact wait the dispatcher reviewed. A new wait or
    // another dispatcher's change must not inherit a stale reminder.
    const { error } = await supabase.rpc('set_work_order_follow_up', {
      p_organization_id: access.organizationId,
      p_work_order_id: job.id,
      p_follow_up_key: job.follow_up_key,
      p_next_check_at: nextCheckAt ?? undefined,
    });
    if (!error || error.code === '40001' || error.code === '42501') {
      await client.invalidateQueries({ queryKey: workOrders.followUp(access.organizationId) });
    }
    if (error) throw error;
  };
  return { ...queue, saveCheck };
}
