import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { getAuthClaims } from '@/lib/authClaims';
import { workOrders } from '@/lib/queryKeys';

export const useBatchAssignUnassignedWorkOrders = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ organizationId, ids }: { organizationId: string; ids: string[] }) => {
      if (!ids.length) return 0;
      // Get current user
      const claims = await getAuthClaims();
      if (!claims) {
        throw new Error('User not authenticated');
      }

      // Check if this is a single-user organization
      const { data: orgData, error: orgError } = await supabase
        .from('organizations')
        .select('member_count')
        .eq('id', organizationId)
        .single();

      if (orgError) throw orgError;

      if (orgData.member_count !== 1) {
        throw new Error('This function is only for single-user organizations');
      }

      // Only update the records offered by the banner. A concurrent assignment
      // or status change must win, and newer submissions belong to the next batch.
      const { count, error } = await supabase
        .from('work_orders')
        .update({
          assignee_id: claims.sub,
          status: 'assigned',
          acceptance_date: new Date().toISOString(),
        }, { count: 'exact' })
        .eq('organization_id', organizationId)
        .eq('status', 'submitted')
        .is('assignee_id', null)
        .not('equipment_id', 'is', null)
        .in('id', ids);

      if (error) throw error;
      if (count == null) throw new Error('Could not verify the assignment count');
      return count;
    },
    onSuccess: (count, { ids }) => {
      if (count !== ids.length) {
        toast.info(`Assigned ${count} of ${ids.length}. Some orders are no longer eligible.`);
      } else if (count > 0) {
        toast.success(`Assigned ${count} work order${count !== 1 ? 's' : ''} to you`);
      }
    },
    onSettled: async (_data, _error, { organizationId }) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: workOrders.list(organizationId) }),
        queryClient.invalidateQueries({ queryKey: workOrders.teamBasedList(organizationId) }),
        queryClient.invalidateQueries({ queryKey: ['work-orders', 'list', organizationId] }),
        queryClient.invalidateQueries({ queryKey: ['work-orders', 'detail', organizationId] }),
      ]);
      queryClient.invalidateQueries({ queryKey: ['enhanced-work-orders', organizationId] });
      queryClient.invalidateQueries({ queryKey: ['workOrders', organizationId] });
      queryClient.invalidateQueries({ queryKey: ['work-orders-filtered-optimized', organizationId] });
      queryClient.invalidateQueries({ queryKey: ['dashboardStats', organizationId] });
      queryClient.invalidateQueries({ queryKey: ['team-based-recent-work-orders', organizationId] });
    },
    onError: (error) => {
      console.error('Error batch assigning work orders:', error);
      toast.error('Failed to assign work orders');
    },
  });
};

