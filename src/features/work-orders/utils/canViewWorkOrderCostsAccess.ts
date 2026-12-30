import type { TeamMembership } from '@/contexts/team-context';
import {
  type SelectedTeamId,
} from '@/contexts/selected-team-context';

/** Team roles that mirror `can_access_work_order_costs` RLS on the WO team. */
export const OPERATIONAL_TEAM_MEMBER_ROLES = ['owner', 'manager', 'technician'] as const;

export interface WorkOrderCostAccessContext {
  userId: string | undefined;
  isOrgAdmin: boolean;
  teamMemberships: TeamMembership[];
}

export interface WorkOrderCostAccessWorkOrder {
  /** The work order's team is its equipment's team. */
  equipmentTeamId?: string | null;
  assignee_id?: string | null;
}

function isOperationalTeamRole(role: TeamMembership['role'] | string): boolean {
  return (OPERATIONAL_TEAM_MEMBER_ROLES as readonly string[]).includes(role);
}

/**
 * Mirrors `public.can_access_work_order_costs` for client-side UI gating.
 */
export function canLogWorkOrderUsage(
  workOrder: WorkOrderCostAccessWorkOrder | null | undefined,
  ctx: WorkOrderCostAccessContext,
): boolean {
  if (!workOrder || !ctx.userId) {
    return false;
  }

  if (ctx.isOrgAdmin) {
    return true;
  }

  if (workOrder.assignee_id === ctx.userId) {
    return true;
  }

  if (!workOrder.equipmentTeamId) {
    return false;
  }

  return ctx.teamMemberships.some(
    (membership) =>
      membership.team_id === workOrder.equipmentTeamId &&
      isOperationalTeamRole(membership.role),
  );
}

// Operational permissions follow the team. Pricing always follows the organization role.
export function canViewWorkOrderCostsForWorkOrder(
  workOrder: WorkOrderCostAccessWorkOrder | null | undefined,
  ctx: WorkOrderCostAccessContext,
): boolean {
  return Boolean(workOrder && ctx.userId && ctx.isOrgAdmin);
}

export function canViewWorkOrderCostsForSelectedTeam(
  _selectedTeamId: SelectedTeamId,
  ctx: WorkOrderCostAccessContext,
): boolean {
  return Boolean(ctx.userId && ctx.isOrgAdmin);
}
