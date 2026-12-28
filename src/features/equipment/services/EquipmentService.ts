import { ApiResponse, PaginationParams, FilterParams } from '@/services/base/BaseService';
import { supabase } from '@/integrations/supabase/client';
import type { Tables, TablesInsert } from '@/integrations/supabase/types';
import { logger } from '@/utils/logger';
import { getAuthClaims } from '@/lib/authClaims';
import { withResolvedEquipmentImages } from '@/services/imageUploadService';
import {
  createServiceErrorResponse,
  createServiceSuccessResponse,
} from '@/services/serviceResponseHelpers';
import { applySupabasePaginationRange } from '@/services/supabaseQueryPagination';
import {
  batchUpdateRowResult,
  collectBatchMutationResults,
} from '@/services/batchMutationResultHelpers';
import { queryOrgScopedEquipmentScans } from '@/services/equipmentOrgScopedQueries';
import { flattenAndResolveEquipmentImages } from '@/features/equipment/utils/equipmentTeamFlatten';
import { applySelectedTeamFilter } from '@/features/dashboard/utils/dashboardTeamScope';
import type { SelectedTeamId } from '@/contexts/selected-team-context';

// Use Supabase types for Equipment
export type Equipment = Tables<'equipment'>;

// Extended equipment type with team info for display purposes.
// `team` is the raw join shape returned by Supabase; `team_name` is the
// flattened convenience field every UI consumer reads (EquipmentCard,
// EquipmentTable). The service layer is responsible for populating
// `team_name` from `team.name` so consumers never have to do the lookup.
export interface EquipmentTeamSummary {
  id: string;
  name: string;
  description?: string | null;
  location_address?: string | null;
  location_city?: string | null;
  location_state?: string | null;
  location_country?: string | null;
  location_lat?: number | null;
  location_lng?: number | null;
  override_equipment_location?: boolean | null;
}

export interface EquipmentWithTeam extends Equipment {
  team?: EquipmentTeamSummary | null;
  team_name?: string;
}

/**
 * Lightweight equipment row for selector / offline-merge / dropdown use cases.
 *
 * `EquipmentService.getSummaries` returns this projection. It MUST stay narrow
 * (no large JSON or text columns) so it can be loaded over Slow 4G connections
 * without paying the cost of `select('*')` for every equipment row in the org.
 *
 * Consumers that need the full row should use `useEquipmentById` for the
 * specific record they care about — it shares the same `equipment` cache root.
 */
export interface EquipmentSummary {
  id: string;
  organization_id: string;
  name: string;
  manufacturer: string | null;
  model: string | null;
  serial_number: string | null;
  status: Equipment['status'];
  team_id: string | null;
  location: string | null;
  image_url: string | null;
  working_hours: number | null;
  last_maintenance: string | null;
  /**
   * Subset of the `last_known_location` JSON column. The DB column stores
   * arbitrary JSON (it's used by both scan-location and reverse-geocode
   * payloads), but selectors only ever read `.name`. Narrowing here keeps
   * downstream consumers honest without losing flexibility — anything that
   * needs lat/lng must use `useEquipmentById` to get the full row.
   */
  last_known_location: { name?: string } | null;
  team?: { id: string; name: string } | null;
  team_name?: string;
  /** Current default PM template so bulk-assign pickers can mark records already covered. */
  default_pm_template_id: string | null;
}

/**
 * Team filter for team-scoped equipment reads. `undefined` means no team filter
 * (org admins, or callers that don't pass memberships); an empty array means the
 * user belongs to no teams and must see no equipment.
 */
function teamScopedIds(options: { userTeamIds?: string[]; isOrgAdmin?: boolean }): string[] | undefined {
  return options.userTeamIds !== undefined && !options.isOrgAdmin ? options.userTeamIds : undefined;
}

export interface EquipmentServiceFilters extends FilterParams {
  status?: Equipment['status'];
  location?: string;
  manufacturer?: string;
  model?: string;
  team_id?: string | null;
  // Team-based access control
  userTeamIds?: string[];
  isOrgAdmin?: boolean;
}

/**
 * Extended filter shape used by the dense equipment list page. Mirrors the
 * UI's `EquipmentFilterState` shape one-for-one so the server query can do the
 * filtering work that used to happen in the browser.
 */
export interface EquipmentListFilters {
  /** Free-text search across name, manufacturer, model, serial, location. */
  search?: string;
  /**
   * One of `'active'`, `'maintenance'`, `'inactive'`, the sentinel
   * `'out_of_service'` (= maintenance + inactive), or `undefined` for "all".
   */
  status?: Equipment['status'] | 'out_of_service' | 'archived';
  manufacturer?: string;
  location?: string;
  /**
   * One of a real team UUID, the sentinel `'unassigned'`, `'all'`, or
   * `undefined` for "all teams".
   */
  team?: string;
  /** ISO date (yyyy-mm-dd) or empty string. Filters `last_maintenance`. */
  maintenanceDateFrom?: string;
  maintenanceDateTo?: string;
  installationDateFrom?: string;
  installationDateTo?: string;
  /** When true, filters to rows whose warranty_expiration is within 30 days. */
  warrantyExpiring?: boolean;
  // Team-based access control (RBAC) — populated by the page.
  userTeamIds?: string[];
  isOrgAdmin?: boolean;
}

