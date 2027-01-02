import { isSingleUserShop } from '@/utils/singleUserShop';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { hashKey, useQuery } from '@tanstack/react-query'
import { useOrganization } from '@/contexts/OrganizationContext'
import { useUser } from '@/contexts/useUser'
import { UNASSIGNED_TEAM_ID } from '@/contexts/selected-team-context'
import { useSelectedTeam } from '@/hooks/useSelectedTeam'
import { useTeamBasedAccess } from '@/features/teams/hooks/useTeamBasedWorkOrders'
import { useOfflineQueueOptional } from '@/contexts/OfflineQueueContext'
import { useBrowserOnline } from '@/hooks/useBrowserOnline'
import { useAuth } from '@/hooks/useAuth'
import { useEquipmentSummariesWithQueued } from '@/features/offline-queue/hooks/useQueuedEquipment'
import { workOrders } from '@/lib/queryKeys'
import { clampListPage } from '@/utils/listPagination'
import { buildOfflineQueuedWorkOrder } from '@/features/work-orders/utils/buildOfflineQueuedWorkOrder'
import {
  countActiveWorkOrderFilters,
  DEFAULT_WORK_ORDER_FILTERS,
  filterWorkOrders,
  nextPresetsAfterFilterChange,
  PRESET_FILTER_MAP,
} from '@/features/work-orders/hooks/workOrderFilterUtils'
import {
  getAccessibleWorkOrderCount,
  getUnassignedSubmittedBatch,
} from '@/features/work-orders/services/workOrderListService'
import type { UserContext } from '@/types/permissions'
import { useSubmittedReviewQueues } from './useSubmittedRequests'
import { useWorkOrderList } from '@/features/work-orders/hooks/useWorkOrderList'
import { useApplyQueuedWorkOrderChanges } from '@/features/offline-queue/hooks/useQueuedWorkOrderChanges'
import {
  parseWorkOrderListContract,
  type TeamBasedWorkOrder,
} from '@/features/work-orders/utils/workOrderListContract'
import {
  DEFAULT_WORK_ORDER_CARD_PAGE_SIZE,
  WORK_ORDER_CARD_PAGE_SIZE_OPTIONS,
} from '@/features/work-orders/utils/workOrderListPagination'
import type { WorkOrderFilters } from '@/features/work-orders/types/workOrder'
import type { OfflineQueueCreateItem } from '@/services/offlineQueueService'
import {
  offlineSavedKeys,
  pageOf,
  shouldUseSavedList,
  useOfflineSavedList,
} from '@/features/offline-queue/utils/offlineSavedData'
import { teamAccessQueryScope } from '@/features/teams/utils/teamAccessScope'
import type { QuickFilterPreset, SortDirection, SortField } from '@/features/work-orders/hooks/useWorkOrderFilters'

const PRIORITY_RANK: Record<string, number> = { low: 1, medium: 2, high: 3 }

function offlineSortValue(order: TeamBasedWorkOrder, field: SortField): string | number | null {
  switch (field) {
    case 'due_date':
      return order.due_date ?? order.dueDate ?? null
    case 'priority':
      return PRIORITY_RANK[order.priority] ?? 0
    case 'status':
      return order.status
    default:
      return order.created_date ?? order.createdDate ?? null
  }
}

/** The list's sort, applied on the device to the saved copy (no connection). */
function sortWorkOrdersOffline(
  rows: TeamBasedWorkOrder[],
  field: SortField,
  direction: SortDirection,
): TeamBasedWorkOrder[] {
  const sign = direction === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    const left = offlineSortValue(a, field)
    const right = offlineSortValue(b, field)
    if (left === right) {
      return a.id.localeCompare(b.id)
    }
    // Rows without a value go last whichever way the list is sorted.
    if (left === null) {
      return 1
    }
    if (right === null) {
      return -1
    }
    const order =
      typeof left === 'number' && typeof right === 'number'
        ? left - right
        : String(left).localeCompare(String(right))
    return order * sign
  })
}

