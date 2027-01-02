import { useQuery } from '@tanstack/react-query';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useTeamMembership } from '@/features/teams/hooks/useTeamMembership';
import { useAuth } from '@/hooks/useAuth';
import { useBrowserOnline } from '@/hooks/useBrowserOnline';
import { useUnifiedPermissions } from '@/hooks/useUnifiedPermissions';
import { dispatchAccess } from '../utils/dispatchAccess';

export type DispatchAccess = NonNullable<ReturnType<typeof dispatchAccess>>;

type DispatchFilter<T> = {
  eq(column: 'organization_id', value: string): T;
  in(column: 'team_id', values: string[]): T;
};

// Both lists must cover the operator's dispatch scope regardless of any
// narrower team filter selected on Home or Work Orders.
export function scopeDispatch<T extends DispatchFilter<T>>(query: T, access: DispatchAccess): T {
  const shop = query.eq('organization_id', access.organizationId);
  return access.isOrgAdmin ? shop : shop.in('team_id', access.managed);
}

export function useDispatchQueue<T>(
  page: number,
  onDashboard: boolean,
  key: (org: string) => readonly string[],
  load: (access: DispatchAccess, page: number) => Promise<T>,
) {
  const { currentOrganization, isLoading: orgLoading } = useOrganization();
  const { user } = useAuth();
  const { context } = useUnifiedPermissions();
  const { getUserTeamIds, isLoading, error } = useTeamMembership();
  const online = useBrowserOnline();
  const access = !orgLoading && !isLoading && !error && user && user.id === context?.userId
    ? dispatchAccess(currentOrganization, context, getUserTeamIds())
    : undefined;
  const enabled = online && !!access;
  const query = useQuery({
    queryKey: [...key(currentOrganization?.id ?? 'unknown'), access?.userId,
      access?.isOrgAdmin, access?.managed, page],
    queryFn: () => {
      if (!access) throw new Error('Dispatch access unavailable');
      return load(access, page);
    },
    enabled,
    // Home already refreshes its active queries on a shared one-minute timer.
    refetchInterval: onDashboard ? false : 60_000,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  });

  return {
    access: enabled ? access : undefined,
    queue: {
      data: enabled && !query.isError ? query.data : undefined,
      managedTeamsOnly: access?.isOrgAdmin === false,
      isError: enabled && query.isError,
      isPending: enabled && query.isPending,
      refetch: () => { if (enabled) void query.refetch(); },
    },
  };
}
