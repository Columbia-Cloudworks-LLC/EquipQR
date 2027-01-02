import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, expect, it, vi } from 'vitest'
import type { PropsWithChildren } from 'react'
import { getSubmittedRequestCounts } from '../services/workOrderListService'
import { useSubmittedRequests, useSubmittedReviewQueues } from './useSubmittedRequests'

vi.mock('../services/workOrderListService', () => ({ getSubmittedRequestCounts: vi.fn() }))

const scope: Parameters<typeof useSubmittedRequests>[0] = {
  organization: {
    id: 'org', name: 'Shop', userStatus: 'active', userRole: 'member', plan: 'free',
    memberCount: 3, maxMembers: 10, features: [], billingCycle: 'monthly', scanLocationCollectionEnabled: true,
  },
  user: {
    userId: 'user', organizationId: 'org', userRole: 'member',
    teamMemberships: [
      { teamId: 'managed', role: 'manager' }, { teamId: 'field', role: 'technician' },
      { teamId: 'shop', role: 'requestor' }, { teamId: 'other', role: 'viewer' },
    ],
  },
  selectedTeamId: null,
  userTeamIds: ['managed', 'field', 'shop', 'other'],
}

function wrapper({ children }: PropsWithChildren) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getSubmittedRequestCounts).mockResolvedValue({ total: 15, pm: 2 })
})

it('limits mixed-role staff to teams they manage, including when All teams is selected', async () => {
  const { result } = renderHook(() => useSubmittedRequests(scope, true), { wrapper })
  await waitFor(() => expect(result.current.summary?.counts).toEqual({ total: 15, pm: 2 }))
  expect(result.current.contract?.access).toEqual({ kind: 'teams', teamIds: ['managed'] })
  expect(getSubmittedRequestCounts).toHaveBeenCalledWith(result.current.contract)
})

it.each(['shop', 'field', 'other', 'unassigned'])('hides other roles and unassigned equipment on %s', selectedTeamId => {
  const { result } = renderHook(() => useSubmittedRequests({ ...scope, selectedTeamId }, true), { wrapper })
  expect(result.current.summary).toBeUndefined()
  expect(getSubmittedRequestCounts).not.toHaveBeenCalled()
})

it('does not use stale memberships, support access, inactive users or saved counts offline', () => {
  const { organization, user } = scope
  if (!organization || !user) throw new Error('Missing fixture')
  const { result, rerender } = renderHook((input: typeof scope) => useSubmittedRequests(input, true), {
    wrapper, initialProps: { ...scope, userTeamIds: ['field'] },
  })
  expect(result.current.contract).toBeUndefined()
  rerender({ ...scope, user: { ...user, organizationId: 'other' } })
  rerender({ ...scope, organization: { ...organization, isSupportAccess: true } })
  rerender({ ...scope, organization: { ...organization, userStatus: 'inactive' } })
  expect(getSubmittedRequestCounts).not.toHaveBeenCalled()
})

it('keeps an empty queue quiet and distinguishes an unavailable count', async () => {
  vi.mocked(getSubmittedRequestCounts).mockResolvedValueOnce({ total: 0, pm: 0 })
  const { result, rerender } = renderHook((input: typeof scope) => useSubmittedRequests(input, true), {
    wrapper, initialProps: scope,
  })
  await waitFor(() => expect(getSubmittedRequestCounts).toHaveBeenCalledOnce())
  expect(result.current.summary).toBeUndefined()
  vi.mocked(getSubmittedRequestCounts).mockRejectedValueOnce(new Error('Unavailable'))
  rerender({ ...scope, selectedTeamId: 'managed' })
  await waitFor(() => expect(result.current.summary).toEqual({ counts: undefined, managedTeamsOnly: true }))
})

function shopScope(userRole: 'owner' | 'admin', selectedTeamId: string | null): typeof scope {
  if (!scope.organization || !scope.user) throw new Error('Missing fixture')
  return {
    organization: { ...scope.organization, userRole },
    user: { ...scope.user, userRole, teamMemberships: [] },
    userTeamIds: [], selectedTeamId,
  }
}

