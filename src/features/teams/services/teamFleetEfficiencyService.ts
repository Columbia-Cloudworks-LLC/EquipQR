import { supabase } from '@/integrations/supabase/client';
import { readPages } from '@/features/dashboard/utils/readPages';
import { logger } from '@/utils/logger';

export interface FleetEfficiencyPoint {
  teamId: string;
  teamName: string;
  equipmentCount: number;
  activeWorkOrdersCount: number;
}

export const getFleetEfficiency = async (
  organizationId: string,
  userTeamIds: string[],
  isOrgAdmin: boolean
): Promise<FleetEfficiencyPoint[]> => {
  try {
    if (!isOrgAdmin && userTeamIds.length === 0) {
      return [];
    }

    const request = supabase.rpc('get_fleet_efficiency', isOrgAdmin
      ? { p_org_id: organizationId }
      : { p_org_id: organizationId, p_team_ids: userTeamIds },
    ).order('team_name').order('team_id');
    const rows = await readPages(request);
    return rows.map(row => ({
      teamId: row.team_id,
      teamName: row.team_name,
      equipmentCount: row.equipment_count,
      activeWorkOrdersCount: row.active_work_orders_count
    }));
  } catch (error) {
    logger.error('Error in getFleetEfficiency', error);
    throw error;
  }
};