function selectedTeamFilterValue(selectedTeamId: string | null): string {
  if (selectedTeamId === null) {
    return 'all'
  }
  if (selectedTeamId === UNASSIGNED_TEAM_ID) {
    return 'unassigned'
  }
  return selectedTeamId
}

/** List rows carry camelCase copies of a few columns; keep them in step with queued changes. */
function withQueuedChanges(
  row: TeamBasedWorkOrder,
  applyQueuedChanges: (workOrder: TeamBasedWorkOrder) => TeamBasedWorkOrder,
): TeamBasedWorkOrder {
  const changed = applyQueuedChanges(row)
  if (changed === row) {
    return row
  }
  return {
    ...changed,
    assigneeId: changed.assignee_id,
    dueDate: changed.due_date,
    estimatedHours: changed.estimated_hours,
    completedDate: changed.completed_date,
  }
}

function toOfflineListRow(order: ReturnType<typeof buildOfflineQueuedWorkOrder>): TeamBasedWorkOrder {
  return {
    ...order,
    equipmentId: order.equipment_id,
    organizationId: order.organization_id,
    assigneeId: order.assignee_id,
    teamId: order.equipmentTeamId,
    createdDate: order.created_date,
    dueDate: order.due_date,
    estimatedHours: order.estimated_hours,
    completedDate: order.completed_date,
    teamName: order.equipmentTeamName,
  }
}

/** Keep the page visible at disconnect as input, never as unfiltered results.
 * An exact cache hit may replace Query's placeholder as the user types.
 * Retain only the original page reference until fresh results or a scope change.
 */
function usePartialWorkOrderRows(
  scope: string,
  missingDownload: boolean,
  query: ReturnType<typeof useWorkOrderList>,
) {
  const [source, setSource] = useState<{ scope: string; rows: TeamBasedWorkOrder[] }>()
  const rows = query.data?.data
  const original = source?.scope === scope ? source.rows : undefined
  // On reconnect the previous page can still be a placeholder until the fetch resolves.
  const keepLocal = missingDownload || (original && query.isPlaceholderData && query.isFetching)
  if (source && (!keepLocal || !original)) {
    setSource(undefined)
  } else if (missingDownload && !source && rows?.length) {
    setSource({ scope, rows })
  }

  return useMemo(() => {
    if (!keepLocal) return undefined
    if (!original) return rows ?? []
    if (!rows || rows === original) return original
    // A previous same-scope page is still searchable when a term is shortened.
    // Only an exact hit should override a duplicate from the original page.
    const byId = new Map(original.map(row => [row.id, row]))
    for (const row of rows) {
      if (!query.isPlaceholderData || !byId.has(row.id)) byId.set(row.id, row)
    }
    return [...byId.values()]
  }, [keepLocal, original, query.isPlaceholderData, rows])
}

