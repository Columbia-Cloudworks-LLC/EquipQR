import { act, renderHook } from '@testing-library/react'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { resetSupabaseMock, seedSupabaseMock } from '@vitest-harness/mocks/supabase-scenario'
import { supabase } from '@/integrations/supabase/client'
import { offlineSavedKeys } from '@/features/offline-queue/utils/offlineSavedData'
import type { OfflineQueueItem } from '@/services/offlineQueueService'
import * as service from '../services/workOrderListService'
import { useWorkOrderFiltering } from './useWorkOrderFiltering'

const scope = vi.hoisted(() => ({
  organization: 'org-1',
  isManager: true,
  selectedTeamId: null as string | null,
  queuedItems: [] as OfflineQueueItem[],
}))

vi.mock('@/features/teams/hooks/useTeamMembership', () => ({
  useTeamMembership: () => ({ getUserTeamIds: () => [], isLoading: false }),
}))
vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrganization: { id: scope.organization, userRole: scope.isManager ? 'admin' : 'member' } }),
}))
vi.mock('@/contexts/useUser', () => ({ useUser: () => ({ currentUser: { id: 'user-1' } }) }))
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'user-1' } }) }))
vi.mock('@/hooks/useSelectedTeam', () => ({ useSelectedTeam: () => scope }))
vi.mock('@/features/teams/hooks/useTeamBasedWorkOrders', () => ({
  useTeamBasedAccess: () => ({ userTeamIds: [], isManager: scope.isManager, isLoading: false }),
}))
vi.mock('@/contexts/OfflineQueueContext', () => ({ useOfflineQueueOptional: () => scope }))
vi.mock('@/features/equipment/hooks/useEquipment', () => ({
  useEquipmentSummaries: () => ({ data: [] }),
}))
vi.mock('@/integrations/supabase/client', async () => {
  const { createScenarioSupabaseMock } = await import('@vitest-harness/mocks/supabase-scenario')
  return { supabase: createScenarioSupabaseMock() }
})
vi.mock('@/services/imageUploadService', () => ({
  batchResolveEquipmentDisplayImageUrls: async () => [],
}))

const row = { id: 'wo1', title: 'Forklift', organization_id: 'org-1', equipment_id: 'e1', status: 'submitted' }
let client: QueryClient
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

beforeEach(() => {
  vi.useFakeTimers()
  scope.organization = 'org-1'
  scope.isManager = true
  scope.selectedTeamId = null
  scope.queuedItems = []
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  resetSupabaseMock()
  seedSupabaseMock({ work_orders: [row] })
})

afterEach(() => {
  client.clear()
  onlineManager.setOnline(true)
  vi.restoreAllMocks()
  vi.useRealTimers()
})

async function setup() {
  const list = vi.spyOn(service, 'getFilteredList')
  const hook = renderHook(useWorkOrderFiltering, {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  })
  // Exclude startup list and count queries from the measurement.
  await advance(10)
  if (!navigator.onLine) expect(supabase.from).not.toHaveBeenCalled()
  list.mockClear()
  vi.mocked(supabase.from).mockClear()
  const type = (text: string) => act(() => hook.result.current.updateFilter('searchQuery', text))
  return { ...hook, type, list }
}

it.each([false, true])('runs only the settled cold search (matching team: %s)', async (team) => {
  if (team) {
    seedSupabaseMock({ teams: [{ id: 't1', name: 'Forklift', organization_id: 'org-1' }] })
  }
  const { type, list, result } = await setup()
  for (const term of ['f', 'fo', 'for', 'fork', 'forkl', 'forkli', 'forklif', 'forklift']) {
    type(term)
    expect(result.current.filters.searchQuery).toBe(term)
    await advance(100)
  }
  await advance(199)
  expect(list).not.toHaveBeenCalled()
  expect(supabase.from).not.toHaveBeenCalled()
  await advance(1)
  expect(list).toHaveBeenCalledTimes(1)
  expect(list.mock.calls[0][0].search).toBe('forklift')
  await advance(400)
  expect(supabase.from).toHaveBeenCalledTimes(team ? 5 : 4)
  expect(result.current.totalFilteredCount).toBe(1)
  expect(result.current.workOrders[0].id).toBe('wo1')
  expect(result.current.isSearchUpdating).toBe(false)
})

it('commits deliberate pauses, flushes Enter once, and clears back to cached results', async () => {
  const { type, list, result } = await setup()
  type('f')
  await advance(400)
  type('fork')
  await advance(100)
  act(() => result.current.submitSearch())
  expect(list.mock.calls.map(([contract]) => contract.search)).toEqual(['f', 'fork'])
  await advance(400)
  expect(list).toHaveBeenCalledTimes(2)
  type('forklift')
  type('')
  expect(result.current.isSearchUpdating).toBe(false)
  await advance(400)
  expect(list).toHaveBeenCalledTimes(2)
})

