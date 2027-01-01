import { fieldWorkOrder } from '@/features/work-orders/utils/fieldService';
import { PM_REQUEST_PREFIX } from '@/features/work-orders/utils/pmRequest'
import { supabase } from '@/integrations/supabase/client'
import { logger } from '@/utils/logger'
import { batchResolveEquipmentDisplayImageUrls } from '@/services/imageUploadService'
import { toTeamBasedWorkOrder } from '@/features/teams/services/teamBasedWorkOrderService'
import {
  buildWorkOrderListSelect,
  requiresContractEquipmentInnerJoin,
} from '@/features/work-orders/services/workOrderListQueryHelpers'
import { applyWorkOrderListContract } from '@/features/work-orders/utils/workOrderSupabaseFilters'
import { resolveWorkOrderListSearchOr } from '@/features/work-orders/utils/workOrderListSearch'
import {
  normalizeWorkOrderListPagination,
  type WorkOrderListContract,
  type WorkOrderListPagination,
  type WorkOrderListResult,
} from '@/features/work-orders/utils/workOrderListContract'

function getListSort(pagination: WorkOrderListPagination): {
  column: string
  ascending: boolean
  nullsFirst?: boolean
} {
  const ascending = pagination.sortDirection === 'asc'

  switch (pagination.sortField) {
    case 'due_date':
      return { column: 'due_date', ascending, nullsFirst: !ascending }
    case 'priority':
      return { column: 'priority', ascending }
    case 'status':
      return { column: 'status', ascending }
    case 'created':
    default:
      return { column: 'created_date', ascending }
  }
}

function getListRange(page: number, pageSize: number): { from: number; to: number } {
  const from = (page - 1) * pageSize
  return { from, to: from + pageSize - 1 }
}

type ListContractQuery<T> = {
  eq: (column: string, value: string) => T
  is: (column: string, value: boolean) => T
  not: (column: string, operator: string, value: null) => T
  or: (filters: string) => T
}

function applyListContractToQuery<T>(
  query: T,
  contract: WorkOrderListContract,
  searchOr: string | null,
): T {
  let next = query as T & ListContractQuery<T>
  next = next.eq('organization_id', contract.organizationId) as T & ListContractQuery<T>
  next = next.not('equipment_id', 'is', null) as T & ListContractQuery<T>
  if (contract.submittedReview) {
    next = next.is('is_historical', false) as T & ListContractQuery<T>
  }
  next = applyWorkOrderListContract(next, contract) as T & ListContractQuery<T>
  if (searchOr) {
    next = next.or(searchOr) as T & ListContractQuery<T>
  }
  return next
}

async function mapListRows(
  data: unknown[] | null,
): Promise<WorkOrderListResult['data']> {
  const rows = (data ?? []) as Array<
    Record<string, unknown> & {
      equipment_id: string
      equipment?: { image_url?: string | null }
    }
  >
  const equipmentImageUrls = await batchResolveEquipmentDisplayImageUrls(
    rows.map((row) => row.equipment?.image_url ?? null),
    { equipmentIds: rows.map((row) => row.equipment_id) },
  )
  return rows.map((row, index) => toTeamBasedWorkOrder(row, equipmentImageUrls[index]))
}