it.each(['owner', 'admin'] as const)('compares the selected scope to the complete %s queue including equipment without teams', async role => {
  vi.mocked(getSubmittedRequestCounts).mockImplementation(async ({ team }) =>
    team.kind === 'all' ? { total: 4, pm: 1 } : { total: 1, pm: 0 })
  const { result, rerender } = renderHook((online: boolean) =>
    useSubmittedReviewQueues(shopScope(role, role === 'owner' ? 'field' : 'unassigned'), online), { wrapper, initialProps: true })
  await waitFor(() => expect(result.current.acrossTeams).toEqual({
    counts: { total: 4, pm: 1 }, managedTeamsOnly: false, outside: 3,
  }))
  expect(result.current.summary?.counts?.total).toBe(1)
  expect(getSubmittedRequestCounts).toHaveBeenCalledWith(expect.objectContaining({
    organizationId: 'org', team: { kind: 'all' }, access: { kind: 'org_admin' }, status: 'submitted', submittedReview: true,
  }))
  rerender(false)
  expect(result.current.summary).toBeUndefined()
  expect(result.current.acrossTeams).toBeUndefined()
})

it('keeps a PM visible on a different team when the selected team has zero requests', async () => {
  vi.mocked(getSubmittedRequestCounts).mockImplementation(async ({ team }) =>
    team.kind === 'all' ? { total: 1, pm: 1 } : { total: 0, pm: 0 })
  const { result } = renderHook(() => useSubmittedReviewQueues(shopScope('owner', 'empty'), true), { wrapper })
  await waitFor(() => expect(result.current.acrossTeams?.counts).toEqual({ total: 1, pm: 1 }))
  expect(result.current.summary).toBeUndefined()
})

it('does not flash an outside-team count while loading or repeat a fully covered queue', async () => {
  let finish: (value: { total: number; pm: number }) => void = () => undefined
  const selected = new Promise<{ total: number; pm: number }>(resolve => { finish = resolve })
  vi.mocked(getSubmittedRequestCounts).mockImplementation(async ({ team }) =>
    team.kind === 'all' ? { total: 2, pm: 1 } : selected)
  const { result } = renderHook(() => useSubmittedReviewQueues(shopScope('owner', 'field'), true), { wrapper })
  await waitFor(() => expect(getSubmittedRequestCounts).toHaveBeenCalledTimes(2))
  expect(result.current.pending).toBe(true)
  expect(result.current.acrossTeams).toBeUndefined()
  finish({ total: 2, pm: 1 })
  await waitFor(() => expect(result.current.summary?.counts?.total).toBe(2))
  expect(result.current.acrossTeams).toBeUndefined()
})

it.each(['all', 'team'])('keeps a scoped review link without calculating a difference if the %s count fails', async failed => {
  vi.mocked(getSubmittedRequestCounts).mockImplementation(async ({ team }) => {
    if (team.kind === failed) throw new Error('Unavailable')
    return { total: 3, pm: undefined }
  })
  const { result } = renderHook(() => useSubmittedReviewQueues(shopScope('owner', 'field'), true), { wrapper })
  await waitFor(() => expect(result.current.acrossTeams).toBeDefined())
  expect(result.current.acrossTeams?.outside).toBeUndefined()
  expect(result.current.acrossTeams?.counts?.total).toBe(failed === 'all' ? undefined : 3)
})

it.each([null, 'managed'])('requests just one count for a manager already covering all managed teams with %s', async selectedTeamId => {
  const { result } = renderHook(() => useSubmittedReviewQueues({ ...scope, selectedTeamId }, true), { wrapper })
  await waitFor(() => expect(result.current.summary?.counts?.total).toBe(15))
  expect(result.current.acrossTeams).toBeUndefined()
  expect(getSubmittedRequestCounts).toHaveBeenCalledOnce()
})

it('offers the managed queue from a technician selection without including other memberships', async () => {
  const { result } = renderHook(() => useSubmittedReviewQueues({ ...scope, selectedTeamId: 'field' }, true), { wrapper })
  await waitFor(() => expect(result.current.acrossTeams).toEqual({
    counts: { total: 15, pm: 2 }, managedTeamsOnly: true, outside: 15,
  }))
  expect(result.current.summary).toBeUndefined()
  expect(getSubmittedRequestCounts).toHaveBeenCalledOnce()
  expect(getSubmittedRequestCounts).toHaveBeenCalledWith(expect.objectContaining({
    team: { kind: 'all' }, access: { kind: 'teams', teamIds: ['managed'] },
  }))
})

it('skips both counts for non-dispatchers and stale team memberships', () => {
  const { result } = renderHook(() => useSubmittedReviewQueues({
    ...scope, selectedTeamId: 'field', userTeamIds: ['field', 'shop', 'other'],
  }, true), { wrapper })
  expect(result.current.summary).toBeUndefined()
  expect(result.current.acrossTeams).toBeUndefined()
  expect(getSubmittedRequestCounts).not.toHaveBeenCalled()
})
