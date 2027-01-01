import { useQuery } from '@tanstack/react-query'
import type { SelectedTeamId } from '@/contexts/selected-team-context'
import { isOrgAdminRole } from '@/features/teams/utils/teamAccessScope'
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
  if (!organization || organization.userStatus !== 'active' || organization.isSupportAccess ||
      !user || user.organizationId !== organization.id || user.userRole !== organization.userRole) return

  const isOrgAdmin = isOrgAdminRole(organization.userRole)
  // Team membership alone may be read-only or for requesting work. Resolve
  // dispatch scope per team, even when the global picker says All teams.
  const managed = user.teamMemberships.filter(({ role, teamId }) =>
    role === 'manager' && userTeamIds.includes(teamId),
  ).map(({ teamId }) => teamId).sort()
  if (!isOrgAdmin && (!managed.length || (selectedTeamId && !managed.includes(selectedTeamId)))) return

  return {
    ...parseWorkOrderListContract({
      organizationId: organization.id,
      currentUserId: user.userId,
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
    summary: enabled && (counts.isError || counts.data?.total)
      ? { counts: counts.isError ? undefined : counts.data, managedTeamsOnly: contract?.access.kind === 'teams' }
      : undefined,
  }
}
