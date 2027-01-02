import { currentWorkPlan } from '@/features/work-orders/utils/workPlan';
import { fieldWorkOrder } from '@/features/work-orders/utils/fieldService';
import { logger } from '@/utils/logger';

import { supabase } from '@/integrations/supabase/client';
import type { TeamBasedWorkOrder } from '@/features/work-orders/utils/workOrderListContract';
import { batchResolveEquipmentDisplayImageUrls } from '@/services/imageUploadService';
import { applyWorkOrderSupabaseFilters } from '@/features/work-orders/utils/workOrderSupabaseFilters';
import {
  WORK_ORDER_LIST_SELECT,
  mapWorkOrderRow,
} from '@/features/work-orders/services/workOrderRowMapper';
import type { SelectedTeamId } from '@/contexts/selected-team-context';
import {
  applySelectedTeamFilter,
  canReadDashboardTeam,
} from '@/features/dashboard/utils/dashboardTeamScope';

export function toTeamBasedWorkOrder(
  wo: Record<string, unknown>,
  signedEquipmentImageUrl: string | null | undefined,
): TeamBasedWorkOrder {
  const mapped = mapWorkOrderRow(wo);
  return {
    ...mapped,
    visitPlan: mapped.is_historical ? undefined : currentWorkPlan(wo.plan),
    equipmentId: mapped.equipment_id,
    organizationId: mapped.organization_id,
    assigneeId: mapped.assignee_id,
    teamId: mapped.equipmentTeamId,
    createdDate: mapped.created_date,
    dueDate: mapped.due_date,
    estimatedHours: mapped.estimated_hours,
    completedDate: mapped.completed_date,
    equipmentImageUrl: signedEquipmentImageUrl ?? mapped.equipmentImageUrl,
  };
}

export interface TeamBasedWorkOrderFilters {
  status?: 'submitted' | 'accepted' | 'assigned' | 'in_progress' | 'on_hold' | 'completed' | 'cancelled' | 'all';
  openOnly?: boolean;
  allPages?: boolean;
  assigneeId?: string;
  teamId?: string;
  priority?: 'low' | 'medium' | 'high' | 'all';
  dueDateFilter?: 'overdue' | 'today' | 'this_week';
  search?: string;
}

// Get work orders filtered by team-accessible equipment
export const getTeamBasedWorkOrders = async (
  organizationId: string,
  userTeamIds: string[],
  isOrgAdmin: boolean = false,
  filters: TeamBasedWorkOrderFilters = {},
  selectedTeamId: SelectedTeamId | undefined = null,
): Promise<TeamBasedWorkOrder[]> => {
  try {
    if (!canReadDashboardTeam(selectedTeamId, userTeamIds, isOrgAdmin)) return [];
    const orders = supabase
      .from('work_orders')
      .select(`${WORK_ORDER_LIST_SELECT},scope:equipment!work_orders_equipment_id_fkey!inner(),
        plan:work_order_milestones(milestone,scheduled_for,created_at)`,
        filters.allPages ? { count: 'exact' } : {})
      .eq('organization_id', organizationId)
      .eq('scope.organization_id', organizationId)
      // Left embed keeps jobs without a visible plan. All filters and the
      // single-row limit below apply per job, not to the parent page.
      .eq('plan.organization_id', organizationId)
      .in('plan.milestone', ['scheduled', 'in_shop'])
      .order('created_at', { referencedTable: 'plan', ascending: false })
      .order('id', { referencedTable: 'plan', ascending: false })
      .limit(1, { referencedTable: 'plan' });
    let query = applySelectedTeamFilter(orders, selectedTeamId, isOrgAdmin ? undefined : userTeamIds, 'scope.team_id');

    query = applyWorkOrderSupabaseFilters(query, filters);
    if (filters.openOnly) query = query.not('status', 'in', '(completed,cancelled)');

    // Order by created_date descending (most recent first)
    query = query.order('created_date', { ascending: false });

    if (filters.allPages) query = query.order('id');
    const { data, error, count } = await query;

    if (error) {
      logger.error('❌ Error fetching team-based work orders:', error);
      throw error;
    }

    // The calendar must include older orders even when newer ones fill the API limit.
    const records = [...(data ?? [])];
    while (filters.allPages && count != null && records.length < count) {
      const next = await query.range(records.length, Math.min(count, records.length + 500) - 1);
      if (next.error) throw next.error;
      if (!next.data?.length) throw new Error('The work order list changed. Refresh the calendar.');
      records.push(...next.data);
    }
    const values: unknown[] = records;
    const rows = values.filter((row): row is Record<string, unknown> & {
      equipment_id: string; equipment?: { image_url?: string | null };
    } => Boolean(row && typeof row === 'object' && 'equipment_id' in row &&
      typeof row.equipment_id === 'string'));

    // equipment.image_url stores a canonical private-bucket path; sign it here
    // so list cards never emit a relative path into <img src> (#1086 — the
    // browser would resolve it against /dashboard/... and 404).
    const equipmentImageUrls = await batchResolveEquipmentDisplayImageUrls(
      rows.map((wo) => wo.equipment?.image_url ?? null),
      { equipmentIds: rows.map((wo) => wo.equipment_id) },
    );

    return rows.map((wo, index) => {
      const order = toTeamBasedWorkOrder(wo, equipmentImageUrls[index]);
      return isOrgAdmin ? order : fieldWorkOrder(order);
    });
  } catch (error) {
    logger.error('Error in getTeamBasedWorkOrders:', error);
    throw error;
  }
};
