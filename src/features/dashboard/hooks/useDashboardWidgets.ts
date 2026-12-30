import { useMemo } from 'react';
import { useTeamBasedEquipment } from '@/features/teams/hooks/useTeamBasedDashboard';
import { useQuery } from '@tanstack/react-query';
import {
  fetchPMComplianceData,
  fetchCostTrendData,
  fetchDashboardTrends,
  equipmentCreationTrend,
} from '@/features/dashboard/services/dashboardWidgetService';
import { useDashboardTeamQueryContext } from '@/features/dashboard/hooks/useDashboardTeamQueryContext';
import { dashboard as dashboardKeys } from '@/lib/queryKeys/dashboard';

/**
 * TanStack Query hooks for dashboard widgets.
 * Each hook wraps its corresponding service function so that widgets
 * consume data via the service → hook → component architecture.
 */

// ─── PM Compliance ──────────────────────────────────────────────────────────

const STATUS_CONFIG = {
  completed: { label: 'Completed', color: 'hsl(var(--chart-1))' },
  in_progress: { label: 'In Progress', color: 'hsl(var(--chart-2))' },
  pending: { label: 'Pending', color: 'hsl(var(--chart-3))' },
  cancelled: { label: 'Cancelled', color: 'hsl(var(--chart-4))' },
  overdue: { label: 'Overdue', color: 'hsl(var(--destructive))' },
} as const;

export interface PMStatusCount {
  status: string;
  count: number;
  label: string;
  color: string;
  records: { id: string; workOrderId: string | null; equipmentId: string | null }[];
}

export function usePMCompliance(organizationId: string | undefined) {
  const { selectedTeamId, userTeamIds, isManager, teamsLoading } = useDashboardTeamQueryContext();

  return useQuery({
    queryKey: organizationId
      ? dashboardKeys(organizationId, selectedTeamId).pmCompliance(userTeamIds, isManager)
      : ['dashboard-pm-compliance', organizationId],
    queryFn: async (): Promise<PMStatusCount[]> => {
      if (!organizationId) return [];

      const { rows, overdueRows } = await fetchPMComplianceData(
        organizationId,
        selectedTeamId,
        userTeamIds,
        isManager,
      );
      const overdueIds = new Set(overdueRows.map((r) => r.id));

      const groups = new Map<string, PMStatusCount['records']>();
      for (const row of rows) {
        const status = overdueIds.has(row.id) ? 'overdue' : row.status ?? 'unknown';
        const records = groups.get(status) ?? [];
        records.push(row);
        groups.set(status, records);
      }

      return Array.from(groups, ([status, records]) => ({
          status,
          count: records.length,
          records,
          label: STATUS_CONFIG[status as keyof typeof STATUS_CONFIG]?.label ?? status,
          color: STATUS_CONFIG[status as keyof typeof STATUS_CONFIG]?.color ?? 'hsl(var(--muted))',
        }));
    },
    enabled: !!organizationId && !teamsLoading,
    staleTime: 60 * 1000,
  });
}

// ─── Equipment by Status ────────────────────────────────────────────────────

const STATUS_LABELS: Record<string, string> = {
  active: 'Active',
  maintenance: 'Maintenance',
  inactive: 'Inactive',
};

export interface StatusCount {
  status: string;
  count: number;
  label: string;
}

export function useEquipmentByStatus(organizationId: string | undefined) {
  const { data: rows, isLoading, isError, isPaused, refetch } = useTeamBasedEquipment(organizationId);
  const data = useMemo<StatusCount[]>(() => {
    const counts = new Map<string, number>();
    for (const row of rows ?? []) {
      const status = row.status ?? 'unknown';
      counts.set(status, (counts.get(status) ?? 0) + 1);
    }
    return Array.from(counts, ([status, count]) => ({ status, count, label: STATUS_LABELS[status] ?? status }));
  }, [rows]);
  return { data, isLoading, isError, isPaused: isPaused && !rows, refetch };
}

// ─── Cost Trend ─────────────────────────────────────────────────────────────

export interface CostRawItem {
  totalPriceCents: number;
  createdAt: string;
}

export function useCostTrend(organizationId: string | undefined) {
  const { selectedTeamId, userTeamIds, isManager, teamsLoading } = useDashboardTeamQueryContext();

  return useQuery({
    queryKey: organizationId
      ? dashboardKeys(organizationId, selectedTeamId).costTrend(userTeamIds, isManager)
      : ['dashboard-cost-trend', organizationId],
    queryFn: async (): Promise<CostRawItem[]> => {
      if (!organizationId) return [];
      return fetchCostTrendData(organizationId, selectedTeamId, userTeamIds, isManager);
    },
    enabled: !!organizationId && !teamsLoading,
    staleTime: 60 * 1000,
  });
}

// ─── Dashboard Trends (issue #589) ──────────────────────────────────────────

// Combine the existing equipment query with the work order trend for the same team.
export function useDashboardTrends(
  organizationId: string | undefined,
  enabled: boolean = true,
  days: number = 7
) {
  const { selectedTeamId, teamsLoading } = useDashboardTeamQueryContext();
  const equipment = useTeamBasedEquipment(organizationId);
  const totalEquipment = useMemo(() => equipment.data && !equipment.isError
    ? equipmentCreationTrend(equipment.data, days, equipment.dataUpdatedAt)
    : undefined, [equipment.data, equipment.isError, days, equipment.dataUpdatedAt]);
  const orders = useQuery({
    queryKey: organizationId
      ? dashboardKeys(organizationId, selectedTeamId).trends(days)
      : ['dashboard-trends', organizationId, days],
    queryFn: async () => {
      if (!organizationId) return null;
      return fetchDashboardTrends(organizationId, days, selectedTeamId);
    },
    enabled: !!organizationId && enabled && !teamsLoading,
    staleTime: 5 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
  });
  return {
    data: orders.data && !orders.isError ? { totalEquipment, totalWorkOrders: orders.data } : undefined,
    isError: orders.isError,
    refetch: orders.refetch,
  };
}