export function useWorkOrderFiltering(dispatcher: UserContext | null = null, reviewRequested = false) {
  const { currentOrganization } = useOrganization()
  const { currentUser } = useUser()
  const { user } = useAuth()
  const { selectedTeamId } = useSelectedTeam()
  const { userTeamIds, isManager, isLoading: teamAccessLoading } = useTeamBasedAccess()
  const offlineCtx = useOfflineQueueOptional()
  const allEquipment = useEquipmentSummariesWithQueued(currentOrganization?.id)

  const [filters, setFilters] = useState<WorkOrderFilters>(DEFAULT_WORK_ORDER_FILTERS)
  const [activePresets, setActivePresets] = useState<Set<QuickFilterPreset>>(new Set())
  const [sortField, setSortField] = useState<SortField>('created')
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc')
  const organizationId = currentOrganization?.id
  const isOnline = useBrowserOnline()
  const scope = hashKey([organizationId, selectedTeamId, teamAccessQueryScope(isManager, userTeamIds)])
  const [list, setList] = useState({ scope, search: '', page: 1 })
  const [pageSize, setPageSizeState] = useState(DEFAULT_WORK_ORDER_CARD_PAGE_SIZE)

  const filtersRef = useRef(filters)
  filtersRef.current = filters
  const sortFieldRef = useRef(sortField)
  sortFieldRef.current = sortField
  const sortDirectionRef = useRef(sortDirection)
  sortDirectionRef.current = sortDirection

  // The input and local filters use the draft. Commit the server term and
  // page together so there is never a page-one request for the old term.
  const resetPagination = useCallback((search = filtersRef.current.searchQuery) => {
    setList(prev => ({ ...prev, search, page: 1 }))
  }, [])

  const draft = filters.searchQuery
  const searchPending = draft !== list.search
  // Adjust before subscribing to a new scope or going offline. The previous
  // timer is cleaned up even if connectivity returns before its deadline.
  if (scope !== list.scope || (!isOnline && searchPending)) {
    setList({ scope, search: draft, page: 1 })
  }

  const submitSearch = useCallback(() => {
    if (searchPending) resetPagination(draft)
  }, [draft, resetPagination, searchPending])

  useEffect(() => {
    if (!isOnline || !searchPending) return
    const timer = setTimeout(submitSearch, 300)
    return () => clearTimeout(timer)
  }, [isOnline, searchPending, submitSearch])

  const currentPage = list.page
  const rbacReady = !teamAccessLoading && Boolean(organizationId)

  const submitted = useSubmittedReviewQueues({
    organization: currentOrganization,
    user: rbacReady && dispatcher?.userId === user?.id ? dispatcher : null,
    userTeamIds,
    selectedTeamId,
  }, isOnline)
  const review = reviewRequested && filters.statusFilter === 'submitted' ? submitted.contract : undefined

  const contract = useMemo(() => {
    if (!organizationId) {
      return undefined
    }
    const parsed = parseWorkOrderListContract({
      organizationId,
      filters: { ...filters, searchQuery: list.search },
      selectedTeamId,
      currentUserId: currentUser?.id,
      isOrgAdmin: isManager,
      userTeamIds,
    })
    return review ? { ...parsed, access: review.access, submittedReview: true as const } : parsed
  }, [currentUser?.id, filters, isManager, list.search, organizationId, review, selectedTeamId, userTeamIds])

  const pagination = useMemo(
    () => ({
      page: currentPage,
      pageSize,
      sortField,
      sortDirection,
    }),
    [currentPage, pageSize, sortDirection, sortField],
  )

  const listQuery = useWorkOrderList(contract, pagination, { enabled: rbacReady && isOnline })

  const accessibleQuery = useQuery({
    queryKey: contract
      ? [...workOrders.pagedList(contract.organizationId), 'accessible', contract.team, contract.access]
      : workOrders.pagedList('unknown'),
    queryFn: () => {
      if (!contract) {
        return 0
      }
      return getAccessibleWorkOrderCount(contract)
    },
    enabled: isOnline && rbacReady && Boolean(contract),
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
  })

  const canBatchAssign = isOnline && rbacReady && contract?.access.kind === 'org_admin' &&
    isSingleUserShop(currentOrganization)
  const unassignedQuery = useQuery({
    queryKey: contract
      ? [...workOrders.pagedList(contract.organizationId), 'unassigned-batch', contract.access]
      : workOrders.pagedList('unknown'),
    queryFn: () => {
      if (!contract) return { orders: [], total: 0 }
      return getUnassignedSubmittedBatch(contract)
    },
    enabled: canBatchAssign,
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
  })

  const applyQueuedChanges = useApplyQueuedWorkOrderChanges()

  const pendingRows = useMemo(() => {
    if (!offlineCtx) {
      return []
    }
    const pendingCreates = offlineCtx.queuedItems.filter(
      (item): item is OfflineQueueCreateItem =>
        item.type === 'work_order_create' &&
        item.organizationId === organizationId &&
        (item.status === 'pending' || item.status === 'processing'),
    )
    if (pendingCreates.length === 0) {
      return []
    }
    return pendingCreates.map((item) => {
      const queued = buildOfflineQueuedWorkOrder({
        item,
        allEquipment,
        userDisplayName: user?.user_metadata?.full_name ?? null,
      })
      const equipment = allEquipment.find((entry) => entry.id === queued.equipment_id)
      return withQueuedChanges(
        toOfflineListRow({
          ...queued,
          equipmentTeamId: queued.equipmentTeamId ?? equipment?.team_id ?? undefined,
        }),
        applyQueuedChanges,
      )
    })
  }, [allEquipment, applyQueuedChanges, offlineCtx, organizationId, user?.user_metadata?.full_name])

  const localFilters = useMemo(
    () => ({ ...filters, teamFilter: selectedTeamFilterValue(selectedTeamId) }),
    [filters, selectedTeamId],
  )
  const reviewRows = useCallback((rows: TeamBasedWorkOrder[]) => {
    if (!review) return rows
    const { access } = review
    return rows.filter(row => !row.is_historical && (access.kind === 'org_admin' ||
      (access.kind === 'teams' && access.teamIds.includes(row.equipmentTeamId ?? row.teamId ?? ''))))
  }, [review])
  const offlineRows = useMemo(
    () => filterWorkOrders(reviewRows(pendingRows), localFilters, currentUser?.id),
    [currentUser?.id, localFilters, pendingRows, reviewRows],
  )

  // With no connection the server cannot filter or page the list. Use the
  // copy the background download saved on this device and do it here.
  const savedList = useOfflineSavedList<TeamBasedWorkOrder>(
    organizationId && rbacReady
      ? offlineSavedKeys.workOrderList(organizationId, teamAccessQueryScope(isManager, userTeamIds))
      : undefined,
  )
  const useSaved = shouldUseSavedList(savedList, listQuery)

  const availableRows = usePartialWorkOrderRows(scope, !isOnline && rbacReady && !savedList, listQuery)
  const partial = availableRows !== undefined
  const offlineList = useMemo(() => {
    const rows = useSaved ? savedList?.rows : availableRows
    if (!rows) return null
    // Apply queued edits before matching, including changes of status or assignee.
    const matching = filterWorkOrders(
      reviewRows(rows).map(row => withQueuedChanges(row, applyQueuedChanges)),
      localFilters,
      currentUser?.id,
    )
    return sortWorkOrdersOffline([...offlineRows, ...matching], sortField, sortDirection)
  }, [applyQueuedChanges, availableRows, currentUser?.id, localFilters, offlineRows, reviewRows, savedList, sortDirection, sortField, useSaved])

  const availableCount = (availableRows?.length ?? 0) + pendingRows.length
  const offlineCoverage: 'partial' | 'unavailable' | undefined = partial
    ? (availableCount ? 'partial' : 'unavailable')
    : undefined
  const placeholderPage = isOnline ? listQuery.data?.previousSearchPage : undefined
  const displayedPage = offlineList
    ? clampListPage(currentPage, offlineList.length, pageSize)
    : placeholderPage ?? currentPage
  const loadingSearch = listQuery.isLoading && Boolean(contract?.search)
  const isSearchUpdating = isOnline && (
    searchPending || loadingSearch || (listQuery.isFetching && (partial || placeholderPage !== undefined))
  )

  const workOrdersPage = useMemo(() => {
    const serverRows = offlineList
      ? pageOf(offlineList, displayedPage, pageSize)
      : (listQuery.data?.data ?? []).map((row) => withQueuedChanges(row, applyQueuedChanges))
    if (offlineList || displayedPage !== 1 || offlineRows.length === 0) {
      return serverRows
    }
    return [...offlineRows, ...serverRows]
  }, [applyQueuedChanges, displayedPage, listQuery.data?.data, offlineList, offlineRows, pageSize])

  const updateFilter = useCallback(
    (key: keyof WorkOrderFilters, value: string) => {
      if (filtersRef.current[key] === value) {
        return
      }
      setFilters((prev) => ({ ...prev, [key]: value }))
      setActivePresets((prev) => nextPresetsAfterFilterChange(prev, key, value))
      if (key !== 'searchQuery') {
        resetPagination()
      } else if (!value.trim() || !isOnline) {
        resetPagination(value)
      }
    },
    [isOnline, resetPagination],
  )

  const updateSort = useCallback(
    (field: SortField, direction?: SortDirection) => {
      const prevField = sortFieldRef.current
      const prevDirection = sortDirectionRef.current
      const nextDirection =
        direction ??
        (prevField === field ? (prevDirection === 'asc' ? 'desc' : 'asc') : field === 'due_date' ? 'asc' : 'desc')
      if (prevField === field && prevDirection === nextDirection) {
        return
      }
      setSortField(field)
      setSortDirection(nextDirection)
      resetPagination()
    },
    [resetPagination],
  )

  const toggleQuickFilter = useCallback(
    (preset: QuickFilterPreset) => {
      setActivePresets((prev) => {
        const wasActive = prev.has(preset)
        const mapping = PRESET_FILTER_MAP[preset]
        setFilters((current) => {
          const resetPresetFilters: WorkOrderFilters = {
            ...current,
            assigneeFilter: 'all',
            priorityFilter: 'all',
            dueDateFilter: 'all',
          }
          if (wasActive) {
            return resetPresetFilters
          }
          return {
            ...resetPresetFilters,
            [mapping.key]: mapping.value,
          }
        })
        resetPagination()
        return wasActive ? new Set() : new Set([preset])
      })
    },
    [resetPagination],
  )

  const reviewSubmitted = useCallback(() => {
    setFilters({ ...DEFAULT_WORK_ORDER_FILTERS, statusFilter: 'submitted' })
    setActivePresets(new Set())
    setSortField('created')
    setSortDirection('asc')
    resetPagination('')
  }, [resetPagination])

  const clearAllFilters = useCallback(() => {
    setFilters(DEFAULT_WORK_ORDER_FILTERS)
    setActivePresets(new Set())
    resetPagination('')
  }, [resetPagination])

  const setCurrentPage = useCallback((page: number) => {
    const search = filtersRef.current.searchQuery
    setList(prev => ({ ...prev, search, page: search === prev.search ? page : 1 }))
  }, [])

  const setPageSize = useCallback((size: number) => {
    setPageSizeState(size)
    resetPagination()
  }, [resetPagination])

  const getActiveFilterCount = useCallback(() => {
    return countActiveWorkOrderFilters(filters)
  }, [filters])

  const hasActiveFilters = getActiveFilterCount() > 0 || filters.searchQuery.length > 0

  return {
    workOrders: workOrdersPage,
    totalFilteredCount: offlineList ? offlineList.length : listQuery.data?.count ?? 0,
    totalAccessibleCount: partial ? availableCount : useSaved ? (savedList?.rows.length ?? 0) + pendingRows.length : accessibleQuery.data ?? 0,
    offlineCoverage,
    currentPage: displayedPage,
    isSearchUpdating,
    submitSearch,
    listError: isOnline && listQuery.isError && !listQuery.data,
    retryList: listQuery.refetch,
    pageSize,
    pageSizeOptions: WORK_ORDER_CARD_PAGE_SIZE_OPTIONS,
    filters,
    sortField,
    sortDirection,
    activePresets,
    isLoading: offlineList ? false : !rbacReady || (listQuery.isLoading && !loadingSearch),
    hasActiveFilters,
    submittedSummary: submitted.summary,
    submittedAcrossTeams: submitted.acrossTeams,
    reviewSubmitted,
    assignmentBatch: canBatchAssign && !unassignedQuery.isError ? unassignedQuery.data : undefined,
    assignmentFailed: canBatchAssign && unassignedQuery.isError,
    retryAssignmentBatch: unassignedQuery.refetch,
    updateFilter,
    updateSort,
    toggleQuickFilter,
    clearAllFilters,
    setCurrentPage,
    setPageSize,
    getActiveFilterCount,
  }
}
