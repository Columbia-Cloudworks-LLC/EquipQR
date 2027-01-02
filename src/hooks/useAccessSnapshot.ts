import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

export const useAccessSnapshot = (options: { enabled?: boolean } = {}) => {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['access-snapshot', user?.id],
    queryFn: async () => {
      if (!user) throw new Error('Sign in to load team memberships.');
      const { data, error } = await supabase
        .from('team_members')
        .select('team_id')
        .eq('user_id', user.id);
      if (error) throw error;
      return { accessibleTeamIds: data.map(member => member.team_id) };
    },
    enabled: options.enabled !== false && !!user,
    retry: false,
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });
};
