/**
 * Work Order Contextual Assignment Hook
 * 
 * Used for quick assignment from work order list/details.
 * 
 * Assignment Rules:
 * - If equipment has a team: team members (manager/technician) + org admins/owners
 * - If equipment has NO team: org admins/owners only (with equipmentHasNoTeam flag set)
 */

import { workOrders } from '@/lib/queryKeys/workOrders';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { logger } from '@/utils/logger';
import {
  useOfflineAssignmentOptions,
  type AssignmentOption,
} from '@/features/work-orders/hooks/useWorkOrderAssignment';
import { fetchOrgAdminAssignees } from '@/features/work-orders/services/workOrderAssigneeService';

interface ContextualAssignmentResult {
  assignees: AssignmentOption[];
  equipmentHasNoTeam: boolean;
}

export interface AssignmentWorkOrderContext {
  id: string;
  updated_at?: string | null;
  organization_id?: string;
  organizationId?: string;
  equipment_id?: string;
  equipmentId?: string;
  equipmentTeamId?: string | null;
}

export function useWorkOrderContextualAssignment(workOrder?: AssignmentWorkOrderContext) {
  const { data, isLoading, error } = useQuery({
    queryKey: workOrders.assignmentOptions(
      workOrder?.organization_id || workOrder?.organizationId,
      workOrder?.id,
      workOrder?.equipment_id || workOrder?.equipmentId,
    ),
    queryFn: async (): Promise<ContextualAssignmentResult> => {
      // Handle both snake_case and camelCase field names
      const equipmentId = workOrder?.equipment_id || workOrder?.equipmentId;
      const organizationId = workOrder?.organization_id || workOrder?.organizationId;
      const equipmentTeamId = workOrder?.equipmentTeamId;

      if (!equipmentId || !organizationId) {
        return { assignees: [], equipmentHasNoTeam: false };
      }

      // Determine the team ID - either from enhanced work order or by fetching equipment
      let teamId = equipmentTeamId;
      
      if (!teamId) {
        // Fetch equipment to get team_id
        // Filter by organization_id as a multi-tenancy failsafe (per coding guidelines)
        const { data: equipment, error: equipmentError } = await supabase
          .from('equipment')
          .select('team_id')
          .eq('id', equipmentId)
          .eq('organization_id', organizationId)
          .single();

        if (equipmentError) {
          logger.error('Error fetching equipment:', equipmentError);
          
          // Normalize Supabase/PostgREST errors into clearer domain errors
          const errorCode = (equipmentError as { code?: string }).code;

          // Common PostgREST "no rows" codes (PGRST116 = no rows found)
          if (errorCode === 'PGRST116') {
            throw new Error('Equipment not found for this organization');
          }

          // For RLS/permission errors or unexpected issues, surface a generic but clearer message
          throw new Error('Permission denied or error fetching equipment');
        }

        teamId = equipment?.team_id;
      }

      const equipmentHasNoTeam = !teamId;
      const assignees: AssignmentOption[] = [];

      // Always get org admins/owners - they can be assigned regardless of team
      assignees.push(...(await fetchOrgAdminAssignees(organizationId)));

      // Get team members (manager/technician) only if equipment has a team
      if (teamId) {
        const { data: teamMembers, error: teamError } = await supabase
          .from('team_members')
          .select(`
            user_id,
            role,
            profiles!inner(
              id,
              name,
              email
            )
          `)
          .eq('team_id', teamId)
          .in('role', ['manager', 'technician']);

        if (teamError) {
          logger.error('Error fetching team members:', teamError);
          throw teamError;
        }

        if (teamMembers) {
          assignees.push(...teamMembers.map(member => ({
            id: member.user_id,
            name: member.profiles.name,
            email: member.profiles.email,
            role: member.role,
            type: 'user' as const,
          })));
        }
      }

      // Remove duplicates based on user ID
      const uniqueAssignees = assignees.filter((assignee, index, self) =>
        index === self.findIndex(a => a.id === assignee.id)
      );

      return { 
        assignees: uniqueAssignees.sort((a, b) => a.name.localeCompare(b.name)),
        equipmentHasNoTeam
      };
    },
    enabled: !!(workOrder?.equipment_id || workOrder?.equipmentId) && !!(workOrder?.organization_id || workOrder?.organizationId),
    staleTime: 5 * 60 * 1000, // 5 minutes
  });

  // With no connection the request above cannot run: build the same list
  // from the teams and admins saved on the device.
  const offlineResult = useOfflineAssignmentOptions({
    organizationId: workOrder?.organization_id || workOrder?.organizationId,
    equipmentId: workOrder?.equipment_id || workOrder?.equipmentId,
    needed: !data,
    knownTeamId: workOrder?.equipmentTeamId,
    adminsWhenNoTeam: true,
  });

  const result = data || offlineResult || { assignees: [], equipmentHasNoTeam: false };

  return {
    assignmentOptions: result.assignees,
    isLoading: offlineResult ? false : isLoading,
    error: offlineResult ? null : error,
    // Flag to indicate assignment is blocked because equipment has no team
    equipmentHasNoTeam: result.equipmentHasNoTeam
  };
}

