import { isOverdue } from '@/features/work-orders/utils/workOrderHelpers';
import { overdueDatePredicate } from '@/features/work-orders/utils/workOrderSupabaseFilters';
import type { WorkOrderStatus } from '@/features/work-orders/types/workOrder';
import { logger } from '@/utils/logger';
import { supabase } from '@/integrations/supabase/client';
import type { SelectedTeamId } from '@/contexts/selected-team-context';
import { UNASSIGNED_TEAM_ID } from '@/contexts/selected-team-context';
import {
  applySelectedTeamFilter,
  isAllTeamsScope,
  canReadDashboardTeam,
} from '@/features/dashboard/utils/dashboardTeamScope';

export interface TeamBasedDashboardStats {
  totalEquipment: number;
  activeEquipment: number;
  maintenanceEquipment: number;
  inactiveEquipment: number;
  totalWorkOrders: number;
  openWorkOrders: number;
  overdueWorkOrders: number;
  completedWorkOrders: number;
  totalTeams: number;
}

const EMPTY_STATS: TeamBasedDashboardStats = {
  totalEquipment: 0,
  activeEquipment: 0,
  maintenanceEquipment: 0,
  inactiveEquipment: 0,
  totalWorkOrders: 0,
  openWorkOrders: 0,
  overdueWorkOrders: 0,
  completedWorkOrders: 0,
  totalTeams: 0,
};

function aggregateEquipmentStats(
  equipmentData: { status: string | null }[] | null | undefined,
): Pick<
  TeamBasedDashboardStats,
  'totalEquipment' | 'activeEquipment' | 'maintenanceEquipment' | 'inactiveEquipment'
> {
  return {
    totalEquipment: equipmentData?.length || 0,
    activeEquipment: equipmentData?.filter((e) => e.status === 'active').length || 0,
    maintenanceEquipment: equipmentData?.filter((e) => e.status === 'maintenance').length || 0,
    inactiveEquipment: equipmentData?.filter((e) => e.status === 'inactive').length || 0,
  };
}

const OPEN_STATUSES = ['submitted', 'accepted', 'assigned', 'in_progress', 'on_hold'] as const;

function aggregateWorkOrderStats(
  workOrderData: { status: WorkOrderStatus; due_date: string | null; due_date_has_time: boolean }[] | null | undefined,
): Pick<
  TeamBasedDashboardStats,
  'totalWorkOrders' | 'openWorkOrders' | 'overdueWorkOrders' | 'completedWorkOrders'
> {
  const rows = workOrderData ?? [];
  const open = rows.filter(wo => OPEN_STATUSES.some(status => status === wo.status));
  return {
    totalWorkOrders: rows.length,
    openWorkOrders: open.length,
    overdueWorkOrders: open.filter(wo => isOverdue(wo.due_date, wo.status, wo.due_date_has_time)).length,
    completedWorkOrders: rows.filter(wo => wo.status === 'completed').length,
  };
}

async function fetchEquipmentStatsForScope(
  organizationId: string,
  userTeamIds: string[],
  isOrgAdmin: boolean,
  selectedTeamId: SelectedTeamId | undefined,
): Promise<
  Pick<
    TeamBasedDashboardStats,
    'totalEquipment' | 'activeEquipment' | 'maintenanceEquipment' | 'inactiveEquipment'
  >
> {
  const scopedQuery = (head: boolean) => {
    const query = supabase.from('equipment')
      .select('status', { count: 'exact', head })
      .eq('organization_id', organizationId)
      .is('service_released_at', null);
    return applySelectedTeamFilter(query, selectedTeamId, isOrgAdmin ? undefined : userTeamIds);
  };
  const { data, count, error } = await scopedQuery(false);
  if (error) throw error;
  if (count == null || count === data?.length) return aggregateEquipmentStats(data);

  const [activeEquipment, maintenanceEquipment, inactiveEquipment] = await Promise.all(
    (['active', 'maintenance', 'inactive'] as const).map(async status => {
      const result = await scopedQuery(true).eq('status', status);
      if (result.error) throw result.error;
      return result.count ?? 0;
    }),
  );
  return { totalEquipment: count, activeEquipment, maintenanceEquipment, inactiveEquipment };
}

