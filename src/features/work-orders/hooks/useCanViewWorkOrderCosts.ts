import { useOrganization } from '@/contexts/OrganizationContext';
import { useAuth } from '@/hooks/useAuth';
import { isOrgAdminRole } from '@/features/teams/utils/teamAccessScope';
import type { WorkOrderCostAccessWorkOrder } from '../utils/canViewWorkOrderCostsAccess';

export function useCanViewWorkOrderCosts(): boolean {
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  return Boolean(user?.id && isOrgAdminRole(currentOrganization?.userRole));
}

export function useCanViewWorkOrderCostsForWorkOrder(
  workOrder: WorkOrderCostAccessWorkOrder | null | undefined,
): boolean {
  return useCanViewWorkOrderCosts() && Boolean(workOrder);
}
