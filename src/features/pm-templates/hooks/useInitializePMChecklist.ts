import { useMutation, useQueryClient } from '@tanstack/react-query';
import { initialChecklist } from '@/features/pm-templates/services/initialChecklist';
import type { PMTemplate } from '@/features/pm-templates/services/pmChecklistTemplatesService';
import { queryKeys } from '@/lib/queryKeys';
import { toast } from 'sonner';
import { logger } from '@/utils/logger';
import { useAuth } from '@/hooks/useAuth';
import { useOfflineQueueOptional } from '@/contexts/OfflineQueueContext';
import { OfflineAwareWorkOrderService } from '@/services/offlineAwareService';

export const useInitializePMChecklist = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const offlineCtx = useOfflineQueueOptional();

  return useMutation({
    mutationFn: async ({
      workOrderId,
      equipmentId,
      organizationId,
      templateId
    }: {
      workOrderId: string;
      equipmentId: string;
      organizationId: string;
      templateId?: string;
    }) => {
      const cached = templateId && !navigator.onLine
        ? queryClient.getQueryData<PMTemplate[]>(queryKeys.pmTemplates.list(organizationId))?.find(t => t.id === templateId)
        : undefined;
      const { checklistData, notes } = await initialChecklist(organizationId, templateId, cached);

      // Route through the offline-aware service so a flaky cellular link
      // (or `!navigator.onLine`) queues the init for replay rather than
      // throwing. Tests / contexts without an authenticated user fall back
      // to the direct service call.
      if (user?.id) {
        const svc = new OfflineAwareWorkOrderService(organizationId, user.id);
        const result = await svc.initPM({
          workOrderId,
          equipmentId,
          templateId,
          checklistData,
          notes,
        });
        if (result.queuedOffline) {
          offlineCtx?.refresh();
          return null;
        }
        if (!result.data) {
          throw new Error('Failed to create PM record');
        }
        return result.data;
      }

      const { createPM } = await import('@/features/pm-templates/services/preventativeMaintenanceService');
      const pmRecord = await createPM({
        workOrderId,
        equipmentId,
        organizationId,
        checklistData,
        notes,
        templateId
      });

      if (!pmRecord) {
        throw new Error('Failed to create PM record');
      }

      // PM checklist initialized successfully
      return pmRecord;
    },
    onSuccess: (pmRecord, variables) => {
      // Queued offline — banner surfaces the pending state; bail before
      // touching the cache because there is no record to seed yet.
      if (pmRecord === null) {
        return;
      }
      // Immediately set the query data with the created PM record
      const queryKey = ['preventativeMaintenance', variables.workOrderId, variables.equipmentId, variables.organizationId];
      queryClient.setQueryData(queryKey, pmRecord);
      
      // Invalidate all relevant PM queries with proper keys (marks as stale but keeps data)
      queryClient.invalidateQueries({ 
        queryKey: ['preventativeMaintenance', variables.workOrderId, variables.equipmentId, variables.organizationId],
        exact: true,
        refetchType: 'none' // Don't trigger immediate refetch - keep cached data
      });
      // Also invalidate legacy queries and all PM queries for this work order
      queryClient.invalidateQueries({ 
        queryKey: ['preventativeMaintenance', variables.workOrderId],
        exact: false,
        refetchType: 'none'
      });
      queryClient.invalidateQueries({ 
        queryKey: ['preventativeMaintenance', 'all', variables.workOrderId, variables.organizationId],
        exact: true,
        refetchType: 'none'
      });
      // Invalidate work order queries
      queryClient.invalidateQueries({ 
        queryKey: ['workOrder', variables.organizationId, variables.workOrderId],
        exact: true,
        refetchType: 'active' // OK to refetch work order
      });
      queryClient.invalidateQueries({ 
        queryKey: ['workOrder'],
        exact: false,
        refetchType: 'active'
      });
      
      toast.success('PM checklist initialized successfully');
    },
    onError: (error) => {
      logger.error('Error initializing PM checklist', error);
      toast.error('Could not load the maintenance checklist. Check your connection and try again.');
    }
  });
};

