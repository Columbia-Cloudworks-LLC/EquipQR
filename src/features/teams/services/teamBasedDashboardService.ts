import { logger } from '@/utils/logger';
import { supabase } from '@/integrations/supabase/client';
import { EquipmentService } from '@/features/equipment/services/EquipmentService';
import type { SelectedTeamId } from '@/contexts/selected-team-context';
import { UNASSIGNED_TEAM_ID } from '@/contexts/selected-team-context';
import {
  applySelectedTeamFilter,
  isAllTeamsScope,
  resolveDashboardEquipmentIdScope,
  type DashboardEquipmentIdScope,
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
  workOrderData: { status: string; due_date: string | null }[] | null | undefined,
): Pick<
  TeamBasedDashboardStats,
  'totalWorkOrders' | 'openWorkOrders' | 'overdueWorkOrders' | 'completedWorkOrders'
> {
  const now = new Date();
  const rows = workOrderData ?? [];
  const open = rows.filter(wo => OPEN_STATUSES.some(status => status === wo.status));
  return {
    totalWorkOrders: rows.length,
    openWorkOrders: open.length,
    overdueWorkOrders: open.filter(wo => wo.due_date && new Date(wo.due_date) < now).length,
    completedWorkOrders: rows.filter(wo => wo.status === 'completed').length,
  };
}

async function fetchEquipmentStatsForScope(
  organizationId: string,
  userTeamIds: string[],
  isOrgAdmin: boolean,
  selectedTeamId: SelectedTeamId | undefined,
  equipmentScope: DashboardEquipmentIdScope,
): Promise<
  Pick<
    TeamBasedDashboardStats,
    'totalEquipment' | 'activeEquipment' | 'maintenanceEquipment' | 'inactiveEquipment'
  >
> {
  if (equipmentScope.type === 'none') {
    return aggregateEquipmentStats([]);
  }

  if (!isOrgAdmin && equipmentScope.type !== 'ids' && !userTeamIds.length) {
    return aggregateEquipmentStats([]);
  }
  const scopedQuery = (head: boolean) => {
    const query = supabase.from('equipment')
      .select('status', { count: 'exact', head })
      .eq('organization_id', organizationId)
      .is('service_released_at', null);
    if (equipmentScope.type === 'ids') return query.in('id', equipmentScope.ids);
    if (!isOrgAdmin) return query.in('team_id', userTeamIds);
    return isAllTeamsScope(selectedTeamId) ? query : applySelectedTeamFilter(query, selectedTeamId);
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
  equipmentScope: DashboardEquipmentIdScope,
): Promise<
  Pick<
    TeamBasedDashboardStats,
    'totalWorkOrders' | 'openWorkOrders' | 'overdueWorkOrders' | 'completedWorkOrders'
  >
> {
  if (equipmentScope.type === 'none') {
    return aggregateWorkOrderStats([]);
  }

  let resolvedIds: string[] | undefined;
  const needsEquipmentScope =
    equipmentScope.type === 'ids' || !isOrgAdmin || !isAllTeamsScope(selectedTeamId);

  if (needsEquipmentScope) {
    if (equipmentScope.type === 'ids') {
      resolvedIds = equipmentScope.ids;
    } else {
      const result = await EquipmentService.getAccessibleEquipmentIds(
        organizationId,
        userTeamIds,
        isOrgAdmin,
      );
      if (!result.success) throw new Error('Could not determine accessible equipment');
      resolvedIds = result.data ?? [];
    }

    if (resolvedIds.length === 0) {
      return aggregateWorkOrderStats([]);
    }
  }

  // Each request needs its own builder: PostgREST filters mutate the query.
  const scopedQuery = (head: boolean) => {
    const query = supabase
      .from('work_orders')
      .select('status, due_date', { count: 'exact', head })
      .eq('organization_id', organizationId)
      .not('equipment_id', 'is', null);
    return resolvedIds ? query.in('equipment_id', resolvedIds) : query;
  };

  const { data, error, count } = await scopedQuery(false);
  if (error) throw error;
  if (count == null || count === data?.length) return aggregateWorkOrderStats(data);

  // The API capped this result. Ask for counts only, without paging through history.
  const openQuery = () => scopedQuery(true).in('status', OPEN_STATUSES);
  const [open, overdue, completed] = await Promise.all([
    openQuery(),
    openQuery().lt('due_date', new Date().toISOString()),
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
    if (!isOrgAdmin && userTeamIds.length === 0) {
      return EMPTY_STATS;
    }

    const equipmentScope = await resolveDashboardEquipmentIdScope(
      organizationId,
      selectedTeamId,
      userTeamIds,
      isOrgAdmin,
    );

    const [equipmentStats, workOrderStats] = await Promise.all([
      fetchEquipmentStatsForScope(
        organizationId,
        userTeamIds,
        isOrgAdmin,
        selectedTeamId,
        equipmentScope,
      ),
      fetchWorkOrderStatsForScope(
        organizationId,
        userTeamIds,
        isOrgAdmin,
        selectedTeamId,
        equipmentScope,
      ),
    ]);

    let teamQuery = supabase.from('teams').select('id').eq('organization_id', organizationId);

    if (!isAllTeamsScope(selectedTeamId) && selectedTeamId !== UNASSIGNED_TEAM_ID) {
      teamQuery = teamQuery.eq('id', selectedTeamId!);
    } else if (!isOrgAdmin && userTeamIds.length > 0) {
      teamQuery = teamQuery.in('id', userTeamIds);
    } else if (!isOrgAdmin) {
      teamQuery = teamQuery.eq('id', 'non-existent-id');
    }

    const { data: teamData, error: teamError } = await teamQuery;
    if (teamError) {
      logger.error('Error fetching team stats:', teamError);
      throw teamError;
    }

    return {
      ...equipmentStats,
      ...workOrderStats,
      totalTeams: teamData?.length || 0,
    };
  } catch (error) {
    logger.error('Error in getTeamBasedDashboardStats:', error);
    throw error;
  }
};