it('flushes filters, presets and sorting with the draft, and cancels on reset or unmount', async () => {
  const { type, list, result, unmount } = await setup()
  type('f')
  act(() => result.current.updateFilter('statusFilter', 'submitted'))
  type('fo')
  act(() => result.current.toggleQuickFilter('urgent'))
  type('for')
  act(() => result.current.updateSort('priority'))
  const executions = list.mock.calls.map(([contract, page]) => [
    contract.search, contract.status, contract.priority, page?.sortField,
  ])
  expect(executions).toEqual([
    ['f', 'submitted', undefined, 'created'],
    ['fo', 'submitted', 'high', 'created'],
    ['for', 'submitted', 'high', 'priority'],
  ])
  type('fork')
  act(() => result.current.clearAllFilters())
  expect(result.current.filters.searchQuery).toBe('')
  await advance(400)
  type('lift')
  unmount()
  await advance(400)
  // Reset keeps the custom sort, so the unfiltered page is a new key.
  expect(list.mock.calls.map(([contract]) => contract.search)).toEqual(['f', 'fo', 'for', undefined])
})

it('keeps the old page until the term commits and fetches only page one', async () => {
  const { type, list, result } = await setup()
  act(() => result.current.setCurrentPage(3))
  await advance(10)
  list.mockClear()
  type('f')
  await advance(100)
  type('fo')
  expect(result.current.currentPage).toBe(3)
  await advance(300)
  expect(result.current.currentPage).toBe(3)
  expect(result.current.isSearchUpdating).toBe(true)
  await advance(10)
  expect(result.current.currentPage).toBe(1)
  expect(list.mock.calls.map(([contract, page]) => [contract.search, page?.page])).toEqual([['fo', 1]])
})

it.each(['team', 'organization'])('never reuses placeholders across a %s change', async (change) => {
  const { type, result, list, rerender } = await setup()
  expect(result.current.workOrders[0].id).toBe('wo1')
  type('fork')
  if (change === 'team') scope.selectedTeamId = 'team-2'
  else scope.organization = 'org-2'
  rerender()
  expect(result.current.workOrders).toEqual([])
  await advance(400)
  expect(list).toHaveBeenCalledTimes(1)
  expect(list.mock.calls[0][0]).toMatchObject({
    organizationId: scope.organization,
    team: change === 'team' ? { kind: 'team', teamId: 'team-2' } : { kind: 'all' },
    search: 'fork',
  })
})

function pending() {
  return {
    status: 'pending', timestamp: Date.now(), organizationId: 'org-1', userId: 'user-1',
    retryCount: 0, maxRetries: 3, payloadSizeBytes: 100,
  } as const
}

function queuedEdit(): OfflineQueueItem {
  return {
    ...pending(), id: 'edit', type: 'work_order_update',
    payload: { workOrderId: 'wo1', data: { title: 'Crane edit' } },
  }
}

function queuedCreate(): OfflineQueueItem {
  return {
    ...pending(), id: 'local', type: 'work_order_create',
    payload: { equipmentId: 'e1', title: 'Crane new', description: '', priority: 'medium' },
  }
}

it('filters saved, edited and created rows immediately, then reconnects with only the latest text', async () => {
  const { type, list, result } = await setup()
  type('obsolete')
  await advance(80)
  scope.queuedItems = [queuedEdit(), queuedCreate()]
  act(() => {
    client.setQueryData(offlineSavedKeys.workOrderList('org-1', 'org-admin'), [row, { ...row, id: 'wo2', title: 'Truck' }])
    window.dispatchEvent(new Event('offline'))
  })
  type('truck')
  expect(result.current.workOrders.map(order => order.id)).toEqual(['wo2'])
  type('crane')
  expect(result.current.workOrders.map(order => order.title)).toEqual(['Crane new', 'Crane edit'])
  expect(result.current.isSearchUpdating).toBe(false)
  await advance(400)
  expect(list).not.toHaveBeenCalled()
  act(() => { window.dispatchEvent(new Event('online')) })
  await advance(400)
  expect(list.mock.calls.map(([contract]) => contract.search)).toEqual(['crane'])
})

it('keeps feedback off for a background refresh of the same search', async () => {
  const { type, list, result } = await setup()
  type('fork')
  await advance(300)
  await advance(10)
  act(() => { void client.invalidateQueries({ queryKey: ['work-orders'] }) })
  expect(list).toHaveBeenCalledTimes(2)
  expect(result.current.isSearchUpdating).toBe(false)
  await advance(10)
})

