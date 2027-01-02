/**
 * Work orders export data fetching.
 *
 * Intentionally separate from `_shared/reports/` (#1192): packet exports (Excel,
 * DOCX, Google Sheets/Docs) require enriched multi-table shapes — notes, costs,
 * PM checklists, status history — that Fleet Export Console CSV summaries do not.
 */

import { SupabaseClient } from "npm:@supabase/supabase-js@2.45.0";
import type { WorkOrderExcelFilters } from "./work-orders-export-data.ts";

/** A work order's team is its equipment's team; PostgREST may return the to-one embed as an object or a one-element array. */
export function embeddedEquipmentTeamId(
  equipment: { team_id: string | null } | Array<{ team_id: string | null }> | null | undefined,
): string | null {
  const row = Array.isArray(equipment) ? equipment[0] : equipment;
  return row?.team_id ?? null;
}

/** Resolve cost creator ids to profile names (profiles are org-visible via RLS). */
export async function fetchCostCreatorMap(
  supabase: SupabaseClient,
  costs: ReadonlyArray<{ created_by: string }>,
): Promise<Map<string, string>> {
  const costCreatorIds = [...new Set(costs.map(c => c.created_by))];
  if (costCreatorIds.length === 0) return new Map<string, string>();
  const costProfiles = await readRelated(costCreatorIds, batch =>
    supabase
      .from('profiles')
      .select('id, name', { count: 'exact' })
      .in('id', batch)
      .order('id'),
  );
  return new Map(
    costProfiles.map((p: { id: string; name: string }) => [p.id, p.name]),
  );
}

export const MAX_WORK_ORDERS = 5000;

type PagedQuery<T> = {
  range(from: number, to: number): PromiseLike<{
    data: T[] | null;
    error: { message: string } | null;
    count: number | null;
  }>;
};

// PostgREST can return fewer rows than requested. Verify exact totals instead
// of interpreting a short response or a failed lookup as an empty worksheet.
async function readPages<T>(query: PagedQuery<T>, limit?: number): Promise<T[]> {
  const rows: T[] = [];
  let total: number | undefined;
  do {
    const { data, count, error } = await query.range(rows.length, rows.length + 999);
    if (error || !data || count == null) throw new Error('Could not load all workbook records.');
    if (limit && count > limit) throw new Error('Choose a date range with at most 5,000 work orders.');
    if ((total !== undefined && count !== total) || (!data.length && count > rows.length)) {
      throw new Error('Records changed during export. Please try again.');
    }
    total = count;
    rows.push(...data);
  } while (rows.length < total);
  if (rows.length !== total) throw new Error('Incomplete workbook. Please try again.');
  return rows;
}

// Keep UUID lists within the request URL limit and bound concurrent requests.
async function readRelated<T>(ids: string[], query: (ids: string[]) => PagedQuery<T>): Promise<T[]> {
  const rows: T[] = [];
  const batch = 120;
  for (let i = 0; i < ids.length; i += batch * 4) {
    const pending: Promise<T[]>[] = [];
    for (let j = i; j < Math.min(ids.length, i + batch * 4); j += batch) {
      pending.push(readPages(query(ids.slice(j, j + batch))));
    }
    for (const page of await Promise.all(pending)) rows.push(...page);
  }
  return rows;
}

export interface WorkOrdersWithData {
  workOrders: Array<{
    id: string;
    title: string;
    description: string;
    status: string;
    priority: string;
    created_date: string;
    due_date: string | null;
    completed_date: string | null;
    assignee_name: string | null;
    has_pm: boolean;
    /** The work order's team is its equipment's team. */
    equipment_team_id: string | null;
    equipment_id: string | null;
  }>;
  notes: Array<{
    id: string;
    work_order_id: string;
    content: string;
    created_at: string;
    author_id: string;
    hours_worked: number | null;
    is_private: boolean;
    author_name: string;
    image_count: number;
  }>;
  costs: Array<{
    id: string;
    work_order_id: string;
    description: string;
    quantity: number;
    unit_price_cents: number;
    total_price_cents: number | null;
    inventory_item_id: string | null;
    created_at: string;
    created_by: string;
    created_by_name: string;
  }>;
  pmData: Array<{
    work_order_id: string;
    status: string | null;
    completed_at: string | null;
    notes: string | null;
    checklist_data: unknown;
  }>;
  history: Array<{
    work_order_id: string;
    old_status: string | null;
    new_status: string;
    changed_at: string;
    reason: string | null;
    profiles: { name: string } | null;
  }>;
  equipmentMap: Map<string, {
    id: string;
    name: string;
    customer_id: string | null;
    customer_name: string;
    manufacturer: string | null;
    model: string | null;
    serial_number: string | null;
    location: string | null;
    status: string;
  }>;
  teamMap: Map<string, string>;
}