/**
 * Columns projected by `EquipmentService.getFilteredList`. It deliberately skips
 * wide/rarely-needed columns (e.g. `last_known_location`, assigned-location
 * fields), so list rows are narrower than a full `EquipmentWithTeam`.
 */
export type EquipmentListRow = Pick<
  Equipment,
  | 'id'
  | 'organization_id'
  | 'name'
  | 'manufacturer'
  | 'model'
  | 'serial_number'
  | 'status'
  | 'service_released_at'
  | 'team_id'
  | 'location'
  | 'image_url'
  | 'working_hours'
  | 'last_maintenance'
  | 'installation_date'
  | 'warranty_expiration'
  | 'custom_attributes'
  | 'created_at'
  | 'updated_at'
> & {
  team?: EquipmentTeamSummary | null;
  team_name?: string;
};

export interface EquipmentListResult {
  data: EquipmentListRow[];
  /** Total rows matching `filters` (NOT the page slice). Drives pagination. */
  count: number;
}

/**
 * Page size cap. Defends against a misconfigured caller asking for an
 * unbounded scan (which on a 10k-row org would defeat the entire purpose
 * of moving filtering server-side).
 */
const MAX_LIST_PAGE_SIZE = 200;

/** Structural slice of the Supabase filter builder used by the list-filter helpers. */
type EquipmentListQuery<Q> = {
  gte: (column: string, value: string) => Q;
  lte: (column: string, value: string) => Q;
  not: (column: string, operator: string, value: null) => Q;
};
type EquipmentListPagination = {
  page?: number;
  pageSize?: number;
  sortField?: string;
  sortDirection?: 'asc' | 'desc';
};

function normalizeEquipmentListPagination(pagination: EquipmentListPagination) {
  const page = Math.max(1, pagination.page ?? 1);
  const pageSize = Math.min(MAX_LIST_PAGE_SIZE, Math.max(1, pagination.pageSize ?? 10));

  return { page, pageSize };
}

function hasRestrictedTeamAccess(
  filters: EquipmentListFilters,
): filters is EquipmentListFilters & { userTeamIds: string[] } {
  return filters.userTeamIds !== undefined && !filters.isOrgAdmin;
}

function hasNoEquipmentListAccess(filters: EquipmentListFilters): boolean {
  return hasRestrictedTeamAccess(filters) && filters.userTeamIds.length === 0;
}

function getEquipmentSearchPattern(search: EquipmentListFilters['search']): string | null {
  const term = search?.trim().replace(/[,()]/g, ' ');
  return term ? `%${term}%` : null;
}

function buildEquipmentSearchFilter(pattern: string): string {
  return [
    `name.ilike.${pattern}`,
    `manufacturer.ilike.${pattern}`,
    `model.ilike.${pattern}`,
    `serial_number.ilike.${pattern}`,
    `location.ilike.${pattern}`,
  ].join(',');
}

function isSpecificEquipmentFilter(value: string | undefined): value is string {
  return Boolean(value && value !== 'all');
}

function applyEquipmentListDateFilters<Q extends EquipmentListQuery<Q>>(
  query: Q,
  filters: EquipmentListFilters,
): Q {
  let nextQuery = query;

  if (filters.maintenanceDateFrom) {
    nextQuery = nextQuery.gte('last_maintenance', filters.maintenanceDateFrom);
  }
  if (filters.maintenanceDateTo) {
    nextQuery = nextQuery.lte('last_maintenance', filters.maintenanceDateTo);
  }
  if (filters.installationDateFrom) {
    nextQuery = nextQuery.gte('installation_date', filters.installationDateFrom);
  }
  if (filters.installationDateTo) {
    nextQuery = nextQuery.lte('installation_date', filters.installationDateTo);
  }

  return nextQuery;
}

function getWarrantyExpirationWindow(now = new Date()) {
  const thirtyDaysFromNow = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  return {
    todayDate: now.toISOString().slice(0, 10),
    thirtyDaysDate: thirtyDaysFromNow.toISOString().slice(0, 10),
  };
}

function applyWarrantyExpiringFilter<Q extends EquipmentListQuery<Q>>(
  query: Q,
  filters: EquipmentListFilters,
): Q {
  if (!filters.warrantyExpiring) {
    return query;
  }

  const { todayDate, thirtyDaysDate } = getWarrantyExpirationWindow();

  return query
    .not('warranty_expiration', 'is', null)
    .gte('warranty_expiration', todayDate)
    .lte('warranty_expiration', thirtyDaysDate);
}

