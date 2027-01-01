import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, expect, it, vi } from 'vitest'
import type { PropsWithChildren } from 'react'
import { getSubmittedRequestCounts } from '../services/workOrderListService'
import { useSubmittedRequests } from './useSubmittedRequests'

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
