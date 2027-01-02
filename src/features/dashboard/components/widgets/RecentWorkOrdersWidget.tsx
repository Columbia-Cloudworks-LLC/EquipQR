import { LoadError } from '@/components/common/LoadError';
import React from 'react';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useTeamBasedRecentWorkOrders } from '@/features/teams/hooks/useTeamBasedDashboard';
import { DashboardRecentWorkOrdersCard } from '@/features/dashboard/components/DashboardRecentWorkOrdersCard';

import { RECENT_ORDER_LIMIT } from '@/features/dashboard/services/dashboardWidgetService';

/**
 * Self-contained recent work orders widget that fetches its own data.
 */
const RecentWorkOrdersWidget: React.FC = () => {
  const { currentOrganization } = useOrganization();
  const organizationId = currentOrganization?.id;
  const { data: workOrders, isLoading, isError, isPaused, refetch } = useTeamBasedRecentWorkOrders(organizationId);

  if (isPaused && !workOrders) return <p role="status">Reconnect to load recent work orders.</p>;
  if (isError) return <LoadError label="recent work orders" retry={refetch} />;

  const recentWorkOrders = workOrders?.slice(0, RECENT_ORDER_LIMIT) || [];
  const hasMore = (workOrders?.length ?? 0) > RECENT_ORDER_LIMIT;

  return (
    <DashboardRecentWorkOrdersCard
      workOrders={recentWorkOrders}
      isLoading={isLoading}
      hasMore={hasMore}
    />
  );
};

export default RecentWorkOrdersWidget;