function getEquipmentListSort(pagination: EquipmentListPagination) {
  return {
    sortField: pagination.sortField ?? 'name',
    sortDirection: pagination.sortDirection ?? 'asc',
  };
}

function getEquipmentListRange(page: number, pageSize: number) {
  const from = (page - 1) * pageSize;
  return { from, to: from + pageSize - 1 };
}

export type EquipmentCreateData = Omit<TablesInsert<'equipment'>, 'id' | 'created_at' | 'updated_at' | 'organization_id' | 'service_released_at'>;

export type EquipmentUpdateData = Partial<Omit<Equipment, 'id' | 'created_at' | 'updated_at' | 'organization_id' | 'service_released_at'>>;

/**
 * Minimal data for quick equipment creation during work order creation.
 * Name is provided but can be auto-generated from manufacturer + model.
 */
export interface QuickEquipmentCreateData {
  manufacturer: string;
  model: string;
  serial_number: string;
  working_hours?: number | null;
  team_id: string;
  name: string;
}

/**
 * Minimal existing-equipment projection returned by `findBySerial`. Used by the
 * create form to warn an operator that a record with the same serial number
 * already exists in the org (non-blocking) and by the offline queue processor
 * to replay a create idempotently when the record already landed server-side.
 */
export interface DuplicateEquipmentMatch {
  id: string;
  name: string;
  manufacturer: string | null;
  model: string | null;
  serial_number: string | null;
  status: Equipment['status'];
  team_id: string | null;
  team_name: string | null;
}

export interface EquipmentScan extends Tables<'scans'> {
  scannedByName?: string;
}

export interface EquipmentWorkOrder extends Tables<'work_orders'> {
  assigneeName?: string;
  equipmentName?: string;
}

/**
 * Maximum number of concurrent per-row Supabase updates issued by
 * `EquipmentService.batchUpdate`. Bulk saves chunk into batches of this size
 * and run sequentially across chunks to avoid rate limiting and network
 * saturation on large bulk-edit payloads (#627).
 */
const BATCH_UPDATE_CONCURRENCY = 10;

/**
 * Equipment Service using static methods pattern
 * 
 * This service uses static methods rather than instance methods to avoid the need
 * for service instantiation. All methods require organizationId as the first parameter
 * for security and multi-tenancy support.
 * 
 * Note: This differs from other services (e.g., WorkOrderService) which extend BaseService
 * and use instance methods. The static pattern was chosen to simplify the API and make
 * organizationId explicitly required for all operations.
 */
export class EquipmentService {
  /**
   * Get all equipment for an organization with optional filters and team-based access control
   * Uses optimized single query approach
   */
  static async getAll(
    organizationId: string,
    filters: EquipmentServiceFilters = {},
    pagination: PaginationParams = {}
  ): Promise<ApiResponse<EquipmentWithTeam[]>> {
    try {
      let query = supabase
        .from('equipment')
        .select('*, team:team_id(id, name)')
        .eq('organization_id', organizationId)
        .is('service_released_at', null);

      // Apply team-based filtering if user is not org admin
      if (filters.userTeamIds !== undefined && !filters.isOrgAdmin) {
        if (filters.userTeamIds.length > 0) {
          query = query.in('team_id', filters.userTeamIds);
        } else {
          // Users with no team memberships see no equipment
          return createServiceSuccessResponse([]);
        }
      }

      // Apply filters
      if (filters.status) {
        query = query.eq('status', filters.status);
      }
      if (filters.location) {
        query = query.ilike('location', `%${filters.location}%`);
      }
      if (filters.manufacturer) {
        query = query.ilike('manufacturer', `%${filters.manufacturer}%`);
      }
      if (filters.model) {
        query = query.ilike('model', `%${filters.model}%`);
      }
      if (filters.team_id !== undefined) {
        if (filters.team_id === null) {
          query = query.is('team_id', null);
        } else {
          query = query.eq('team_id', filters.team_id);
        }
      }

      // Apply sorting
      if (pagination.sortBy) {
        query = query.order(pagination.sortBy, { 
          ascending: pagination.sortOrder !== 'desc' 
        });
      } else {
        query = query.order('name', { ascending: true });
      }

      query = applySupabasePaginationRange(query, pagination);

      const { data, error } = await query;

      if (error) {
        logger.error('Error fetching equipment:', error);
        return createServiceErrorResponse(error, 'EquipmentService error');
      }

      const resolved = await flattenAndResolveEquipmentImages(data || []);
      return createServiceSuccessResponse(resolved);
    } catch (error) {
      return createServiceErrorResponse(error, 'EquipmentService error');
    }
  }

