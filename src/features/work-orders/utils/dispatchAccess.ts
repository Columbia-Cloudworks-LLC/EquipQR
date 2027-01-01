import { isOrgAdminRole } from '@/features/teams/utils/teamAccessScope';
import type { UserContext } from '@/types/permissions';
import type { SessionOrganization } from '@/types/session';

/** Only active dispatchers can review a queue. A manager can be a technician
 * or a viewer on a different team, so intersect current memberships by role. */
export function dispatchAccess(
  organization: SessionOrganization | null,
  user: UserContext | null,
  userTeamIds: readonly string[],
) {
  if (!organization || organization.userStatus !== 'active' || organization.isSupportAccess ||
      !user || user.organizationId !== organization.id || user.userRole !== organization.userRole) return;

  const isOrgAdmin = isOrgAdminRole(organization.userRole);
  const managed = user.teamMemberships.filter(({ role, teamId }) =>
    role === 'manager' && userTeamIds.includes(teamId),
  ).map(({ teamId }) => teamId).sort();
  if (!isOrgAdmin && !managed.length) return;
  return { organizationId: organization.id, userId: user.userId, isOrgAdmin, managed };
}
