import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { googleWorkspace } from '@/lib/queryKeys';
import type { SessionOrganization } from '@/types/session';

/** Session snapshots can outlive an invitation acceptance in another browser. */
export function useActiveShopSize(shop: SessionOrganization | null, userId?: string) {
  const client = useQueryClient();
  const org = shop?.userRole === 'owner' && shop.userStatus === 'active' && !shop.isSupportAccess
    ? shop.id : undefined;
  const { data } = useQuery({
    queryKey: ['active-shop-size', org, userId],
    enabled: !!org && !!userId,
    queryFn: async () => {
      if (!org) throw new Error('Select a shop first.');
      // Maintained by the active-membership trigger. Invitations do not count.
      const { data: row, error } = await supabase.from('organizations').select('member_count').eq('id', org).single();
      if (error) throw error;
      return row.member_count;
    },
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    refetchInterval: 60_000,
  });

  useEffect(() => {
    if (!org || !userId) return;
    const channel = supabase.channel('shop-size-' + org + '-' + userId)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'organization_members', filter: 'organization_id=eq.' + org,
      }, () => {
        void client.invalidateQueries({ queryKey: ['active-shop-size', org, userId] });
      }).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [client, org, userId]);

  const count = org && userId ? data ?? shop?.memberCount : shop?.memberCount;
  const previous = useRef({ org, count });
  useEffect(() => {
    const last = previous.current;
    previous.current = { org, count };
    if (!org || data === undefined || (last.org === org ? last.count : shop?.memberCount) === data) return;
    // Refresh people pickers without remounting open forms or changing any saved work.
    for (const queryKey of [
      ['organization-members', org], ['organization-invitations', org], googleWorkspace.memberClaims(org),
      ['teams', org], ['availableUsers', org], ['organization-admins', org],
      ['work-order-assignment-members', org], ['workOrderContextualAssignment', org],
      ['finished-paperwork', org], ['private-evidence', org],
    ]) void client.invalidateQueries({ queryKey });
  }, [client, org, count, data, shop?.memberCount]);
  return count;
}