  /**
   * Lightweight per-org equipment summaries for selectors, offline merge, and
   * dropdown / autocomplete use cases. Projects only the columns those surfaces
   * need so the payload stays small on Slow 4G — this is the difference between
   * a 50 KB and a 500 KB response on large fleets.
   *
   * The shape is intentionally a superset of `EquipmentSelectorItem` so the
   * existing work-order equipment selector and inventory item selectors can
   * consume it directly.
   */
  static async getSummaries(
    organizationId: string,
    options: { userTeamIds?: string[]; isOrgAdmin?: boolean } = {}
  ): Promise<ApiResponse<EquipmentSummary[]>> {
    try {
      const teamIds = teamScopedIds(options);
      if (teamIds?.length === 0) {
        return createServiceSuccessResponse([]);
      }

      let query = supabase
        .from('equipment')
        .select(
          'id, organization_id, name, manufacturer, model, serial_number, status, team_id, location, image_url, working_hours, last_maintenance, last_known_location, default_pm_template_id, team:team_id(id, name)'
        )
        .eq('organization_id', organizationId)
        .is('service_released_at', null)
        .order('name', { ascending: true });

      if (teamIds) {
        query = query.in('team_id', teamIds);
      }

      const { data, error } = await query;

      if (error) {
        logger.error('Error fetching equipment summaries:', error);
        return createServiceErrorResponse(error, 'EquipmentService error');
      }

      const flattened: EquipmentSummary[] = (data || []).map(row => ({
        id: row.id,
        organization_id: row.organization_id,
        name: row.name,
        manufacturer: row.manufacturer,
        model: row.model,
        serial_number: row.serial_number,
        status: row.status,
        team_id: row.team_id,
        location: row.location ?? null,
        image_url: row.image_url ?? null,
        working_hours: row.working_hours ?? null,
        last_maintenance: row.last_maintenance ?? null,
        last_known_location:
          row.last_known_location && typeof row.last_known_location === 'object' && !Array.isArray(row.last_known_location)
            ? (row.last_known_location as { name?: string })
            : null,
        team: row.team as { id: string; name: string } | null,
        team_name: (row.team as { name?: string } | null | undefined)?.name ?? undefined,
        default_pm_template_id: row.default_pm_template_id ?? null,
      }));

      return createServiceSuccessResponse(flattened);
    } catch (error) {
      return createServiceErrorResponse(error, 'EquipmentService error');
    }
  }

  /** Use the list predicates on every page, including the released archive. */
  static async getExportDetails(
    organizationId: string,
    filters: EquipmentListFilters,
  ): Promise<ApiResponse<EquipmentListRow[]>> {
    const rows: EquipmentListRow[] = [];
    const ids = new Set<string>();
    let page = 1;
    let expected: number | undefined;
    do {
      const result = await EquipmentService.getFilteredList(organizationId, filters, {
        page, pageSize: MAX_LIST_PAGE_SIZE, sortField: 'id', sortDirection: 'asc',
      }, false);
      if (!result.success || !result.data) {
        return createServiceErrorResponse(new Error('Could not load equipment for export'), 'EquipmentService error');
      }
      const batch = result.data;
      expected ??= batch.count;
      for (const row of batch.data) ids.add(row.id);
      rows.push(...batch.data);
      if (batch.count !== expected || ids.size !== rows.length ||
        (rows.length < expected && batch.data.length < MAX_LIST_PAGE_SIZE)) {
        return createServiceErrorResponse(new Error('Equipment changed during export'), 'EquipmentService error');
      }
      page++;
    } while (rows.length < expected);
    return createServiceSuccessResponse(rows);
  }

