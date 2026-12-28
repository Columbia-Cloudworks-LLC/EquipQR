import { UNASSIGNED_TEAM_ID, type SelectedTeamId } from '@/contexts/selected-team-context';

export function canReadDashboardTeam(team: SelectedTeamId | undefined, memberships: string[], admin: boolean) {
  if (admin) return true;
  if (team === UNASSIGNED_TEAM_ID) return false;
  return team ? memberships.includes(team) : memberships.length > 0;
}

export function isAllTeamsScope(selectedTeamId: SelectedTeamId | undefined): boolean {
  return selectedTeamId === null || selectedTeamId === undefined;
}

export function selectedTeamIdToRpcParams(selectedTeamId: SelectedTeamId | undefined): {
  p_team_id: string | null;
  p_unassigned: boolean;
} {
  if (selectedTeamId === UNASSIGNED_TEAM_ID) {
    return { p_team_id: null, p_unassigned: true };
  }
  if (selectedTeamId) {
    return { p_team_id: selectedTeamId, p_unassigned: false };
  }
  return { p_team_id: null, p_unassigned: false };
}

type EquipmentQueryLike = {
  eq: (column: string, value: string) => EquipmentQueryLike;
  is: (column: string, value: null) => EquipmentQueryLike;
  in: (column: string, values: string[]) => EquipmentQueryLike;
};

/** Filter on a team directly or through an inner equipment join, without sending every machine ID. */
export function applySelectedTeamFilter<T extends EquipmentQueryLike>(
  query: T,
  selectedTeamId: SelectedTeamId | undefined,
  memberships?: string[],
  column = 'team_id',
): T {
  if (memberships && !canReadDashboardTeam(selectedTeamId, memberships, false)) {
    return query.in(column, []) as T;
  }
  if (selectedTeamId === UNASSIGNED_TEAM_ID) return query.is(column, null) as T;
  if (selectedTeamId) return query.eq(column, selectedTeamId) as T;
  return memberships ? query.in(column, memberships) as T : query;
}
