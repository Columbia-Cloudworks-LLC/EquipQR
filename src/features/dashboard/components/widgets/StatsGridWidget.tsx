import { LoadError } from '@/components/common/LoadError';
import React from 'react';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useTeamBasedDashboardStats } from '@/features/teams/hooks/useTeamBasedDashboard';
import { DashboardStatsGrid } from '@/features/dashboard/components/DashboardStatsGrid';
import { useDashboardTrends } from '@/features/dashboard/hooks/useDashboardWidgets';

const StatsGridWidget: React.FC = () => {
  const { currentOrganization } = useOrganization();
  const organizationId = currentOrganization?.id;
  const { data: stats, isLoading: statsLoading, isError, isPaused, refetch } = useTeamBasedDashboardStats(organizationId);

  const { data: trends, isError: trendError, refetch: retryTrends } = useDashboardTrends(organizationId);

  if (isPaused && !stats) return <p role="status">Reconnect to load dashboard totals.</p>;
  if (isError) return <LoadError label="dashboard totals" retry={refetch} />;

  const activeWorkOrdersCount = stats?.openWorkOrders ?? 0;
  const needsAttentionCount = (stats?.maintenanceEquipment ?? 0) + (stats?.inactiveEquipment ?? 0);

  return (
    <>
      {trendError && <LoadError label="work order trends" retry={retryTrends} />}
      <DashboardStatsGrid
        stats={stats}
        activeWorkOrdersCount={activeWorkOrdersCount}
        needsAttentionCount={needsAttentionCount}
        isLoading={statsLoading}
        trends={trends ?? null}
      />
    </>
  );
};

export default StatsGridWidget;
