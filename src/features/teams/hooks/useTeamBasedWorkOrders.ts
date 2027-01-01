
import { useBrowserOnline } from '@/hooks/useBrowserOnline';
import { useAuth } from '@/hooks/useAuth';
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
  const { currentOrganization, isLoading: orgLoading } = useOrganization();
  const { user } = useAuth();
  const online = useBrowserOnline();
  const { getUserTeamIds, teamMemberships = [], isLoading: teamsLoading, error } = useTeamMembership();
  const isManager = isOrgAdminRole(currentOrganization?.userRole);

  const userTeamIds = getUserTeamIds();
  const selectedTeamId = options?.selectedTeamId ?? null;
  const ready = !!user?.id && !!currentOrganization?.id && currentOrganization.userStatus === 'active'
    && !orgLoading && !teamsLoading && !error && (isManager || userTeamIds.length > 0);

  return useQuery({
    // Visit visibility also depends on the user and their role on each team.
    queryKey: ['team-based-work-orders', currentOrganization?.id, userTeamIds, isManager, filters, selectedTeamId,
      ready ? user.id : null, teamMemberships.map(team => [team.team_id, team.role])],
    queryFn: () => {
      if (!currentOrganization?.id) {
        return [];
      }
      return getTeamBasedWorkOrders(currentOrganization.id, userTeamIds, isManager, { ...filters, allPages: true }, selectedTeamId);
    },
    enabled: ready && (options?.enabled ?? true),
    // A booking made in another session doesn't update the order itself.
    // Only an active calendar needs to check for new plans.
    refetchInterval: online && options?.enabled ? 60_000 : false,
    staleTime: 60 * 1000,
    refetchOnWindowFocus: true,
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
