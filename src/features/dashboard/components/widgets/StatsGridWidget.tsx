import { LoadError } from '@/components/common/LoadError';
import React from 'react';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useTeamBasedDashboardStats } from '@/features/teams/hooks/useTeamBasedDashboard';
import { DashboardStatsGrid } from '@/features/dashboard/components/DashboardStatsGrid';
import { useDashboardTrends } from '@/features/dashboard/hooks/useDashboardWidgets';

const StatsGridWidget: React.FC = () => {
  const { currentOrganization } = useOrganization();
  const organizationId = currentOrganization?.id;
  const { data: stats, isLoading: statsLoading, isError, refetch } = useTeamBasedDashboardStats(organizationId);

  // Trend data (issue #589) — scoped via TopBar team filter through get_dashboard_trends RPC.
  const { data: trends } = useDashboardTrends(organizationId);

  if (isError) return <LoadError label="dashboard totals" retry={refetch} />;

  const activeWorkOrdersCount = stats?.openWorkOrders ?? 0;
  const needsAttentionCount = (stats?.maintenanceEquipment ?? 0) + (stats?.inactiveEquipment ?? 0);

  return (
    <DashboardStatsGrid
      stats={stats}
      activeWorkOrdersCount={activeWorkOrdersCount}
      needsAttentionCount={needsAttentionCount}
      isLoading={statsLoading}
      trends={trends ?? null}
    />
  );
};

export default StatsGridWidget;