  /**
   * Server-paginated, server-filtered equipment list for the dense list
   * page (`/dashboard/equipment`). Returns `{ data, count }` where `count`
   * is the total rows matching the filter (NOT the slice) so pagination
   * controls have everything they need without a second round trip.
   *
   * This replaces the previous flow where `useEquipmentFiltering` fetched
   * the entire org and filtered/sorted/sliced in memory — over Slow 4G on
   * a 500-piece fleet, the old flow shipped ~500 rows × ~30 columns even
   * when the user only saw 10. The new flow ships at most `limit` rows.
   */
  static async getFilteredList(
    organizationId: string,
    filters: EquipmentListFilters = {},
    pagination: EquipmentListPagination = {},
    resolveImages = true,
  ): Promise<ApiResponse<EquipmentListResult>> {
    try {
      const { page, pageSize } = normalizeEquipmentListPagination(pagination);

      let query = supabase
        .from('equipment')
        .select(
          'id, organization_id, name, manufacturer, model, serial_number, status, service_released_at, team_id, location, image_url, working_hours, last_maintenance, installation_date, warranty_expiration, custom_attributes, created_at, updated_at, team:team_id(id, name)',
          { count: 'exact' },
        )
        .eq('organization_id', organizationId);

      // Team-based access control (RBAC). When the user is NOT an org admin
      // and has no team memberships, return an empty page short-circuit so
      // we don't issue a query that the DB would happily answer with zero
      // rows but that still costs a round trip.
      if (hasNoEquipmentListAccess(filters)) {
        return createServiceSuccessResponse({ data: [], count: 0 });
      }
      if (hasRestrictedTeamAccess(filters)) {
        query = query.in('team_id', filters.userTeamIds);
      }

      // Free-text search: PostgREST `or()` matches across columns. Names,
      // manufacturers, models, serial numbers and locations are all the
      // operator-friendly identifiers a technician will type.
      const searchPattern = getEquipmentSearchPattern(filters.search);
      if (searchPattern) {
        query = query.or(buildEquipmentSearchFilter(searchPattern));
      }

      // Filter on the server so the total and every page match the selected fleet.
      query = filters.status === 'archived'
        ? query.not('service_released_at', 'is', null)
        : query.is('service_released_at', null);
      if (filters.status === 'out_of_service') {
        query = query.in('status', ['maintenance', 'inactive']);
      } else if (filters.status && filters.status !== 'archived') {
        query = query.eq('status', filters.status);
      }

      if (isSpecificEquipmentFilter(filters.manufacturer)) {
        query = query.eq('manufacturer', filters.manufacturer);
      }
      if (isSpecificEquipmentFilter(filters.location)) {
        query = query.eq('location', filters.location);
      }
      if (filters.team === 'unassigned') {
        query = query.is('team_id', null);
      } else if (isSpecificEquipmentFilter(filters.team)) {
        query = query.eq('team_id', filters.team);
      }

      query = applyEquipmentListDateFilters(query, filters);
      query = applyWarrantyExpiringFilter(query, filters);

      const { sortField, sortDirection } = getEquipmentListSort(pagination);
      query = query.order(sortField === 'team_name' ? 'team(name)' : sortField, {
        ascending: sortDirection !== 'desc', nullsFirst: false,
      }).order('id');

      const { from, to } = getEquipmentListRange(page, pageSize);
      query = query.range(from, to);

      const { data, error, count } = await query;

      if (error) {
        logger.error('Error fetching paginated equipment list:', error);
        return createServiceErrorResponse(error, 'EquipmentService error');
      }

      const resolved = resolveImages
        ? await flattenAndResolveEquipmentImages(data || [])
        : (data ?? []).map(row => ({ ...row, team_name: row.team?.name }));
      return createServiceSuccessResponse({ data: resolved, count: count ?? resolved.length });
    } catch (error) {
      return createServiceErrorResponse(error, 'EquipmentService error');
    }
  }

  /**
   * Get equipment by ID with organization validation
   */
  static async getById(
    organizationId: string,
    id: string,
    options: { userTeamIds?: string[]; isOrgAdmin?: boolean } = {},
  ): Promise<ApiResponse<EquipmentWithTeam>> {
    try {
      if (options.userTeamIds !== undefined && !options.isOrgAdmin && options.userTeamIds.length === 0) {
        return createServiceErrorResponse(new Error('Equipment not found'), 'EquipmentService error');
      }

      let query = supabase
        .from('equipment')
        .select(`
          *,
          team:team_id(
            id,
            name,
            description,
            location_address,
            location_city,
            location_state,
            location_country,
            location_lat,
            location_lng,
            override_equipment_location
          )
        `)
        .eq('id', id)
        .eq('organization_id', organizationId);

      if (options.userTeamIds !== undefined && !options.isOrgAdmin) {
        query = query.in('team_id', options.userTeamIds);
      }

      const { data, error } = await query.single();

      if (error) {
        logger.error('Error fetching equipment by ID:', error);
        return createServiceErrorResponse(error, 'EquipmentService error');
      }

      if (!data) {
        return createServiceErrorResponse(new Error('Equipment not found'), 'EquipmentService error');
      }

      const flattened: EquipmentWithTeam = {
        ...(data as EquipmentWithTeam),
        team_name: (data.team as { name?: string } | null | undefined)?.name ?? undefined,
      };

      const resolved = await withResolvedEquipmentImages([flattened]);
      return createServiceSuccessResponse(resolved[0]);
    } catch (error) {
      return createServiceErrorResponse(error, 'EquipmentService error');
    }
  }