export async function getFilteredList(
  contract: WorkOrderListContract,
  pagination: Partial<WorkOrderListPagination> = {},
  cursor?: { date: string; id: string; total: number },
): Promise<WorkOrderListResult> {
  if (contract.access.kind === 'none') {
    return { data: [], count: 0 }
  }

  const normalized = normalizeWorkOrderListPagination(pagination)
  const needsInnerJoin = requiresContractEquipmentInnerJoin(contract)

  const searchOr = await resolveWorkOrderListSearchOr(contract)
  let query = applyListContractToQuery(
    supabase
      .from('work_orders')
      .select(buildWorkOrderListSelect(needsInnerJoin), cursor ? {} : { count: 'exact' }),
    contract,
    searchOr,
  )

  const sort = getListSort(normalized)
  query = query
    .order(sort.column, {
      ascending: sort.ascending,
      ...(sort.nullsFirst === undefined ? {} : { nullsFirst: sort.nullsFirst }),
    })
    .order('id', { ascending: true })

  if (cursor) {
    // The download always uses created_date DESC, id ASC. Keep the first page's total.
    const date = new Date(cursor.date);
    if (!Number.isFinite(date.valueOf()) || !/^[0-9T: .+Z-]+$/.test(cursor.date) || !/^[\w-]+$/.test(cursor.id)) {
      throw new Error('Invalid download cursor');
    }
    query = query.or(`created_date.lt.${cursor.date},and(created_date.eq.${cursor.date},id.gt.${cursor.id})`)
      .limit(normalized.pageSize)
  } else {
    const { from, to } = getListRange(normalized.page, normalized.pageSize)
    query = query.range(from, to)
  }

  const { data, error, count } = await query

  if (error) {
    logger.error('Error fetching paginated work order list:', error)
    throw error
  }

  const mapped = await mapListRows(data)
  return { data: contract.access.kind === 'org_admin' ? mapped : mapped.map(fieldWorkOrder), count: cursor?.total ?? count ?? mapped.length }
}

async function countMatchingContract(
  contract: WorkOrderListContract,
  errorLabel: string,
): Promise<number> {
  if (contract.access.kind === 'none') {
    return 0
  }

  const needsInnerJoin = requiresContractEquipmentInnerJoin(contract)
  const searchOr = await resolveWorkOrderListSearchOr(contract)
  const query = applyListContractToQuery(
    supabase
      .from('work_orders')
      .select(buildWorkOrderListSelect(needsInnerJoin), { count: 'exact', head: true }),
    contract,
    searchOr,
  )

  const { error, count } = await query
  if (error) {
    logger.error(errorLabel, error)
    throw error
  }

  return count ?? 0
}

export async function getAccessibleWorkOrderCount(
  contract: Pick<WorkOrderListContract, 'organizationId' | 'access' | 'team'>,
): Promise<number> {
  return countMatchingContract(
    {
      organizationId: contract.organizationId,
      search: undefined,
      status: undefined,
      priority: undefined,
      assignee: { kind: 'all' },
      team: contract.team,
      dueDate: { kind: 'all' },
      invoice: { kind: 'all' },
      access: contract.access,
    },
    'Error counting accessible work orders:',
  )
}

// Two small HEAD queries keep the count exact beyond the first results page.
// The PM query runs only when there is work to review. Never read titles here.
export async function getSubmittedRequestCounts(contract: WorkOrderListContract) {
  if (!contract.submittedReview || contract.status !== 'submitted' || contract.access.kind === 'none') {
    throw new Error('Missing submitted request scope')
  }
  const select = requiresContractEquipmentInnerJoin(contract)
    ? 'id,equipment:equipment!work_orders_equipment_id_fkey!inner(team_id)'
    : 'id'
  const count = () => applyListContractToQuery(
    supabase.from('work_orders').select(select, { count: 'exact', head: true }),
    contract,
    null,
  )
  const { count: total, error } = await count()
  if (error) throw error
  if (total == null) throw new Error('Unable to count submitted requests')
  if (total === 0) return { total, pm: 0 }

  const { count: pm, error: pmError } = await count()
    .or('has_pm.eq.true,title.like."' + PM_REQUEST_PREFIX + '*"')
  // An order can change between counts. Keep the review link available.
  return { total, pm: !pmError && pm != null && pm <= total ? pm : undefined }
}

// Bound the ID list in the conditional write and give the user an exact snapshot.
const ASSIGNMENT_BATCH_SIZE = 100

export async function getUnassignedSubmittedBatch(
  contract: Pick<WorkOrderListContract, 'organizationId' | 'access'>,
) {
  if (contract.access.kind !== 'org_admin') return { orders: [], total: 0 }

  const { data, count, error } = await supabase
    .from('work_orders')
    .select('id, title', { count: 'exact' })
    .eq('organization_id', contract.organizationId)
    .eq('status', 'submitted')
    .is('assignee_id', null)
    .not('equipment_id', 'is', null)
    .order('created_date')
    .order('id')
    .range(0, ASSIGNMENT_BATCH_SIZE - 1)

  if (error) throw error
  if (count == null) throw new Error("Unable to verify the assignment count")
  return { orders: data ?? [], total: count }
}