export async function fetchWorkOrdersWithData(
  supabase: SupabaseClient,
  organizationId: string,
  filters: WorkOrderExcelFilters
): Promise<WorkOrdersWithData> {
  let query = supabase
    .from('work_orders')
    .select(`
      id,
      title,
      description,
      status,
      priority,
      created_date,
      due_date,
      completed_date,
      assignee_name,
      has_pm,
      equipment_id,
      equipment:equipment!work_orders_equipment_id_fkey${filters.teamId ? '!inner' : ''} (team_id)
    `, { count: 'exact' })
    .eq('organization_id', organizationId);

  // Apply filters
  if (filters.status) {
    query = query.eq('status', filters.status);
  }
  if (filters.workOrderId) {
    query = query.eq('id', filters.workOrderId);
  }
  if (filters.teamId) {
    query = query.eq('equipment.team_id', filters.teamId);
  }
  if (filters.priority) {
    query = query.eq('priority', filters.priority);
  }
  if (filters.assigneeId) {
    query = query.eq('assignee_id', filters.assigneeId);
  }

  // Apply date filters
  const dateField = filters.dateField || 'created_date';
  if (filters.dateRange?.from) {
    query = query.gte(dateField, filters.dateRange.from);
  }
  if (filters.dateRange?.to) {
    query = query.lte(dateField, filters.dateRange.to);
  }

  query = query.order('created_date', { ascending: false }).order('id');

  const workOrderRows = await readPages(query, MAX_WORK_ORDERS);
  const workOrders = (workOrderRows ?? []).map(({ equipment, ...wo }) => ({
    ...wo,
    equipment_team_id: embeddedEquipmentTeamId(equipment),
  }));

  if (workOrders.length === 0) {
    return {
      workOrders: [],
      notes: [],
      costs: [],
      pmData: [],
      history: [],
      equipmentMap: new Map(),
      teamMap: new Map(),
    };
  }

  const workOrderIds = workOrders.map(wo => wo.id);

  // Fetch equipment data separately
  const equipmentIds = [...new Set(workOrders.map(wo => wo.equipment_id).filter(Boolean))];
  let equipmentMap = new Map<string, { id: string; name: string; customer_id: string | null; customer_name: string; manufacturer: string | null; model: string | null; serial_number: string | null; location: string | null; status: string }>();
  if (equipmentIds.length > 0) {
    const equipmentData = await readRelated(equipmentIds, batch =>
      supabase
        .from('equipment')
        .select('id, name, customer_id, manufacturer, model, serial_number, location, status', { count: 'exact' })
        .in('id', batch)
        .eq('organization_id', organizationId)
        .order('id'),
    );

    const customerIds = [...new Set(equipmentData.map(e => e.customer_id).filter(Boolean))];
    let customerNameMap = new Map<string, string>();
    if (customerIds.length > 0) {
      const customerData = await readRelated(customerIds, batch =>
        supabase
          .from('customers')
          .select('id, name', { count: 'exact' })
          .eq('organization_id', organizationId)
          .in('id', batch)
          .order('id'),
      );
      customerNameMap = new Map(customerData.map(c => [c.id, c.name]));
    }

    equipmentMap = new Map(equipmentData.map(e => [
      e.id,
      {
        ...e,
        customer_name: e.customer_id ? (customerNameMap.get(e.customer_id) || '') : '',
      },
    ]));
  }

  // Fetch teams data separately
  // Defense in depth: teams table has organization_id column, so we add explicit filter
  const teamIds = [...new Set(workOrders.map(wo => wo.equipment_team_id).filter((id): id is string => !!id))];
  let teamMap = new Map<string, string>();
  if (teamIds.length > 0) {
    const teamsData = await readRelated(teamIds, batch =>
      supabase
        .from('teams')
        .select('id, name', { count: 'exact' })
        .in('id', batch)
        .eq('organization_id', organizationId)
        .order('id'),
    );
    teamMap = new Map(teamsData.map(t => [t.id, t.name]));
  }

  // Fetch notes
  // Defense in depth: work_order_notes table does not have organization_id column.
  // Security is ensured by: (1) workOrderIds are already filtered by organization_id above,
  // and (2) RLS policies on work_order_notes enforce access through work_order ownership.
  const notes = await readRelated(workOrderIds, batch =>
    supabase
      .from('work_order_notes')
      .select('id, work_order_id, content, created_at, author_id, hours_worked, is_private', { count: 'exact' })
      .in('work_order_id', batch)
      .eq('is_private', false)
      .order('created_at', { ascending: true })
      .order('id'),
  );

  // Get author names
  const authorIds = [...new Set(notes.map(n => n.author_id))];
  let authorMap = new Map<string, string>();
  if (authorIds.length > 0) {
    const profiles = await readRelated(authorIds, batch =>
      supabase
        .from('profiles')
        .select('id, name', { count: 'exact' })
        .in('id', batch)
        .order('id'),
    );
    authorMap = new Map(profiles.map(p => [p.id, p.name]));
  }

  // Fetch image counts
  // Defense in depth: work_order_images table does not have organization_id column.
  // Security is ensured by: (1) workOrderIds are already filtered by organization_id above,
  // and (2) RLS policies on work_order_images enforce access through work_order ownership.
  const images = await readRelated(workOrderIds, batch =>
    supabase
      .from('work_order_images')
      .select('note_id', { count: 'exact' })
      .in('work_order_id', batch)
      .order('id'),
  );

  const imageCountMap = new Map<string, number>();
  images.forEach(img => {
    if (img.note_id) {
      imageCountMap.set(img.note_id, (imageCountMap.get(img.note_id) || 0) + 1);
    }
  });

  // Fetch costs
  // Defense in depth: work_order_costs table does not have organization_id column.
  // Security is ensured by: (1) workOrderIds are already filtered by organization_id above,
  // and (2) RLS policies on work_order_costs enforce access through work_order ownership.
  const costs = await readRelated(workOrderIds, batch =>
    supabase
      .from('work_order_costs')
      .select('id, work_order_id, description, quantity, unit_price_cents, total_price_cents, inventory_item_id, created_at, created_by', { count: 'exact' })
      .in('work_order_id', batch)
      .order('created_at', { ascending: true })
      .order('id'),
  );

  // Get cost creator names
  const costCreatorMap = await fetchCostCreatorMap(supabase, costs);

  // Fetch PM data
  // Defense in depth: preventative_maintenance has organization_id column, so we add explicit filter
  const pmData = await readRelated(workOrderIds, batch =>
    supabase
      .from('preventative_maintenance')
      .select('work_order_id, status, completed_at, notes, checklist_data', { count: 'exact' })
      .eq('organization_id', organizationId)
      .in('work_order_id', batch)
      .order('id'),
  );

  // Fetch status history
  // Defense in depth: work_order_status_history table does not have organization_id column.
  // Security is ensured by: (1) workOrderIds are already filtered by organization_id above,
  // and (2) RLS policies on work_order_status_history enforce access through work_order ownership.
  const history = await readRelated(workOrderIds, batch =>
    supabase
      .from('work_order_status_history')
      .select(`
        work_order_id,
        old_status,
        new_status,
        changed_at,
        reason,
        profiles:changed_by (
          name
        )
      `, { count: 'exact' })
      .in('work_order_id', batch)
      .order('changed_at', { ascending: true })
      .order('id'),
  );

  return {
    workOrders,
    notes: notes.map(n => ({
      ...n,
      author_name: authorMap.get(n.author_id) || 'Unknown',
      image_count: imageCountMap.get(n.id) || 0,
    })),
    costs: costs.map(c => ({
      ...c,
      created_by_name: costCreatorMap.get(c.created_by) || 'Unknown',
    })),
    pmData,
    history: history.map(row => ({
      ...row,
      profiles: Array.isArray(row.profiles) ? row.profiles[0] ?? null : row.profiles,
    })),
    equipmentMap,
    teamMap,
  };
}