  /**
   * Every equipment record the user can see, in the same shape `getById`
   * returns, fetched a page at a time. Used to save full records on the
   * device ahead of time so a machine opens with no signal even if its
   * record was never opened before. Not for rendering lists: use
   * `getSummaries` / `getFilteredList` for those.
   */
  static async getAllFullRecords(
    organizationId: string,
    options: { userTeamIds?: string[]; isOrgAdmin?: boolean } = {},
  ): Promise<ApiResponse<EquipmentWithTeam[]>> {
    try {
      const teamIds = teamScopedIds(options);
      if (teamIds?.length === 0) {
        return createServiceSuccessResponse([]);
      }

      const pageSize = 200;
      const rows: EquipmentWithTeam[] = [];

      for (let from = 0; ; from += pageSize) {
        let query = supabase
          .from('equipment')
          .select(`
            *,
            team:team_id(
              id,
              name,
              description,
              location_address,
              location_city,
              location_state,
              location_country,
              location_lat,
              location_lng,
              override_equipment_location
            )
          `)
          .eq('organization_id', organizationId)
          .order('id', { ascending: true })
          .range(from, from + pageSize - 1);

        if (teamIds) {
          query = query.in('team_id', teamIds);
        }

        const { data, error } = await query;
        if (error) {
          logger.error('Error fetching equipment records for offline use:', error);
          return createServiceErrorResponse(error, 'EquipmentService error');
        }

        for (const row of data ?? []) {
          rows.push({
            ...(row as EquipmentWithTeam),
            team_name: (row.team as { name?: string } | null | undefined)?.name ?? undefined,
          });
        }
        if (!data || data.length < pageSize) break;
      }

      const resolved = await withResolvedEquipmentImages(rows);
      return createServiceSuccessResponse(resolved);
    } catch (error) {
      return createServiceErrorResponse(error, 'EquipmentService error');
    }
  }

  /**
   * Create new equipment
   */
  static async create(
    organizationId: string,
    data: EquipmentCreateData
  ): Promise<ApiResponse<Equipment>> {
    try {
      // Validate required fields
      if (!data.name || !data.manufacturer || !data.model || !data.serial_number) {
        return createServiceErrorResponse(new Error('Missing required fields'), 'EquipmentService error');
      }

      const { data: newEquipment, error } = await supabase
        .from('equipment')
        .insert({
          organization_id: organizationId,
          ...data
        })
        .select()
        .single();

      if (error) {
        logger.error('Error creating equipment:', error);
        return createServiceErrorResponse(error, 'EquipmentService error');
      }

      return createServiceSuccessResponse(newEquipment);
    } catch (error) {
      return createServiceErrorResponse(error, 'EquipmentService error');
    }
  }

  /**
   * Look up an existing equipment record by exact serial number within an org.
   *
   * Serial numbers are NOT enforced unique (see migration
   * `20260623210000_equipment_serial_drop_unique.sql`). This lookup powers the
   * non-blocking "possible duplicate" warning in the create form and the
   * idempotent offline-create replay. Returns the oldest matching record, or
   * `null` when the serial is blank or unused.
   */
  static async findBySerial(
    organizationId: string,
    serialNumber: string,
  ): Promise<ApiResponse<DuplicateEquipmentMatch | null>> {
    try {
      const trimmed = serialNumber.trim();
      if (!trimmed) return createServiceSuccessResponse(null);

      const { data, error } = await supabase
        .from('equipment')
        .select('id, name, manufacturer, model, serial_number, status, team_id, team:team_id(name)')
        .eq('organization_id', organizationId)
        .eq('serial_number', trimmed)
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();

      if (error) {
        logger.error('Error looking up equipment by serial:', error);
        return createServiceErrorResponse(error, 'EquipmentService error');
      }

      if (!data) return createServiceSuccessResponse(null);

      const teamRelation = (data as { team?: { name?: string | null } | { name?: string | null }[] | null }).team;
      const team = Array.isArray(teamRelation) ? teamRelation[0] : teamRelation;

      return createServiceSuccessResponse({
        id: data.id,
        name: data.name,
        manufacturer: data.manufacturer,
        model: data.model,
        serial_number: data.serial_number,
        status: data.status,
        team_id: data.team_id,
        team_name: team?.name ?? null,
      });
    } catch (error) {
      return createServiceErrorResponse(error, 'EquipmentService error');
    }
  }

  /**
   * Create equipment with minimal data (quick creation during work order creation)
   *
   * Auto-generates description and sets sensible defaults for optional fields.
   * Used when technicians create equipment inline while creating work orders.
   */
  static async createQuick(
    organizationId: string,
    data: QuickEquipmentCreateData
  ): Promise<ApiResponse<Equipment>> {
    try {
      // Validate required fields
      if (!data.manufacturer || !data.model || !data.serial_number || !data.team_id || !data.name) {
        return createServiceErrorResponse(new Error('Missing required fields for quick equipment creation'), 'EquipmentService error');
      }

      // Auto-generate description
      const notes = `${data.manufacturer} ${data.model} - S/N: ${data.serial_number}\nCreated via quick entry during work order creation`;

      const { data: newEquipment, error } = await supabase
        .from('equipment')
        .insert({
          organization_id: organizationId,
          name: data.name,
          manufacturer: data.manufacturer,
          model: data.model,
          serial_number: data.serial_number,
          working_hours: data.working_hours ?? null,
          team_id: data.team_id,
          status: 'active',
          location: '', // Optional for quick creation - can be updated later
          notes: notes,
          installation_date: new Date().toISOString().split('T')[0], // Default to today for quick creation
        })
        .select()
        .single();

      if (error) {
        logger.error('Error creating equipment (quick):', error);
        return createServiceErrorResponse(error, 'EquipmentService error');
      }

      return createServiceSuccessResponse(newEquipment);
    } catch (error) {
      return createServiceErrorResponse(error, 'EquipmentService error');
    }
  }

