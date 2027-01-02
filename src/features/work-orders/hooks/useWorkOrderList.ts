import { hashKey, useQuery } from '@tanstack/react-query'
import { workOrders } from '@/lib/queryKeys'
import { getFilteredList } from '@/features/work-orders/services/workOrderListService'
import type {
  WorkOrderListContract,
  WorkOrderListPagination,
  WorkOrderListResult,
} from '@/features/work-orders/utils/workOrderListContract'

function listScope(contract: WorkOrderListContract) {
  return hashKey([contract.organizationId, contract.team, contract.access, contract.submittedReview])
}

export function useWorkOrderList(
  contract: WorkOrderListContract | undefined,
  pagination: WorkOrderListPagination,
  options?: { enabled?: boolean },
) {
  const enabled = (options?.enabled ?? true) && Boolean(contract)

  return useQuery({
    queryKey: contract
      ? workOrders.pagedList(contract.organizationId, { contract, pagination })
      : workOrders.pagedList('unknown'),
    queryFn: async (): Promise<WorkOrderListResult & { previousSearchPage?: number }> => {
      if (!contract) {
        return { data: [], count: 0 }
      }
      return getFilteredList(contract, pagination)
    },
    enabled,
    staleTime: contract?.submittedReview ? 0 : 60 * 1000,
    refetchOnWindowFocus: Boolean(contract?.submittedReview),
    refetchInterval: contract?.submittedReview ? 60_000 : false,
    placeholderData: (data, previousQuery) => {
      const previous = previousQuery?.queryKey[3]
      if (contract?.submittedReview || !data || !previous || !contract || listScope(previous.contract) !== listScope(contract)) {
        return undefined
      }
      // Keep the footer aligned with the visible rows until the new search resolves.
      return previous.contract.search === contract.search
        ? data
        : { ...data, previousSearchPage: previous.pagination.page }
    },
  })
}
