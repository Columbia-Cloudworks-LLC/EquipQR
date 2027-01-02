import { purgeRemovedOrganizationReads } from '@/lib/offlineAccount';
import { useState, useCallback, useRef, useLayoutEffect } from 'react';
import { User } from '@supabase/supabase-js';
import type { SessionData, SessionTeamMembership, SessionOrganization } from '@/types/session';
import { SessionDataService } from '@/services/sessionDataService';
import { SessionStorageService } from '@/services/sessionStorageService';
import { getOrganizationPreference, saveOrganizationPreference, shouldRefreshSession, getSessionVersion } from '@/utils/sessionPersistence';
import { logger } from '@/utils/logger';
import {
  buildEmptySessionData,
  resolvePrioritizedOrgId,
  shouldSkipSessionRefresh,
} from '@/hooks/sessionManagerRefresh';

interface UseSessionManagerProps {
  user: User | null;
  authLoading: boolean;
  onSessionUpdate: (data: SessionData) => void;
  onError: (error: string) => void;
}

interface InitializeSessionResult {
  waitForAuth?: boolean;
  shouldLoadFromCache?: boolean;
  cachedData?: SessionData | null;
  needsRefresh?: boolean;
}

export const useSessionManager = ({ user, authLoading, onSessionUpdate, onError }: UseSessionManagerProps) => {
  const [lastRefreshTime, setLastRefreshTime] = useState<string | null>(null);

  // Ignore requests that finished after another switch or a change of account.
  const revision = useRef(0);
  useLayoutEffect(() => () => { revision.current += 1; }, [user?.id]);

  const createSessionData = useCallback((
    organizations: SessionOrganization[],
    currentOrganizationId: string | null,
    teamMemberships: SessionTeamMembership[]
  ): SessionData => {
    return {
      organizations,
      currentOrganizationId,
      teamMemberships,
      lastUpdated: new Date().toISOString(),
      version: getSessionVersion()
    };
  }, []);

  const refreshSession = useCallback(async (force: boolean = false, preserveOrgSelection: boolean = false) => {
    if (!user) {
      onSessionUpdate(buildEmptySessionData());
      return;
    }

    if (shouldSkipSessionRefresh(force, lastRefreshTime)) {
      return;
    }

    const request = revision.current;
    try {
      onError('');

      const userPreference = getOrganizationPreference();
      const storedData = SessionStorageService.loadSessionFromStorage(user.id);
      const prioritizedOrgId = resolvePrioritizedOrgId(
        preserveOrgSelection,
        storedData?.currentOrganizationId,
        userPreference?.selectedOrgId
      );

      const { organizations, currentOrganizationId, teamMemberships } =
        await SessionDataService.fetchSessionData(
          user.id,
          prioritizedOrgId ?? undefined,
          storedData?.currentOrganizationId ?? undefined
        );

      if (request !== revision.current) return;
      void purgeRemovedOrganizationReads(user.id, organizations.map(org => org.id))
        .catch(() => logger.warn('Offline read cleanup incomplete'));
      const newSessionData = createSessionData(organizations, currentOrganizationId, teamMemberships);

      onSessionUpdate(newSessionData);
      SessionStorageService.saveSessionToStorage(newSessionData, user.id);
      setLastRefreshTime(new Date().toISOString());
    } catch (err) {
      if (request !== revision.current) return;
      console.error('Error refreshing session:', err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to refresh session';
      onError(errorMessage);

      if (force) {
        return;
      }

      const cachedData = SessionStorageService.loadSessionFromStorage(user.id);
      if (cachedData && SessionStorageService.isSessionVersionValid(cachedData)) {
        onSessionUpdate(cachedData);
      }
    }
  }, [user, lastRefreshTime, onSessionUpdate, onError, createSessionData]);

  const switchOrganization = useCallback(async (
    organizationId: string,
    sessionData: SessionData | null
  ) => {
    if (!sessionData || !user) throw new Error('Sign in before switching organizations.');
    
    const organization = sessionData.organizations.find(org => org.id === organizationId);
    if (!organization) {
      logger.warn('Organization not found during session switch', { organizationId });
      throw new Error(`Organization ${organizationId} not found in user's organizations`);
    }
    
    try {
      const request = ++revision.current;
      // Fetch team memberships before mutating preference / session so a failed
      // RPC cannot leave localStorage on the new org while sessionData stays old.
      const teamMemberships = await SessionDataService.fetchTeamMemberships(user.id, organizationId);

      if (request !== revision.current) throw new Error('Organization switch superseded.');
      revision.current += 1;
      saveOrganizationPreference(organizationId);

      const updatedSessionData = createSessionData(
        sessionData.organizations,
        organizationId,
        teamMemberships
      );

      onSessionUpdate(updatedSessionData);
      SessionStorageService.saveSessionToStorage(updatedSessionData, user.id);
    } catch (error) {
      logger.error('Error switching organization', error);
      throw error;
    }
  }, [user, onSessionUpdate, createSessionData]);

  const shouldRefreshOnVisibility = useCallback((isVisible: boolean): boolean => {
    if (!isVisible || !user || !lastRefreshTime) return false;
    
    const lastRefresh = new Date(lastRefreshTime);
    const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000);
    
    return lastRefresh < thirtyMinutesAgo;
  }, [user, lastRefreshTime]);

  const initializeSession = useCallback((): InitializeSessionResult => {
    if (!user) {
      if (authLoading) {
        return { waitForAuth: true };
      }
      SessionStorageService.clearSessionStorage();
      return { shouldLoadFromCache: false, cachedData: null };
    }

    // Try to load from cache first
    const cachedData = SessionStorageService.loadSessionFromStorage(user.id);
    if (cachedData && SessionStorageService.isSessionVersionValid(cachedData)) {
      const needsRefresh = shouldRefreshSession(cachedData.lastUpdated);
      return { shouldLoadFromCache: true, cachedData, needsRefresh };
    }

    return { shouldLoadFromCache: false, cachedData: null };
  }, [user, authLoading]);

  return {
    refreshSession,
    switchOrganization,
    shouldRefreshOnVisibility,
    initializeSession
  };
};