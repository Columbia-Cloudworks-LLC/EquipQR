import { act, renderHook, waitFor } from '@testing-library/react'
import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { UNASSIGNED_TEAM_ID } from '@/contexts/selected-team-context'

const selectedTeam = vi.hoisted(() => ({
  selectedTeamId: null as string | null,
  userRole: 'owner' as 'owner' | 'member',
}))

vi.mock('@/features/work-orders/hooks/useWorkOrderList', () => ({
  useWorkOrderList: vi.fn(),
}))

vi.mock('@/features/work-orders/services/workOrderListService', () => ({
  getSubmittedRequestCounts: vi.fn(async () => ({ total: 29, pm: 3 })),
  getAccessibleWorkOrderCount: vi.fn(async () => 20),
  getUnassignedSubmittedBatch: vi.fn(async () => ({ ids: ['order'], total: 1 })),
}))

vi.mock('@/features/teams/hooks/useTeamMembership', () => ({
  useTeamMembership: () => ({ isLoading: false, getUserTeamIds: () => ['team-warehouse'] }),
}));

vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrganization: { id: 'org-1', userRole: selectedTeam.userRole, userStatus: 'active' } }),
}))

vi.mock('@/contexts/useUser', () => ({
  useUser: () => ({ currentUser: { id: 'user-1' } }),
}))

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'user-1', user_metadata: {} } }),
}))

vi.mock('@/hooks/useSelectedTeam', () => ({
  useSelectedTeam: () => selectedTeam,
}))

vi.mock('@/features/teams/hooks/useTeamBasedWorkOrders', () => ({
  useTeamBasedAccess: () => ({
    userTeamIds: ['team-1', 'field'],
    isManager: selectedTeam.userRole === 'owner',
    isLoading: false,
  }),
}))

const savedMode = vi.hoisted(() => ({
  active: false,
  pending: {
    id: 'queued', type: 'work_order_create', organizationId: 'org-1', status: 'pending',
    userId: 'user-1', timestamp: Date.now(), payload: { title: 'Queued work', priority: 'medium' },
  },
  saved: { savedAt: Date.now(), rows: [{ id: 'saved', title: 'Saved work', status: 'submitted' }] },
}))

vi.mock('@/hooks/useBrowserOnline', () => ({ useBrowserOnline: () => !savedMode.active }))
vi.mock('@/features/offline-queue/utils/offlineSavedData', async importOriginal => ({
  ...await importOriginal<typeof import('@/features/offline-queue/utils/offlineSavedData')>(),
  useOfflineSavedList: () => savedMode.active ? savedMode.saved : undefined,
}))

vi.mock('@/contexts/OfflineQueueContext', () => ({
  useOfflineQueueOptional: () => savedMode.active ? { queuedItems: [savedMode.pending] } : null,
}))

vi.mock('@/features/equipment/hooks/useEquipment', () => ({
  useEquipmentSummaries: () => ({ data: [] }),
}))

import { getSubmittedRequestCounts } from '../services/workOrderListService'
import { useWorkOrderList } from '@/features/work-orders/hooks/useWorkOrderList'
import { useWorkOrderFiltering } from '@/features/work-orders/hooks/useWorkOrderFiltering'

const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