it('retains rows while searching, ignores late results and clears feedback on failure', async () => {
  const { type, list, result } = await setup()
  let finish: () => void = vi.fn()
  list.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ data: [], count: 0 })
  }))
  type('older')
  expect(result.current.isSearchUpdating).toBe(true)
  await advance(300)
  await advance(10)
  expect(result.current.isSearchUpdating).toBe(true)
  expect(result.current.isLoading).toBe(false)
  expect(result.current.workOrders[0].id).toBe('wo1')
  type('newer')
  await advance(300)
  await advance(10)
  expect(result.current.isSearchUpdating).toBe(false)
  finish()
  await advance(10)
  expect(result.current.workOrders[0].id).toBe('wo1')
  list.mockRejectedValueOnce(new Error('unavailable'))
  type('failed')
  await advance(300)
  await advance(10)
  expect(result.current.isSearchUpdating).toBe(false)
  expect(result.current.listError).toBe(true)
  type('retry')
  await advance(300)
  await advance(10)
  expect(result.current.totalFilteredCount).toBe(1)
})


const forklift = { ...row, title: 'Forklift hydraulic repair', created_date: '2026-12-01' }
const crane = {
  ...row, id: 'wo2', title: 'Crane inspection', created_date: '2026-12-02',
  assignee_id: 'user-2', assignee: { id: 'user-2', name: 'Alex' },
  equipment: { id: 'e1', name: 'Hoist', team_id: 'team-1', teams: { id: 'team-1', name: 'Rigging' } },
}
const truck = { ...row, id: 'wo3', title: 'Truck transmission service', created_date: '2026-12-03' }
const savedKey = offlineSavedKeys.workOrderList('org-1', 'org-admin')

function disconnectWithoutDownload() {
  expect(client.getQueryData(savedKey)).toBeUndefined()
  act(() => { window.dispatchEvent(new Event('offline')) })
}

it('searches the original page repeatedly without a download, including joined names', async () => {
  seedSupabaseMock({ work_orders: [crane, truck] })
  const { type, result, list } = await setup()
  disconnectWithoutDownload()
  for (const term of ['Crane', 'Alex', 'Hoist', 'Rigging']) {
    type(term)
    expect(result.current.workOrders.map(order => order.id)).toEqual(['wo2'])
    expect(result.current.totalFilteredCount).toBe(1)
  }
  type('truck')
  expect(result.current.workOrders.map(order => order.id)).toEqual(['wo3'])
  type('')
  expect(result.current.workOrders.map(order => order.id).sort()).toEqual(['wo1', 'wo2', 'wo3'])
  expect(result.current.offlineCoverage).toBe('partial')
  expect(result.current.totalAccessibleCount).toBe(3)
  await advance(400)
  expect(list).not.toHaveBeenCalled()
  expect(supabase.from).not.toHaveBeenCalled()
})

it.each(['offline', 'typing', 'fetching', 'settled'])('does not show Forklift as Crane when disconnected (%s)', async phase => {
  resetSupabaseMock()
  seedSupabaseMock({ work_orders: [forklift] })
  const { type, list, result } = await setup()
  expect(result.current.workOrders[0].title).toBe(forklift.title)
  if (phase === 'settled') {
    type('Forklift')
    await advance(300)
    await advance(10)
    expect(list.mock.calls[0][0].search).toBe('Forklift')
  }
  if (phase === 'fetching') {
    list.mockImplementationOnce(() => new Promise(() => {}))
    type('Crane')
    await advance(300)
    expect(result.current.isSearchUpdating).toBe(true)
  }
  if (phase === 'typing') {
    type('Crane')
    await advance(100)
  }
  list.mockClear()
  disconnectWithoutDownload()
  type('Crane')
  expect(result.current.workOrders.map(order => order.title)).toEqual([])
  expect(result.current.totalFilteredCount).toBe(0)
  expect(result.current.offlineCoverage).toBe('partial')
  expect(result.current.isSearchUpdating).toBe(false)
  await advance(500)
  expect(list).not.toHaveBeenCalled()
})

