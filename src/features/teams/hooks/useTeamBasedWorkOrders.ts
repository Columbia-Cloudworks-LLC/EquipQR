
import { useQuery } from '@tanstack/react-query';
import { getTeamBasedWorkOrders, type TeamBasedWorkOrderFilters } from '@/features/teams/services/teamBasedWorkOrderService';
import { useTeamMembership } from '@/features/teams/hooks/useTeamMembership';
import { useOrganization } from '@/contexts/OrganizationContext';
import { isOrgAdminRole } from '@/features/teams/utils/teamAccessScope';
import type { SelectedTeamId } from '@/contexts/selected-team-context';

export const useTeamBasedWorkOrders = (
  filters: TeamBasedWorkOrderFilters = {},
  options?: { enabled?: boolean; selectedTeamId?: SelectedTeamId },
) => {
  const { currentOrganization } = useOrganization();
  const { getUserTeamIds, isLoading: teamsLoading } = useTeamMembership();
  const isManager = isOrgAdminRole(currentOrganization?.userRole);

  const userTeamIds = getUserTeamIds();
  const selectedTeamId = options?.selectedTeamId ?? null;

  return useQuery({
    queryKey: ['team-based-work-orders', currentOrganization?.id, userTeamIds, isManager, filters, selectedTeamId],
    queryFn: () => {
      if (!currentOrganization?.id) {
        return [];
      }
      return getTeamBasedWorkOrders(currentOrganization.id, userTeamIds, isManager, { ...filters, allPages: true }, selectedTeamId);
    },
    enabled: !!currentOrganization?.id && !teamsLoading && (options?.enabled ?? true),
    // Bumped from 30s to 1 min and removed forced window-focus refetch.
    // Work-order lists update via mutation invalidation already; the
    // aggressive focus refetch was hurting Slow 4G field users every time
    // they switched tabs or backgrounded the app.
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnMount: true,
  });
};

// Hook for checking if user has team-based access
export const useTeamBasedAccess = () => {
  const { currentOrganization } = useOrganization();
  const { getUserTeamIds, isLoading: teamsLoading } = useTeamMembership();
  const isManager = isOrgAdminRole(currentOrganization?.userRole);
  const userTeamIds = getUserTeamIds();

  return {
    userTeamIds,
    hasTeamAccess: userTeamIds.length > 0 || isManager, // Managers have access even without teams
    isManager,
    isLoading: teamsLoading
  };
};
