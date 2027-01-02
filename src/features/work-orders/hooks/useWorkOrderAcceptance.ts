import { isSingleUserShop } from '@/utils/singleUserShop';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import { toast } from 'sonner';
import { getErrorMessage } from '@/utils/errorHandling';
import { logger } from '@/utils/logger';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useAuth } from '@/hooks/useAuth';
import { useOfflineQueueOptional } from '@/contexts/OfflineQueueContext';
import { OfflineAwareWorkOrderService, UNKNOWN_SERVER_VERSION } from '@/services/offlineAwareService';
import { workOrderKeys } from '@/features/work-orders/hooks/useWorkOrders';
import { workOrders as workOrderQueryKeys, notifications as notificationQueryKeys } from '@/lib/queryKeys';

interface AcceptWorkOrderParams {
  workOrderId: string;
  organizationId: string;
  assigneeId?: string;
  expectedAssigneeId?: string | null;
  serverUpdatedAt?: string;
}

export const useWorkOrderAcceptance = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { currentOrganization } = useOrganization();
  const offlineCtx = useOfflineQueueOptional();

  return useMutation({
    mutationFn: async ({ workOrderId, organizationId, assigneeId, serverUpdatedAt, expectedAssigneeId }: AcceptWorkOrderParams) => {
      if (!user?.id) throw new Error('Sign in to accept this work order.');
      // No connection (or earlier changes still waiting to sync): queue the
      // acceptance. The organization's size cannot
      // be checked, so a one-person organization lands on accepted/assigned
      // here and starts the work as a separate step.
      const service = new OfflineAwareWorkOrderService(organizationId, user.id);
      if (service.shouldQueue(workOrderId)) {
        await service.updateStatus(
          workOrderId,
          assigneeId ? 'assigned' : 'accepted',
          serverUpdatedAt ?? UNKNOWN_SERVER_VERSION,
          assigneeId,
          { expectedAssigneeId: expectedAssigneeId ?? null },
        );
        offlineCtx?.refresh();
        return null;
      }

      const { data: organization, error: membershipError } = await supabase
        .from('organizations')
        .select('member_count')
        .eq('id', organizationId)
        .single();
      if (membershipError) throw membershipError;
      if (!organization?.member_count) throw new Error('Unable to confirm membership.');

      const solo = currentOrganization?.id === organizationId &&
        isSingleUserShop({ ...currentOrganization, memberCount: organization.member_count });
      if (serverUpdatedAt) {
        const result = await service.updateStatus(workOrderId, solo ? 'in_progress' : assigneeId ? 'assigned' : 'accepted',
          serverUpdatedAt, solo ? user.id : assigneeId, { expectedAssigneeId: expectedAssigneeId ?? null });
        if (result.queuedOffline) offlineCtx?.refresh();
        return result.data;
      }
      const updateData: Database['public']['Tables']['work_orders']['Update'] = {
        status: solo ? 'in_progress' : assigneeId ? 'assigned' : 'accepted',
        acceptance_date: new Date().toISOString(),
        assignee_id: solo ? user.id : assigneeId ?? null,
      };

      let update = supabase.from('work_orders')
        .update(updateData)
        .eq('id', workOrderId)
        .eq('organization_id', organizationId)
        .eq('status', 'submitted');
      update = expectedAssigneeId
        ? update.eq('assignee_id', expectedAssigneeId)
        : update.is('assignee_id', null);
      const { data, error } = await update.select('id, status').maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('Work order already changed');
      return data;
    },
    onSuccess: (data, { workOrderId, organizationId }) => {
      if (data === null) {
        toast.success('Saved offline', {
          description: 'Acceptance is queued. You can start the work offline.',
        });
        return;
      }
      // Invalidate the specific work order detail so the details page re-renders immediately
      queryClient.invalidateQueries({
        queryKey: workOrderKeys.detail(organizationId, workOrderId),
      });
      // Invalidate all work order list queries
      queryClient.invalidateQueries({ queryKey: workOrderKeys.lists() });
      queryClient.invalidateQueries({ queryKey: workOrderKeys.all });
      // Legacy / alternate key shapes for backward compatibility
      queryClient.invalidateQueries({ queryKey: workOrderQueryKeys.pagedList(organizationId) });
      queryClient.invalidateQueries({ queryKey: workOrderQueryKeys.enhancedList(organizationId) });
      queryClient.invalidateQueries({ queryKey: workOrderQueryKeys.legacyList(organizationId) });
      queryClient.invalidateQueries({ queryKey: workOrderQueryKeys.optimized(organizationId) });
      queryClient.invalidateQueries({ queryKey: workOrderQueryKeys.byId(organizationId, workOrderId) });
      queryClient.invalidateQueries({ queryKey: notificationQueryKeys.byOrg(organizationId) });
      queryClient.invalidateQueries({ queryKey: ['dashboardStats', organizationId] });
      toast.success(data.status === 'in_progress' ? 'Work order assigned to you and started' : 'Work order accepted');
    },
    onSettled: (_data, _error, { organizationId }) => {
      void queryClient.invalidateQueries({ queryKey: workOrderQueryKeys.teamBasedList(organizationId) });
      void queryClient.invalidateQueries({ queryKey: ['team-based-recent-work-orders', organizationId] });
    },
    onError: (error, { organizationId, workOrderId }) => {
      void queryClient.invalidateQueries({ queryKey: workOrderKeys.detail(organizationId, workOrderId) });
      void queryClient.invalidateQueries({ queryKey: workOrderQueryKeys.pagedList(organizationId) });
      logger.error('Error accepting work order', error);
      const errorMessage = getErrorMessage(error);
      const specificMessage = errorMessage.includes('permission')
        ? "You don't have permission to accept this work order. Contact your administrator."
        : errorMessage.includes('not found')
        ? "Work order not found. It may have been deleted or reassigned."
        : errorMessage.includes('already')
        ? "This order changed. Reopen it to check the current assignment."
        : "Failed to accept work order. Please check your connection and try again.";
      
      toast.error('Work Order Acceptance Failed', { description: specificMessage });
    }
  });
};


