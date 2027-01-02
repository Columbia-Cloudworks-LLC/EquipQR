import { overdueDatePredicate } from '@/features/work-orders/utils/workOrderSupabaseFilters';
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

export type DashboardOrderScope = 'high' | { field: 'assignee_id' | 'created_by'; userId: string };

/** Both the recent and priority widgets use one extra row to detect more matches. */
export async function fetchDashboardOrders(
  organizationId: string,
  selectedTeamId: SelectedTeamId | undefined,
  userTeamIds: string[],
  isOrgAdmin: boolean,
  openOnly: boolean,
  scope?: DashboardOrderScope,
) {
  if (!canReadDashboardTeam(selectedTeamId, userTeamIds, isOrgAdmin)) return [];

  const read = async (overdue: boolean, personal?: DashboardOrderScope) => {
    const query = supabase.from('work_orders')
      .select('id, title, priority, status, created_date, due_date, due_date_has_time, created_by, assignee_id, assignee:profiles!work_orders_assignee_id_fkey(id,name), equipment:equipment!work_orders_equipment_id_fkey!inner(name)')
      .eq('organization_id', organizationId)
      .eq('equipment.organization_id', organizationId);
    applySelectedTeamFilter(query, selectedTeamId, isOrgAdmin ? undefined : userTeamIds, 'equipment.team_id');
    if (openOnly) {
      query.not('status', 'in', '(completed,cancelled)');
      if (personal === 'high') query.eq('priority', 'high');
      else if (personal) query.eq(personal.field, personal.userId);
      if (overdue) query.or(overdueDatePredicate(new Date()));
      // work_order_priority is an ordered Postgres enum (low, medium, high).
      query.order('priority', { ascending: false });
    }
    const { data, error } = await query.order('created_date', { ascending: false, nullsFirst: false })
      .order('id').limit(RECENT_ORDER_LIMIT + 1);
    if (error) throw error;
    return data ?? [];
  };

  // The first six overdue and first six overall contain the entire top six.
  // Never page the whole backlog or truncate before applying the personal filter.
  const topOpen = async (filter?: DashboardOrderScope) => {
    const [late, first] = await Promise.all([read(true, filter), read(false, filter)]);
    return [...new Map([...late, ...first].map(order => [order.id, order])).values()].slice(0, RECENT_ORDER_LIMIT + 1);
  };
  let rows = openOnly ? await topOpen(scope) : await read(false);
  if (openOnly && typeof scope === 'object' && !rows.length) rows = await topOpen();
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
  ), row => row.id);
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
    .select('id, name, manufacturer, model, status, created_at, team_id')
    .is('service_released_at', null)
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: false })
    .order('id');
  return readPages(applySelectedTeamFilter(query, selectedTeamId, isOrgAdmin ? undefined : userTeamIds), row => row.id);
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
    .select('id, total_price_cents, created_at, work_orders!inner(organization_id, equipment!work_orders_equipment_id_fkey!inner(team_id))')
    .eq('work_orders.organization_id', organizationId)
    .gte('created_at', twelveMonthsAgo.toISOString())
    .order('created_at', { ascending: true })
    .order('id');
  const data = await readPages(applySelectedTeamFilter(
    query, selectedTeamId, isOrgAdmin ? undefined : userTeamIds, 'work_orders.equipment.team_id',
  ), row => row.id);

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
  totalEquipment?: StatTrend;
  totalWorkOrders: StatTrend;
}

/** Use the same unreleased machines as the dashboard. The RPC includes archived machines. */
export function equipmentCreationTrend(
  equipment: readonly { created_at: string | null }[],
  days: number,
  now: number,
): StatTrend {
  const dayMs = 86400000;
  const start = Math.floor(now / dayMs) - days + 1;
  let baseline = 0;
  let current = 0;
  let prior = 0;
  const additions = Array<number>(days).fill(0);
  for (const machine of equipment) {
    if (!machine.created_at) continue;
    const index = Math.floor(Date.parse(machine.created_at) / dayMs) - start;
    if (index < 0) {
      baseline++;
      if (index >= -days) prior++;
    } else if (index < days) {
      additions[index]++;
      current++;
    }
  }
  return {
    sparkline: additions.map(count => (baseline += count)),
    delta: prior ? Math.round((current - prior) * 100 / prior) : null,
    direction: current === prior ? 'flat' : current > prior ? 'up' : 'down',
  };
}

/** Work-order history includes orders on released equipment, just like the order list. */
export async function fetchDashboardTrends(
  organizationId: string,
  days = 7,
  selectedTeamId: SelectedTeamId | undefined = null,
): Promise<StatTrend> {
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
  if (!row) throw new Error('Work order trends are unavailable.');
  const direction = row.total_work_orders_direction;
  return {
    sparkline: row.total_work_orders_series.map(Number),
    delta: row.total_work_orders_delta ?? null,
    direction: direction === 'up' || direction === 'down' ? direction : 'flat',
  };
}
