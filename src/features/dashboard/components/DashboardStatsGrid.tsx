import React from 'react';
import { Forklift, Wrench, ClipboardList, AlertTriangle } from 'lucide-react';
import { StatsCard } from './StatsCard';
import type { DashboardTrends, StatTrend } from '@/features/dashboard/services/dashboardWidgetService';

interface DashboardStats {
  totalEquipment: number;
  activeEquipment: number;
  maintenanceEquipment?: number;
  inactiveEquipment?: number;
  totalWorkOrders: number;
  overdueWorkOrders: number;
}

interface DashboardStatsGridProps {
  stats: DashboardStats | null | undefined;
  activeWorkOrdersCount: number;
  needsAttentionCount: number;
  isLoading?: boolean;
  /** Optional trend series/deltas sourced from useDashboardTrends (issue #589). */
  trends?: DashboardTrends | null;
}

// The RPC compares newly created records, while the series is cumulative.
// Current overdue and maintenance states cannot reconstruct historical snapshots.
function creationTrend(trend?: StatTrend) {
  return {
    sparkline: trend?.sparkline,
    trend: trend?.delta == null ? undefined : {
      direction: trend.direction,
      delta: Math.abs(trend.delta),
    },
  };
}

/**
 * Pairs each operational alert with its fleet or work order total.
 * Handles both loading and loaded states internally.
 */
export const DashboardStatsGrid: React.FC<DashboardStatsGridProps> = ({
  stats,
  activeWorkOrdersCount,
  needsAttentionCount,
  isLoading = false,
  trends,
}) => {
  const overdueCount = stats?.overdueWorkOrders ?? 0;
  const totalEquipment = stats?.totalEquipment ?? 0;
  const totalWorkOrders = stats?.totalWorkOrders ?? 0;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section aria-label="Work order summary" className="grid min-w-0 grid-cols-2 divide-x border-y">
        <StatsCard
          icon={<AlertTriangle className="h-4 w-4" />}
          label="Overdue Work"
          value={overdueCount}
          sublabel="Past the due date"
          to={isLoading ? undefined : "/dashboard/work-orders?date=overdue"}
          ariaDescription="View overdue work orders"
          variant={overdueCount > 0 ? 'danger' : 'default'}
          loading={isLoading}
        />
        <StatsCard
          icon={<ClipboardList className="h-4 w-4" />}
          label="Total Work Orders"
          value={totalWorkOrders}
          sublabel={`${activeWorkOrdersCount} active`}
          to={isLoading ? undefined : "/dashboard/work-orders"}
          ariaDescription="View all work orders"
          loading={isLoading}
          {...creationTrend(trends?.totalWorkOrders)}
        />
      </section>
      <section aria-label="Equipment summary" className="grid min-w-0 grid-cols-2 divide-x border-y">
        <StatsCard
          icon={<Wrench className="h-4 w-4" />}
          label="Needs attention"
          value={needsAttentionCount}
          sublabel="Maintenance or inactive"
          to={isLoading ? undefined : "/dashboard/equipment?status=out_of_service"}
          ariaDescription="View equipment that needs attention"
          variant={needsAttentionCount > 0 ? 'warning' : 'default'}
          loading={isLoading}
        />
        <StatsCard
          icon={<Forklift className="h-4 w-4" />}
          label="Total Equipment"
          value={totalEquipment}
          sublabel={`${stats?.activeEquipment ?? 0} active`}
          to={isLoading ? undefined : "/dashboard/equipment"}
          ariaDescription="View all equipment in the fleet"
          loading={isLoading}
          {...creationTrend(trends?.totalEquipment)}
        />
      </section>
    </div>
  );
};
