import type { WorkOrderStatus } from '@/features/work-orders/types/workOrder';
import type { TeamRole } from '@/types/permissions';

export type TeamMembershipRole = {
  teamId?: string;
  team_id?: string;
  role: TeamRole;
};

export type WorkOrderNotePermissionInput = {
  status: WorkOrderStatus;
  teamId?: string | null;
  createdBy?: string | null;
  userId?: string | null;
  isOrgAdmin: boolean;
  teamMemberships: readonly TeamMembershipRole[];
};

const FIELD_TEAM_ROLES: ReadonlySet<TeamRole> = new Set(['owner', 'manager', 'technician']);
const NOTE_AUTHOR_TEAM_ROLES: ReadonlySet<TeamRole> = new Set([
  'owner',
  'manager',
  'technician',
  'requestor',
]);

export function isWorkOrderCancelled(status: WorkOrderStatus): boolean {
  return status === 'cancelled';
}

export function isWorkOrderEditLocked(status: WorkOrderStatus): boolean {
  return status === 'completed' || status === 'cancelled';
}

function membershipTeamId(membership: TeamMembershipRole): string | undefined {
  return membership.teamId ?? membership.team_id;
}

function teamRoleOnWorkOrder(
  teamMemberships: readonly TeamMembershipRole[],
  teamId?: string | null,
): TeamRole | undefined {
  if (!teamId) {
    return undefined;
  }

  return teamMemberships.find((membership) => membershipTeamId(membership) === teamId)?.role;
}

export function canUsePrivateWorkOrderNotes(input: WorkOrderNotePermissionInput): boolean {
  if (input.isOrgAdmin) {
    return true;
  }

  const teamRole = teamRoleOnWorkOrder(input.teamMemberships, input.teamId);
  return teamRole !== undefined && FIELD_TEAM_ROLES.has(teamRole);
}

// The underlying permission also controls who sees the locked composer and reopen guidance.
export function getWorkOrderNoteAccess(input: WorkOrderNotePermissionInput) {
  const baseCanAddNotes = canAddWorkOrderNotes(input);
  return {
    baseCanAddNotes,
    canAddNotes: baseCanAddNotes && !isWorkOrderEditLocked(input.status),
  };
}

export function canAddWorkOrderNotes(input: WorkOrderNotePermissionInput): boolean {
  if (isWorkOrderCancelled(input.status)) {
    return false;
  }

  if (input.isOrgAdmin) {
    return true;
  }

  if (input.userId && input.createdBy === input.userId) {
    return true;
  }

  const teamRole = teamRoleOnWorkOrder(input.teamMemberships, input.teamId);
  return teamRole !== undefined && NOTE_AUTHOR_TEAM_ROLES.has(teamRole);
}
