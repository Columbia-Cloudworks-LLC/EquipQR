import { useQuery } from '@tanstack/react-query';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useTeamMembership } from '@/features/teams/hooks/useTeamMembership';
import { useAuth } from '@/hooks/useAuth';
import { useBrowserOnline } from '@/hooks/useBrowserOnline';
import { useUnifiedPermissions } from '@/hooks/useUnifiedPermissions';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import { workOrders } from '@/lib/queryKeys';
import { dispatchAccess } from '../utils/dispatchAccess';

export const PLANNING_PAGE_SIZE = 5;

type ViewRow = Tables<'work_orders_needing_planning'>;
export type PlanningRow = Pick<ViewRow, 'in_shop' | 'assignee_id' | 'scheduled_for'> & {
  [K in 'id' | 'title' | 'equipment_name' | 'has_pm' | 'created_date' | 'visit_passed']: NonNullable<ViewRow[K]>
};

type Access = NonNullable<ReturnType<typeof dispatchAccess>>;

// Request the count with the same filters as the page. A deadline, a bell read
// or a missing assignee name says nothing about whether a visit was confirmed.
async function getPlanningPage(access: Access, page: number): Promise<{ rows: PlanningRow[]; total: number }> {
  const first = (page - 1) * PLANNING_PAGE_SIZE;
  let query = supabase.from('work_orders_needing_planning')
    .select('id, title, equipment_name, assignee_id, scheduled_for, has_pm, created_date, visit_passed, in_shop',
      { count: 'exact' })
    .eq('organization_id', access.organizationId);
  if (!access.isOrgAdmin) query = query.in('team_id', access.managed);
  const { data, count, error } = await query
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
  const { currentOrganization, isLoading: orgLoading } = useOrganization();
  const { user } = useAuth();
  const { context } = useUnifiedPermissions();
  const { getUserTeamIds, isLoading, error } = useTeamMembership();
  const online = useBrowserOnline();
  const access = !orgLoading && !isLoading && !error && user && user.id === context?.userId
    ? dispatchAccess(currentOrganization, context, getUserTeamIds())
    : undefined;
  const enabled = online && !!access;
  const query = useQuery({
    queryKey: [...workOrders.planning(currentOrganization?.id ?? 'unknown'), access?.userId,
      access?.isOrgAdmin, access?.managed, page],
    queryFn: () => {
      if (!access) throw new Error('Planning access unavailable');
      return getPlanningPage(access, page);
    },
    enabled,
    // Home already refreshes its active queries on a shared one-minute timer.
    refetchInterval: onDashboard ? false : 60_000,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  });

  return {
    data: enabled && !query.isError ? query.data : undefined,
    managedTeamsOnly: access?.isOrgAdmin === false,
    isError: enabled && query.isError,
    isPending: enabled && query.isPending,
    refetch: () => { if (enabled) void query.refetch(); },
  };
}
