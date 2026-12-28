import { isOverdue } from '@/features/work-orders/utils/workOrderHelpers';
import { supabase } from '@/integrations/supabase/client';
import type { SelectedTeamId } from '@/contexts/selected-team-context';
import { readPages } from '@/features/dashboard/utils/readPages';
import {
  applySelectedTeamFilter,
  canReadDashboardTeam,
  selectedTeamIdToRpcParams,
} from '@/features/dashboard/utils/dashboardTeamScope';

/**
 * Dashboard widget service layer.
 * Centralises Supabase queries so widgets stay focused on presentation.
 */

export const RECENT_ORDER_LIMIT = 5;

/** Both priority views share the open orders. Recent work needs just one extra row for View all. */
export async function fetchDashboardOrders(
  organizationId: string,
  selectedTeamId: SelectedTeamId | undefined,
  userTeamIds: string[],
  isOrgAdmin: boolean,
  openOnly: boolean,
) {
  if (!canReadDashboardTeam(selectedTeamId, userTeamIds, isOrgAdmin)) return [];
  const query = supabase.from('work_orders')
    .select(`
      id, title, priority, status, created_date, due_date, due_date_has_time, created_by, assignee_id,
      assignee:profiles!work_orders_assignee_id_fkey(id,name),
      equipment:equipment!work_orders_equipment_id_fkey!inner(name)
    `)
    .eq('organization_id', organizationId)
    .eq('equipment.organization_id', organizationId)
    .order('created_date', { ascending: false })
    .order('id');
  const scoped = applySelectedTeamFilter(
    query, selectedTeamId, isOrgAdmin ? undefined : userTeamIds, 'equipment.team_id',
  );
  if (openOnly) scoped.not('status', 'in', '(completed,cancelled)');
  else scoped.limit(RECENT_ORDER_LIMIT + 1);
  const rows = openOnly ? await readPages(scoped) : await scoped.then(({ data, error }) => {
    if (error) throw error;
    return data ?? [];
  });
  return rows.map(row => ({
    ...row,
    createdDate: row.created_date,
    dueDate: row.due_date,
    equipmentName: row.equipment?.name,
    assigneeName: row.assignee_id ? row.assignee?.name || 'Assigned user' : null,
  }));
}

// ─── PM Compliance ──────────────────────────────────────────────────────────

export interface PMOverdueRow {
  id: string;
}

/**
 * Fetch preventative maintenance records and their overdue subset for a given
 * org. Queries the `preventative_maintenance` table (not work_orders) so that
 * the PM compliance donut chart reflects actual PM status distribution.
 */
export async function fetchPMComplianceData(
  organizationId: string,
  selectedTeamId: SelectedTeamId | undefined = null,
  userTeamIds: string[] = [],
  isOrgAdmin: boolean = false,
) {
  const twoYearsAgo = new Date();
  twoYearsAgo.setFullYear(twoYearsAgo.getFullYear() - 2);
  const cutoff = twoYearsAgo.toISOString();

  if (!canReadDashboardTeam(selectedTeamId, userTeamIds, isOrgAdmin)) return { rows: [], overdueRows: [] };
  const pmQuery = supabase.from('preventative_maintenance')
    .select('id, status, work_order_id, equipment_id, equipment!fk_pm_equipment!inner(team_id), work_orders!fk_pm_work_order(due_date,due_date_has_time,status)')
    .eq('organization_id', organizationId)
    .not('template_id', 'is', null)
    .gte('created_at', cutoff)
    .order('id');
  const allRows = await readPages(applySelectedTeamFilter(
    pmQuery, selectedTeamId, isOrgAdmin ? undefined : userTeamIds, 'equipment.team_id',
  ));
  const overdueRows: PMOverdueRow[] = allRows.filter(row =>
    (row.status === 'pending' || row.status === 'in_progress') &&
    row.work_orders && isOverdue(row.work_orders.due_date, row.work_orders.status, row.work_orders.due_date_has_time),
  ).map(row => ({ id: row.id }));

  return {
    rows: allRows.map(r => ({ id: r.id, status: r.status, workOrderId: r.work_order_id, equipmentId: r.equipment_id })),
    overdueRows,
  };
}

// ─── Equipment by Status ────────────────────────────────────────────────────

/** A single scoped list backs the status chart, recent machines and maintenance alerts. */
export async function fetchDashboardEquipment(
  organizationId: string,
  selectedTeamId: SelectedTeamId | undefined = null,
  userTeamIds: string[] = [],
  isOrgAdmin: boolean = false,
) {
  if (!canReadDashboardTeam(selectedTeamId, userTeamIds, isOrgAdmin)) return [];
  const query = supabase
    .from('equipment')
    .select('id, name, manufacturer, model, status, created_at')
    .is('service_released_at', null)
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: false })
    .order('id');
  return readPages(applySelectedTeamFilter(query, selectedTeamId, isOrgAdmin ? undefined : userTeamIds));
}