async function fetchWorkOrderStatsForScope(
  organizationId: string,
  userTeamIds: string[],
  isOrgAdmin: boolean,
  selectedTeamId: SelectedTeamId | undefined,
): Promise<
  Pick<
    TeamBasedDashboardStats,
    'totalWorkOrders' | 'openWorkOrders' | 'overdueWorkOrders' | 'completedWorkOrders'
  >
> {
  const restricted = !isOrgAdmin || !isAllTeamsScope(selectedTeamId);
  const scopedQuery = (head: boolean) => {
    const orders = supabase.from('work_orders');
    const query = (restricted
      ? orders.select('status, due_date, due_date_has_time, equipment:equipment!work_orders_equipment_id_fkey!inner(team_id)', { count: 'exact', head })
      : orders.select('status, due_date, due_date_has_time', { count: 'exact', head }))
      .eq('organization_id', organizationId)
      .not('equipment_id', 'is', null);
    return applySelectedTeamFilter(query, selectedTeamId, isOrgAdmin ? undefined : userTeamIds, 'equipment.team_id');
  };

  const { data, error, count } = await scopedQuery(false);
  if (error) throw error;
  if (count == null || count === data?.length) return aggregateWorkOrderStats(data);

  // The API capped this result. Ask for counts only, without paging through history.
  const openQuery = () => scopedQuery(true).in('status', OPEN_STATUSES);
  const [open, overdue, completed] = await Promise.all([
    openQuery(),
    openQuery().or(overdueDatePredicate(new Date())),
    scopedQuery(true).eq('status', 'completed'),
  ]);
  return {
    totalWorkOrders: count,
    openWorkOrders: requireCount(open),
    overdueWorkOrders: requireCount(overdue),
    completedWorkOrders: requireCount(completed),
  };
}

function requireCount({ count, error }: { count: number | null; error: unknown }) {
  if (error) throw error;
  if (count == null) throw new Error('Missing dashboard work order count');
  return count;
}

export const getTeamBasedDashboardStats = async (
  organizationId: string,
  userTeamIds: string[],
  isOrgAdmin: boolean = false,
  selectedTeamId: SelectedTeamId | undefined = null,
): Promise<TeamBasedDashboardStats> => {
  try {
    if (!canReadDashboardTeam(selectedTeamId, userTeamIds, isOrgAdmin)) return EMPTY_STATS;

    const [equipmentStats, workOrderStats] = await Promise.all([
      fetchEquipmentStatsForScope(
        organizationId,
        userTeamIds,
        isOrgAdmin,
        selectedTeamId,
      ),
      fetchWorkOrderStatsForScope(
        organizationId,
        userTeamIds,
        isOrgAdmin,
        selectedTeamId,
      ),
    ]);

    let teamQuery = supabase.from('teams').select('id', { count: 'exact', head: true }).eq('organization_id', organizationId);

    if (!isAllTeamsScope(selectedTeamId) && selectedTeamId !== UNASSIGNED_TEAM_ID) {
      teamQuery = teamQuery.eq('id', selectedTeamId!);
    } else if (!isOrgAdmin && userTeamIds.length > 0) {
      teamQuery = teamQuery.in('id', userTeamIds);
    } else if (!isOrgAdmin) {
      teamQuery = teamQuery.eq('id', 'non-existent-id');
    }

    const { data: teamData, count: teamCount, error: teamError } = await teamQuery;
    if (teamError) {
      logger.error('Error fetching team stats:', teamError);
      throw teamError;
    }

    return {
      ...equipmentStats,
      ...workOrderStats,
      totalTeams: teamCount ?? teamData?.length ?? 0,
    };
  } catch (error) {
    logger.error('Error in getTeamBasedDashboardStats:', error);
    throw error;
  }
};