it('uses distinct cached search rows and resumes only the latest search on reconnect', async () => {
  const { type, list, result } = await setup()
  // The scenario mock does not parse PostgREST OR clauses. Seed each server response separately.
  resetSupabaseMock()
  seedSupabaseMock({ work_orders: [crane] })
  type('crane')
  await advance(300)
  await advance(10)
  expect(result.current.workOrders[0].id).toBe('wo2')
  type('')
  disconnectWithoutDownload()
  type('crane')
  expect(result.current.workOrders.map(order => order.id)).toEqual(['wo2'])
  type('cran')
  expect(result.current.workOrders.map(order => order.id)).toEqual(['wo2'])
  type('fork')
  expect(result.current.workOrders.map(order => order.id)).toEqual(['wo1'])
  type('truck')
  expect(result.current.workOrders).toEqual([])
  resetSupabaseMock()
  seedSupabaseMock({ work_orders: [truck] })
  act(() => { window.dispatchEvent(new Event('online')) })
  expect(result.current.workOrders).toEqual([])
  expect(result.current.isSearchUpdating).toBe(true)
  expect(result.current.offlineCoverage).toBe('partial')
  await advance(400)
  expect(list.mock.calls.map(([contract]) => contract.search)).toEqual(['crane', 'truck'])
  expect(result.current.workOrders.map(order => order.id)).toEqual(['wo3'])
  expect(result.current.offlineCoverage).toBeUndefined()
})

it('limits pagination to available rows even when the cached server count is larger', async () => {
  const { list, result, type } = await setup()
  list.mockResolvedValueOnce({ data: result.current.workOrders, count: 50 })
  act(() => result.current.setCurrentPage(3))
  await advance(10)
  expect(result.current.totalFilteredCount).toBe(50)
  disconnectWithoutDownload()
  expect(result.current.currentPage).toBe(1)
  expect(result.current.totalFilteredCount).toBe(1)
  type('fork')
  expect(result.current.workOrders.map(order => order.id)).toEqual(['wo1'])
  type('')
  expect(result.current.workOrders).toHaveLength(1)
})

it.each(['team', 'organization', 'access'])('discards offline rows on a change of %s', async change => {
  const { type, result, rerender } = await setup()
  disconnectWithoutDownload()
  type('fork')
  expect(result.current.workOrders).toHaveLength(1)
  if (change === 'team') scope.selectedTeamId = 'team-2'
  if (change === 'organization') scope.organization = 'org-2'
  if (change === 'access') scope.isManager = false
  rerender()
  expect(result.current.workOrders).toEqual([])
  expect(result.current.offlineCoverage).toBe('unavailable')
  expect(supabase.from).not.toHaveBeenCalled()
})

it('distinguishes no offline data from searchable pending creations', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  const { result, type, rerender, list } = await setup()
  expect(client.isFetching()).toBe(0)
  expect(result.current.workOrders).toEqual([])
  expect(result.current.offlineCoverage).toBe('unavailable')
  scope.queuedItems = [queuedCreate()]
  rerender()
  type('crane')
  expect(result.current.workOrders.map(order => order.title)).toEqual(['Crane new'])
  expect(result.current.totalFilteredCount).toBe(1)
  expect(result.current.offlineCoverage).toBe('partial')
  type('fork')
  expect(result.current.workOrders).toEqual([])
  expect(result.current.offlineCoverage).toBe('partial')
  expect(list).not.toHaveBeenCalled()
})

it('filters a partial page after queued edits and status changes, and counts each creation once', async () => {
  seedSupabaseMock({ work_orders: [truck] })
  const { type, result } = await setup()
  scope.queuedItems = [
    queuedCreate(), queuedEdit(),
    { ...pending(), id: 'status', type: 'work_order_status', payload: { workOrderId: 'wo1', newStatus: 'in_progress' } },
  ]
  disconnectWithoutDownload()
  type('crane')
  expect(result.current.workOrders.map(order => order.title)).toEqual(['Crane new', 'Crane edit'])
  expect(result.current.totalFilteredCount).toBe(2)
  act(() => result.current.updateFilter('statusFilter', 'in_progress'))
  expect(result.current.workOrders.map(order => order.id)).toEqual(['wo1'])
  type('fork')
  expect(result.current.workOrders).toEqual([])
})

it('continues to sort and page the completed download instead of the placeholder page', async () => {
  const { type, result } = await setup()
  const rows = Array.from({ length: 14 }, (_, n) => ({
    ...crane, id: String(n), created_date: new Date(2026, 0, n + 1).toISOString(),
  }))
  act(() => {
    client.setQueryData(savedKey, rows)
    window.dispatchEvent(new Event('offline'))
  })
  type('Crane')
  act(() => result.current.updateSort('created', 'asc'))
  expect(result.current.totalFilteredCount).toBe(14)
  expect(result.current.workOrders[0].id).toBe('0')
  act(() => result.current.setCurrentPage(2))
  expect(result.current.workOrders.map(order => order.id)).toEqual(['12', '13'])
  expect(result.current.offlineCoverage).toBeUndefined()
})