// ─── Cost Trend ─────────────────────────────────────────────────────────────

export interface CostRow {
  totalPriceCents: number;
  createdAt: string;
}

/**
 * Fetch work order costs for the last 12 months, scoped to an organisation
 * via an inner join on work_orders.organization_id.
 */
export async function fetchCostTrendData(
  organizationId: string,
  selectedTeamId: SelectedTeamId | undefined = null,
  userTeamIds: string[] = [],
  isOrgAdmin: boolean = false,
): Promise<CostRow[]> {
  const twelveMonthsAgo = new Date();
  twelveMonthsAgo.setMonth(twelveMonthsAgo.getMonth() - 12);

  if (!canReadDashboardTeam(selectedTeamId, userTeamIds, isOrgAdmin)) return [];
  const query = supabase
    .from('work_order_costs')
    .select('total_price_cents, created_at, work_orders!inner(organization_id, equipment!work_orders_equipment_id_fkey!inner(team_id))')
    .eq('work_orders.organization_id', organizationId)
    .gte('created_at', twelveMonthsAgo.toISOString())
    .order('created_at', { ascending: true })
    .order('id');
  const data = await readPages(applySelectedTeamFilter(
    query, selectedTeamId, isOrgAdmin ? undefined : userTeamIds, 'work_orders.equipment.team_id',
  ));

  return (data ?? []).map((row) => ({
    totalPriceCents: row.total_price_cents ?? 0,
    createdAt: row.created_at,
  }));
}

// ─── Dashboard Trends (issue #589) ──────────────────────────────────────────

export type TrendDirection = 'up' | 'down' | 'flat';

export interface StatTrend {
  /** Per-day values ordered oldest -> newest, length = requested days. */
  sparkline: number[];
  /** Integer percent change vs prior equal window, or null when prior = 0. */
  delta: number | null;
  direction: TrendDirection;
}

export interface DashboardTrends {
  totalEquipment: StatTrend;
  overdueWorkOrders: StatTrend;
  totalWorkOrders: StatTrend;
  needsAttention: StatTrend;
}

const emptyTrend = (days: number): StatTrend => ({
  sparkline: Array.from({ length: days }, () => 0),
  delta: null,
  direction: 'flat',
});

const emptyTrends = (days: number): DashboardTrends => ({
  totalEquipment: emptyTrend(days),
  overdueWorkOrders: emptyTrend(days),
  totalWorkOrders: emptyTrend(days),
  needsAttention: emptyTrend(days),
});

  /**
   * Fetch real historical trend data for the four dashboard KPIs via the
   * `get_dashboard_trends` RPC. Team scope and admin status are derived
   * entirely server-side from auth.uid() — no auth params are passed by the
   * caller (the RPC's SECURITY DEFINER contract prohibits caller-supplied
   * auth parameters).
   */
export async function fetchDashboardTrends(
    organizationId: string,
    days = 7,
    selectedTeamId: SelectedTeamId | undefined = null,
  ): Promise<DashboardTrends> {
    const { p_team_id, p_unassigned } = selectedTeamIdToRpcParams(selectedTeamId);
    const { data, error } = await supabase.rpc('get_dashboard_trends', {
      p_org_id: organizationId,
      p_days: days,
      // The RPC defaults p_team_id to NULL, so omitting it equals passing null.
      p_team_id: p_team_id ?? undefined,
      p_unassigned,
    });

  if (error) throw error;

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return emptyTrends(days);

  const toTrend = (
    series: number[] | null | undefined,
    delta: number | null | undefined,
    direction: string | null | undefined
  ): StatTrend => ({
    sparkline: Array.isArray(series) ? series.map((v) => Number(v) || 0) : Array.from({ length: days }, () => 0),
    delta: typeof delta === 'number' ? delta : null,
    direction:
      direction === 'up' || direction === 'down' || direction === 'flat'
        ? direction
        : 'flat',
  });

  return {
    totalEquipment: toTrend(
      row.total_equipment_series,
      row.total_equipment_delta,
      row.total_equipment_direction
    ),
    overdueWorkOrders: toTrend(
      row.overdue_work_series,
      row.overdue_work_delta,
      row.overdue_work_direction
    ),
    totalWorkOrders: toTrend(
      row.total_work_orders_series,
      row.total_work_orders_delta,
      row.total_work_orders_direction
    ),
    needsAttention: toTrend(
      row.needs_attention_series,
      row.needs_attention_delta,
      row.needs_attention_direction
    ),
  };
}

