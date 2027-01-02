import { useTeams } from '@/features/teams/hooks/useTeams';
import { isOrgAdminRole } from '@/features/teams/utils/teamAccessScope';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useTeam } from '@/features/teams/hooks/useTeam';
import { logger } from '@/utils/logger';
import {
  SelectedTeamContext,
  UNASSIGNED_TEAM_ID,
  type SelectedTeamContextType,
  type SelectedTeamId,
} from './selected-team-context';
import { useWhenPreferenceStorageAllowed } from '@/contexts/CookieConsentContext';
import {
  getPreferenceLocalStorage,
  removePreferenceLocalStorage,
  setPreferenceLocalStorage,
} from '@/lib/cookieConsent';

const STORAGE_KEY_PREFIX = 'equipqr:selectedTeamId:';

const storageKeyFor = (organizationId: string | null) =>
  organizationId ? `${STORAGE_KEY_PREFIX}${organizationId}` : null;

const readStoredTeamId = (organizationId: string | null): SelectedTeamId => {
  const key = storageKeyFor(organizationId);
  if (!key) return null;
  try {
    return getPreferenceLocalStorage(key);
  } catch (error) {
    logger.warn('SelectedTeamProvider: failed to read selected team from storage', error);
    return null;
  }
};

const writeStoredTeamId = (organizationId: string | null, teamId: SelectedTeamId): void => {
  const key = storageKeyFor(organizationId);
  if (!key) return;
  try {
    if (teamId) {
      setPreferenceLocalStorage(key, teamId);
    } else {
      removePreferenceLocalStorage(key);
    }
  } catch (error) {
    logger.warn('SelectedTeamProvider: failed to persist selected team to storage', error);
  }
};

export const SelectedTeamProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { organizationId, currentOrganization } = useOrganization();
  const isAdmin = isOrgAdminRole(currentOrganization?.userRole);
  const directory = useTeams(organizationId ?? undefined, { enabled: isAdmin });
  const { teamMemberships, isLoading: teamMembershipsLoading } = useTeam();

  const filterTeams = useMemo(() =>
    isAdmin
      ? directory.teams.map(({ id, name }) => ({ team_id: id, team_name: name }))
      : teamMemberships,
  [directory.teams, isAdmin, teamMemberships]);
  const waitingForTeams = isAdmin ? directory.isLoading || directory.isError : teamMembershipsLoading;

  const [selectedTeamId, setSelectedTeamIdState] = useState<SelectedTeamId>(null);
  const selectedTeamIdRef = useRef(selectedTeamId);
  selectedTeamIdRef.current = selectedTeamId;

  // Re-hydrate when the active organization changes.
  useEffect(() => {
    setSelectedTeamIdState(readStoredTeamId(organizationId));
  }, [organizationId]);

  // Accept mid-session: restore stored team, or flush a pre-consent selection.
  const rehydrateOrFlushTeam = useCallback(() => {
    const stored = readStoredTeamId(organizationId);
    if (stored) {
      setSelectedTeamIdState(stored);
      return;
    }
    writeStoredTeamId(organizationId, selectedTeamIdRef.current);
  }, [organizationId]);
  useWhenPreferenceStorageAllowed(rehydrateOrFlushTeam);

  // An administrator can filter by any team, even without a personal membership.
  useEffect(() => {
    if (!selectedTeamId || waitingForTeams) return;
    const stillVisible = selectedTeamId === UNASSIGNED_TEAM_ID
      ? isAdmin
      : filterTeams.some(team => team.team_id === selectedTeamId);
    if (!stillVisible) {
      setSelectedTeamIdState(null);
      writeStoredTeamId(organizationId, null);
    }
  }, [selectedTeamId, filterTeams, isAdmin, waitingForTeams, organizationId]);

  const setSelectedTeamId = useCallback(
    (teamId: SelectedTeamId) => {
      setSelectedTeamIdState(teamId);
      writeStoredTeamId(organizationId, teamId);
    },
    [organizationId]
  );

  const selectedTeam = useMemo(
    () =>
      selectedTeamId && selectedTeamId !== UNASSIGNED_TEAM_ID
        ? filterTeams.find((m) => m.team_id === selectedTeamId) ?? null
        : null,
    [selectedTeamId, filterTeams]
  );

  const value = useMemo<SelectedTeamContextType>(
    () => ({ selectedTeamId, selectedTeam, setSelectedTeamId, filterTeams }),
    [selectedTeamId, selectedTeam, setSelectedTeamId, filterTeams]
  );

  return (
    <SelectedTeamContext.Provider value={value}>
      {children}
    </SelectedTeamContext.Provider>
  );
};