describe('useWorkOrderFiltering', () => {
  beforeEach(() => {
    savedMode.active = false
    selectedTeam.selectedTeamId = null
    selectedTeam.userRole = 'owner'
    ;(useWorkOrderList as Mock).mockReturnValue({
      data: { data: [], count: 0 },
      isLoading: false,
    })
  })

  it('counts and paginates queued orders together with the saved list', () => {
    savedMode.active = true
    ;(useWorkOrderList as Mock).mockReturnValue({ data: undefined, isLoading: false })
    const { result } = renderHook(() => useWorkOrderFiltering(), { wrapper })
    act(() => result.current.setPageSize(1))
    expect(result.current.totalFilteredCount).toBe(2)
    expect(result.current.totalAccessibleCount).toBe(2)
    expect(result.current.workOrders).toHaveLength(1)
    const first = result.current.workOrders[0].title
    act(() => result.current.setCurrentPage(2))
    expect(result.current.workOrders).toHaveLength(1)
    expect([first, result.current.workOrders[0].title].sort()).toEqual(['Queued work', 'Saved work'])
  })

  it('reviews the oldest submitted jobs on page one without changing the selected team', async () => {
    selectedTeam.selectedTeamId = 'managed'
    const actor = { organizationId: 'org-1', userId: 'user-1', userRole: 'owner' as const, teamMemberships: [] }
    const { result, rerender } = renderHook((review: boolean) => useWorkOrderFiltering(actor, review), {
      wrapper, initialProps: false,
    })
    await waitFor(() => expect(result.current.submittedSummary?.counts).toEqual({ total: 29, pm: 3 }))
    act(() => result.current.updateFilter('statusFilter', 'submitted'))
    act(() => result.current.updateFilter('searchQuery', 'missing'))
    act(() => result.current.toggleQuickFilter('overdue'))
    act(() => result.current.updateFilter('invoiceFilter', 'paid'))
    act(() => result.current.setCurrentPage(3))
    act(() => result.current.reviewSubmitted())
    rerender(true)
    expect(result.current.currentPage).toBe(1)
    expect(result.current.filters.searchQuery).toBe('')
    expect(result.current.activePresets.size).toBe(0)
    expect(result.current.getActiveFilterCount()).toBe(1)
    expect(getSubmittedRequestCounts).toHaveBeenCalledWith(expect.objectContaining({
      team: { kind: 'team', teamId: 'managed' }, status: 'submitted', search: undefined,
    }))
    expect(useWorkOrderList).toHaveBeenLastCalledWith(expect.objectContaining({
      submittedReview: true, status: 'submitted', team: { kind: 'team', teamId: 'managed' },
      search: undefined, dueDate: { kind: 'all' }, invoice: { kind: 'all' },
    }), expect.objectContaining({ page: 1, sortField: 'created', sortDirection: 'asc' }), { enabled: true })
    savedMode.active = true
    rerender(true)
    expect(result.current.submittedSummary).toBeUndefined()
  })

  it('keeps ordinary browsing on the selected field team and reviews only managed teams after switching', async () => {
    selectedTeam.userRole = 'member'
    selectedTeam.selectedTeamId = 'field'
    const actor: Parameters<typeof useWorkOrderFiltering>[0] = {
      organizationId: 'org-1', userId: 'user-1', userRole: 'member',
      teamMemberships: [{ teamId: 'team-1', role: 'manager' }, { teamId: 'field', role: 'technician' }],
    }
    const { result, rerender } = renderHook((review: boolean) => useWorkOrderFiltering(actor, review), {
      wrapper, initialProps: false,
    })
    await waitFor(() => expect(result.current.submittedAcrossTeams?.counts).toEqual({ total: 29, pm: 3 }))
    expect(result.current.submittedSummary).toBeUndefined()
    expect(useWorkOrderList).toHaveBeenLastCalledWith(expect.objectContaining({
      team: { kind: 'team', teamId: 'field' }, access: { kind: 'teams', teamIds: ['team-1', 'field'] },
    }), expect.anything(), { enabled: true })

    act(() => result.current.updateFilter('searchQuery', 'no match'))
    act(() => result.current.toggleQuickFilter('overdue'))
    selectedTeam.selectedTeamId = null
    act(() => result.current.reviewSubmitted())
    rerender(true)
    expect(result.current.submittedSummary?.counts?.total).toBe(29)
    expect(result.current.submittedAcrossTeams).toBeUndefined()
    expect(useWorkOrderList).toHaveBeenLastCalledWith(expect.objectContaining({
      submittedReview: true, status: 'submitted', team: { kind: 'all' }, access: { kind: 'teams', teamIds: ['team-1'] },
      search: undefined, dueDate: { kind: 'all' },
    }), expect.objectContaining({ page: 1, sortField: 'created', sortDirection: 'asc' }), { enabled: true })
  })

  it('resets to page 1 when a filter changes', () => {
    const { result } = renderHook(() => useWorkOrderFiltering(), { wrapper })

    act(() => result.current.setCurrentPage(3))
    expect(result.current.currentPage).toBe(3)

    act(() => result.current.updateFilter('statusFilter', 'submitted'))
    expect(result.current.currentPage).toBe(1)
  })

  it('does not reset the page on a no-op TopBar team mirror', () => {
    const { result } = renderHook(() => useWorkOrderFiltering(), { wrapper })

    act(() => result.current.setCurrentPage(2))
    expect(result.current.currentPage).toBe(2)

    act(() => result.current.updateFilter('teamFilter', 'all'))
    expect(result.current.currentPage).toBe(2)
  })

  it('resets to page 1 when the TopBar team identity changes', () => {
    const { result, rerender } = renderHook(() => useWorkOrderFiltering(), { wrapper })

    act(() => result.current.setCurrentPage(2))
    selectedTeam.selectedTeamId = UNASSIGNED_TEAM_ID
    rerender()

    expect(result.current.currentPage).toBe(1)
  })
})
