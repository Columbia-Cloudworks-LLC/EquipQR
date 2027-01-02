import { LoadError } from '@/components/common/LoadError';
import React from 'react';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useTeamBasedRecentWorkOrders } from '@/features/teams/hooks/useTeamBasedDashboard';
import { DashboardHighPriorityWorkOrdersCard } from '@/features/dashboard/components/DashboardHighPriorityWorkOrdersCard';
import { isTerminalStatus } from '@/features/work-orders/utils/workOrderHelpers';
import EmptyState from '@/components/ui/empty-state';
import { CheckCircle2 } from 'lucide-react';

/**
 * Self-contained high priority work orders widget that fetches its own data.
 */
const HighPriorityWOWidget: React.FC = () => {
  const { currentOrganization } = useOrganization();
  const organizationId = currentOrganization?.id;
  const { data: workOrders, isLoading, isError, isPaused, refetch } = useTeamBasedRecentWorkOrders(organizationId, true, 'high');

  if (isPaused && !workOrders) return <p role="status">Reconnect to load high priority work orders.</p>;
  if (isError) return <LoadError label="high priority work orders" retry={refetch} />;

  const highPriorityWorkOrders = workOrders?.filter(
    (wo) => wo.priority === 'high' && !isTerminalStatus(wo.status)
  ) || [];

  if (isLoading) {
    return (
      <div className="space-y-3">
        {[...Array(2)].map((_, i) => (
          <div key={i} className="h-16 animate-pulse rounded bg-muted" />
        ))}
      </div>
    );
  }

  if (highPriorityWorkOrders.length === 0) {
    return (
      <EmptyState
        icon={CheckCircle2}
        title="All caught up"
        description="No high priority work orders need attention right now."
        className="py-6"
      />
    );
  }

  return <DashboardHighPriorityWorkOrdersCard workOrders={highPriorityWorkOrders} />;
};

export default HighPriorityWOWidget;