  /**
   * Update equipment
   */
  static async update(
    organizationId: string,
    id: string,
    data: EquipmentUpdateData
  ): Promise<ApiResponse<Equipment>> {
    try {
      const { data: updated, error } = await supabase
        .from('equipment')
        .update(data)
        .eq('id', id)
        .eq('organization_id', organizationId)
        .select()
        .single();

      if (error) {
        logger.error('Error updating equipment:', error);
        return createServiceErrorResponse(error, 'EquipmentService error');
      }

      if (!updated) {
        return createServiceErrorResponse(new Error('Equipment not found'), 'EquipmentService error');
      }

      return createServiceSuccessResponse(updated);
    } catch (error) {
      return createServiceErrorResponse(error, 'EquipmentService error');
    }
  }

  /**
   * Bulk update equipment rows. Uses partial-tolerant semantics: each row is
   * updated independently and per-row failures do not block the rest. Returns
   * separate `succeeded` and `failed` lists so the caller can surface partial-
   * success UX (e.g., a sonner warning toast with row counts).
   *
   * Each write matches the row version captured at the first edit. An update
   * by another user must be reviewed before this user submits a new draft.
   *
   * Concurrency is capped at `BATCH_UPDATE_CONCURRENCY` to avoid network
   * saturation and per-tenant rate limiting on large bulk saves; chunks run
   * sequentially while rows within a chunk run in parallel via
   * `Promise.allSettled`.
   */
  static async batchUpdate(
    organizationId: string,
    updates: Array<{ id: string; data: EquipmentUpdateData; version: string }>
  ): Promise<ApiResponse<{ succeeded: string[]; failed: Array<{ id: string; error: string }> }>> {
    try {
      if (updates.length === 0) {
        return createServiceSuccessResponse({ succeeded: [], failed: [] });
      }

      const succeeded: string[] = [];
      const failed: Array<{ id: string; error: string }> = [];

      for (let chunkStart = 0; chunkStart < updates.length; chunkStart += BATCH_UPDATE_CONCURRENCY) {
        const chunk = updates.slice(chunkStart, chunkStart + BATCH_UPDATE_CONCURRENCY);
        const results = await Promise.allSettled(
          chunk.map(async ({ id, data, version }) => {
            const { data: rows, error } = await supabase
              .from('equipment')
              .update(data)
              .eq('id', id)
              .eq('organization_id', organizationId)
              .eq('updated_at', version)
              .select('id');

            return batchUpdateRowResult(
              id,
              error,
              rows,
              'Machine changed or is no longer available. Discard this edit and review the latest record.',
            );
          })
        );

        const chunkResults = collectBatchMutationResults(results, chunk);
        succeeded.push(...chunkResults.succeeded);
        failed.push(...chunkResults.failed);
      }

      return createServiceSuccessResponse({ succeeded, failed });
    } catch (error) {
      // Outer catch handles unexpected runtime errors (e.g. `supabase.from()`
      // throwing synchronously, malformed inputs that escape Promise.allSettled)
      // so callers always receive a normalized `ApiResponse` matching the rest
      // of this service — no caller has to handle a different failure shape.
      return createServiceErrorResponse(error, 'EquipmentService error');
    }
  }

  /**
   * Get scans for equipment with scanner names (optimized JOIN)
   */
  static async getScansByEquipmentId(
    organizationId: string,
    equipmentId: string
  ): Promise<ApiResponse<EquipmentScan[]>> {
    try {
      const { data, error } = await queryOrgScopedEquipmentScans(organizationId, equipmentId, {
        includeScannerProfile: true,
      });

      if (error) {
        logger.error('Error fetching equipment scans:', error);
        return createServiceErrorResponse(error, 'EquipmentService error');
      }

      const scans: EquipmentScan[] = (data || []).map(scan => ({
        ...scan,
        scannedByName: (scan.scanned_by_profile as { name?: string } | null | undefined)?.name || 'Unknown'
      }));

      return createServiceSuccessResponse(scans);
    } catch (error) {
      return createServiceErrorResponse(error, 'EquipmentService error');
    }
  }

