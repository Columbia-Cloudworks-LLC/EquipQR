import type { SelectedTeamId } from '@/contexts/selected-team-context';

export const dashboard = (orgId: string, selectedTeamId: SelectedTeamId | undefined = null) => ({
  teamBasedStats: (userTeamIds: string[], isManager: boolean) =>
    ['team-based-dashboard-stats', orgId, selectedTeamId ?? 'all', userTeamIds, isManager] as const,
  teamBasedEquipment: (userTeamIds: string[], isManager: boolean) =>
    ['team-based-equipment', orgId, selectedTeamId ?? 'all', userTeamIds, isManager] as const,
  teamBasedRecentWorkOrders: (userTeamIds: string[], isManager: boolean) =>
    ['team-based-recent-work-orders', orgId, selectedTeamId ?? 'all', userTeamIds, isManager] as const,
  teamFleetEfficiency: (userTeamIds: string[], isManager: boolean) =>
    ['team-fleet-efficiency', orgId, selectedTeamId ?? 'all', userTeamIds, isManager] as const,
  pmCompliance: (userTeamIds: string[], isManager: boolean) =>
    ['dashboard-pm-compliance', orgId, selectedTeamId ?? 'all', userTeamIds, isManager] as const,
  costTrend: (userTeamIds: string[], isManager: boolean) =>
    ['dashboard-cost-trend', orgId, selectedTeamId ?? 'all', userTeamIds, isManager] as const,
  trends: (days: number) => ['dashboard-trends', orgId, selectedTeamId ?? 'all', days] as const,
});

/** Match every team variant for this organization, including optional widgets. */
export function isDashboardQuery(queryKey: readonly unknown[], organizationId: string) {
  const [key, org, scope] = queryKey;
  if (key === 'pm-status') return org === 'org' && scope === organizationId;
  return org === organizationId && typeof key === 'string' && (
    (key === 'work-orders' && scope === 'paged' && (queryKey[3] === 'planning' || queryKey[3] === 'follow-up' ||
      (queryKey[3] === 'billing' && queryKey[4] === 'queue'))) ||
    key.startsWith('dashboard-') || key === 'team-based-dashboard-stats' ||
    key === 'team-based-equipment' || key === 'team-based-recent-work-orders' ||
    key === 'team-fleet-efficiency' || key === 'first-job'
  );
}
