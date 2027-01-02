import { useQuery } from '@tanstack/react-query'
import type { SelectedTeamId } from '@/contexts/selected-team-context'
import { dispatchAccess } from '../utils/dispatchAccess'
import { workOrders } from '@/lib/queryKeys'
import type { UserContext } from '@/types/permissions'
import type { SessionOrganization } from '@/types/session'
import { getSubmittedRequestCounts } from '../services/workOrderListService'
import { parseWorkOrderListContract, type WorkOrderListContract } from '../utils/workOrderListContract'
import { DEFAULT_WORK_ORDER_FILTERS } from './workOrderFilterUtils'

const submittedFilters = { ...DEFAULT_WORK_ORDER_FILTERS, statusFilter: 'submitted' }

type Scope = {
  organization: SessionOrganization | null
  user: UserContext | null
  selectedTeamId: SelectedTeamId
  userTeamIds: string[]
}

function submittedScope({ organization, user, selectedTeamId, userTeamIds }: Scope): WorkOrderListContract | undefined {
  const access = dispatchAccess(organization, user, userTeamIds)
  if (!access) return
  const { isOrgAdmin, managed } = access
  if (!isOrgAdmin && selectedTeamId && !managed.includes(selectedTeamId)) return

  return {
    ...parseWorkOrderListContract({
      organizationId: access.organizationId,
      currentUserId: access.userId,
      isOrgAdmin,
      userTeamIds: managed,
      selectedTeamId,
      filters: submittedFilters,
    }),
    submittedReview: true,
  }
}

export function useSubmittedRequests(scope: Scope, online: boolean) {
  const contract = submittedScope(scope)
  const enabled = online && Boolean(contract)
  const counts = useQuery({
    queryKey: [...workOrders.pagedList(scope.organization?.id ?? 'unknown'), 'submitted-count', scope.user?.userId,
      contract?.team, contract?.access],
    queryFn: () => {
      if (!contract) throw new Error('Missing submitted request scope')
      return getSubmittedRequestCounts(contract)
    },
    enabled,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  })

  return {
    contract,
    pending: enabled && counts.isPending,
    refetch: enabled ? counts.refetch : undefined,
    summary: enabled && (counts.isError || counts.data?.total)
      ? { counts: counts.isError ? undefined : counts.data, managedTeamsOnly: contract?.access.kind === 'teams' }
      : undefined,
  }
}

// The second count covers the exact list the user can open, including jobs
// without a team for an owner or admin. A technician-only selection can have
// no dispatch scope of its own while the user manages a different team.
export function useSubmittedReviewQueues(scope: Scope, online: boolean) {
  const selected = useSubmittedRequests(scope, online)
  const access = selected.contract?.access
  const otherTeamsPossible = scope.selectedTeamId !== null &&
    !(access?.kind === 'teams' && access.teamIds.length === 1)
  const all = useSubmittedRequests({ ...scope, selectedTeamId: null }, online && otherTeamsPossible)

  // An empty selection has zero jobs. A failed count is unknown. Never
  // subtract a missing count or call a pending selection empty.
  const selectedTotal = selected.summary ? selected.summary.counts?.total : 0
  const total = all.summary?.counts?.total
  const outside = total !== undefined && selectedTotal !== undefined ? total - selectedTotal : undefined
  const acrossTeams = !selected.pending && all.summary && (outside === undefined || outside > 0)
    ? { ...all.summary, outside }
    : undefined
  return { ...selected, acrossTeams }
}