  /**
   * Get work orders for equipment with assignee names (optimized JOIN)
   */
  static async getWorkOrdersByEquipmentId(
    organizationId: string,
    equipmentId: string
  ): Promise<ApiResponse<EquipmentWorkOrder[]>> {
    try {
      const { data, error } = await supabase
        .from('work_orders')
        .select(`
          *,
          assignee:profiles!work_orders_assignee_id_fkey (
            id,
            name
          ),
          equipment:equipment!work_orders_equipment_id_fkey (
            id,
            name
          )
        `)
        .eq('equipment_id', equipmentId)
        .eq('organization_id', organizationId)
        .order('created_date', { ascending: false });

      if (error) {
        logger.error('Error fetching equipment work orders:', error);
        return createServiceErrorResponse(error, 'EquipmentService error');
      }

      const workOrders: EquipmentWorkOrder[] = (data || []).map(wo => ({
        ...wo,
        assigneeName: (wo.assignee as { name?: string } | null | undefined)?.name,
        equipmentName: (wo.equipment as { name?: string } | null | undefined)?.name
      }));

      return createServiceSuccessResponse(workOrders);
    } catch (error) {
      return createServiceErrorResponse(error, 'EquipmentService error');
    }
  }

  /**
   * Get team-accessible equipment (for RBAC)
   */
  static async getTeamAccessibleEquipment(
    organizationId: string,
    userTeamIds: string[],
    isOrgAdmin: boolean = false,
    selectedTeamId?: SelectedTeamId,
    recentFirst = false,
  ): Promise<ApiResponse<Equipment[]>> {
    try {
      let query = supabase
        .from('equipment')
        .select(`
          *,
          teams:team_id (
            id,
            name
          )
        `)
        .eq('organization_id', organizationId);

      // Organization admins can see all equipment
      if (!isOrgAdmin) {
        // Regular users can only see equipment assigned to their teams
        if (userTeamIds.length > 0) {
          query = query.in('team_id', userTeamIds);
        } else {
          // Users with no team memberships see no equipment
          return createServiceSuccessResponse([]);
        }
      }

      if (selectedTeamId !== undefined) {
        query = applySelectedTeamFilter(query, selectedTeamId);
      }

      const { data, error } = recentFirst
        ? await query.is('service_released_at', null).order('created_at', { ascending: false })
        : await query.order('name', { ascending: true });

      if (error) {
        logger.error('Error fetching team-accessible equipment:', error);
        return createServiceErrorResponse(error, 'EquipmentService error');
      }

      // Note: this query aliases the join as `teams` (not `team`); flatten
      // the same way so the convenience field is consistent.
      const flattened = (data || []).map(row => ({
        ...row,
        team_name: (row.teams as { name?: string } | null | undefined)?.name ?? undefined,
      }));

      return createServiceSuccessResponse(flattened);
    } catch (error) {
      return createServiceErrorResponse(error, 'EquipmentService error');
    }
  }

  /**
   * Get accessible equipment IDs (helper for work order filtering)
   */
  static async getAccessibleEquipmentIds(
    organizationId: string,
    userTeamIds: string[],
    isOrgAdmin: boolean = false
  ): Promise<ApiResponse<string[]>> {
    const result = await EquipmentService.getTeamAccessibleEquipment(organizationId, userTeamIds, isOrgAdmin);
    if (result.success && result.data) {
      return createServiceSuccessResponse(result.data.map(eq => eq.id));
    }
    return createServiceSuccessResponse([]);
  }

  /**
   * Create a scan record for equipment
   * Validates equipment belongs to the organization
   */
  static async createScan(
    organizationId: string,
    equipmentId: string,
    location?: string,
    notes?: string,
    options: {
      includeProfile?: boolean;
    } = {}
  ): Promise<ApiResponse<EquipmentScan>> {
    try {
      // Always derive user identity server-side; never trust caller-provided identity.
      const userId = (await getAuthClaims())?.sub;
      if (!userId) {
        return createServiceErrorResponse(new Error('User not authenticated'), 'EquipmentService error');
      }

      // Narrow existence check — avoids a full select('*') + team join just to validate
      // that the equipment belongs to this org. RLS still enforces tenancy at the DB layer.
      const { data: equip, error: equipError } = await supabase
        .from('equipment')
        .select('id')
        .eq('id', equipmentId)
        .eq('organization_id', organizationId)
        .single();
      if (equipError || !equip) {
        return createServiceErrorResponse(new Error('Equipment not found or access denied'), 'EquipmentService error');
      }

      // Create the scan
      const { data, error } = await supabase
        .from('scans')
        .insert({
          equipment_id: equipmentId,
          scanned_by: userId,
          location: location || null,
          notes: notes || null
        })
        .select()
        .single();

      if (error) {
        logger.error('Error creating scan:', error);
        return createServiceErrorResponse(error, 'EquipmentService error');
      }

      if (options.includeProfile === false) {
        return createServiceSuccessResponse(data);
      }

      const { data: profile } = await supabase
        .from('profiles')
        .select('id, name')
        .eq('id', userId)
        .single();

      const scan: EquipmentScan = {
        ...data,
        scannedByName: profile?.name || 'Unknown'
      };

      return createServiceSuccessResponse(scan);
    } catch (error) {
      return createServiceErrorResponse(error, 'EquipmentService error');
    }
  }

}
