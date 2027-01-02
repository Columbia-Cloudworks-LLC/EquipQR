import { useQuery } from '@tanstack/react-query';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';

/** Check the signed-in user's own membership. This cannot verify database policies. */
export const useOrganizationSecurity = () => {
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  const orgId = currentOrganization?.id;
  const userId = user?.id;
  const membership = useQuery({
    queryKey: ['active-membership', orgId, userId],
    enabled: Boolean(orgId && userId && !currentOrganization?.isSupportAccess),
    retry: false,
    queryFn: async () => {
      if (!orgId || !userId) return false;
      const { data, error } = await supabase
        .from('organization_members')
        .select('user_id')
        .eq('organization_id', orgId)
        .eq('user_id', userId)
        .eq('status', 'active')
        .maybeSingle();
      if (error) throw error;
      return data?.user_id === userId;
    },
  });
  return { membership, currentOrganization, userId };
};
