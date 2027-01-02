import { useMutation, useQueryClient } from '@tanstack/react-query';
import { isOfflinePlaceholderId } from '@/services/offlineQueuePlaceholders';
import { toast } from 'sonner';
import type { Database } from '@/integrations/supabase/types';
import { logger } from '@/utils/logger';
import { useAuth } from '@/hooks/useAuth';
import { useOfflineQueueOptional } from '@/contexts/OfflineQueueContext';
import { OfflineAwareWorkOrderService, UNKNOWN_SERVER_VERSION } from '@/services/offlineAwareService';
import { invalidateWorkOrderCaches } from '@/features/work-orders/utils/invalidateWorkOrderQueries';

type WorkOrderStatus = Database['public']['Enums']['work_order_status'];

interface QuickAssignmentVariables {
  workOrderId: string;
  serverUpdatedAt: string | null | undefined;
  assigneeId?: string | null;
  organizationId: string;
  /** Preserve workflow state when reassigning from details/list inline editors. */
  currentStatus?: WorkOrderStatus;
}

export function resolveStatusAfterAssignment(
  currentStatus: WorkOrderStatus | undefined,
  assigneeId: string | null | undefined,
): WorkOrderStatus {
  if (!currentStatus) {
    return assigneeId ? 'assigned' : 'submitted';
  }

  if (assigneeId) {
    if (currentStatus === 'submitted' || currentStatus === 'accepted') {
      return 'assigned';
    }
    return currentStatus;
  }

  if (currentStatus === 'assigned' || currentStatus === 'in_progress') {
    return 'accepted';
  }

  return currentStatus;
}

export const useQuickWorkOrderAssignment = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const offlineCtx = useOfflineQueueOptional();

  return useMutation({
    mutationFn: async ({ workOrderId, assigneeId, currentStatus, organizationId, serverUpdatedAt }: QuickAssignmentVariables) => {
      if (!user?.id) throw new Error('Sign in to assign work orders.');
      // A queued create supplies the revision when it syncs. Existing jobs must
      // carry the version the dispatcher saw, or replay cannot detect changes.
      if ((!serverUpdatedAt || serverUpdatedAt === UNKNOWN_SERVER_VERSION) && !isOfflinePlaceholderId(workOrderId)) {
        throw new Error('Refresh the work order before assigning it.');
      }
      const service = new OfflineAwareWorkOrderService(organizationId, user.id);
      const { queuedOffline } = await service.updateStatus(
        workOrderId,
        resolveStatusAfterAssignment(currentStatus, assigneeId),
        serverUpdatedAt ?? undefined,
        assigneeId || null,
      );
      if (queuedOffline) offlineCtx?.refresh();
      return { queuedOffline };
    },
    onSuccess: ({ queuedOffline }, { assigneeId, organizationId, workOrderId }: QuickAssignmentVariables) => {
      if (queuedOffline) {
        toast.success('Saved offline', {
          description: 'The assignment will sync when your connection returns.',
        });
        return;
      }
      const message = assigneeId ? 'Work order assigned successfully' : 'Work order unassigned successfully';
      toast.success(message);

      invalidateWorkOrderCaches(queryClient, organizationId, workOrderId);
    },
    onError: (error) => {
      logger.error('Error assigning work order', error);
      toast.error('Failed to assign work order', {
        description: 'Refresh the work order and check the current assignment before trying again.',
      });
    },
  });
};