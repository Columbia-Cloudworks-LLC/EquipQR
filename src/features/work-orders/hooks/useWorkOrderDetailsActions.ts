import { useState, useCallback, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useUpdateWorkOrder, UpdateWorkOrderData } from '@/features/work-orders/hooks/useWorkOrderUpdate';
import type { WorkOrderFormData } from '@/features/work-orders/hooks/useWorkOrderForm';
import {
  createPM,
  updatePM,
  deletePM,
  type PMChecklistItem,
} from '@/features/pm-templates/services/preventativeMaintenanceService';
import { pmChecklistTemplatesService, type PMTemplate } from '@/features/pm-templates/services/pmChecklistTemplatesService';
import { useAuth } from '@/hooks/useAuth';
import { useOfflineQueueOptional } from '@/contexts/OfflineQueueContext';
import { OfflineAwareWorkOrderService } from '@/services/offlineAwareService';
import {
  invalidateWorkOrderCaches,
  invalidateWorkOrderRecord,
} from '@/features/work-orders/utils/invalidateWorkOrderQueries';
import { preventiveMaintenance, queryKeys } from '@/lib/queryKeys';
import { parseDue, persistDue } from '@/features/work-orders/calendar';

interface PMData {
  id: string;
  status?: string;
  notes?: string | null;
  checklist_data?: unknown;
  equipment_id?: string;
  template_id?: string | null;
  /** The server revision the user reviewed before a template replacement. */
  updated_at?: string | null;
}

export type WorkOrderUpdateOutcome = 'completed' | 'confirmation_required';

export const useWorkOrderDetailsActions = (workOrderId: string, organizationId: string, pmData?: PMData | null) => {
  const { user } = useAuth();
  const refreshOfflineQueue = useOfflineQueueOptional()?.refresh;
  const [isEditFormOpen, setIsEditFormOpen] = useState(false);
  const [showMobileSidebar, setShowMobileSidebar] = useState(false);
  const [showPMWarning, setShowPMWarning] = useState(false);
  const [pmChangeType, setPmChangeType] = useState<'disable' | 'change_template'>('disable');
  const reviewKey = JSON.stringify([organizationId, workOrderId, pmData?.id, pmData?.template_id, pmData?.updated_at]);
  const pendingFormDataRef = useRef<{
    data: WorkOrderFormData;
    equipmentId?: string;
    reviewKey: string;
  } | null>(null);
  const queryClient = useQueryClient();
  const updateWorkOrderMutation = useUpdateWorkOrder();

  const handleEditWorkOrder = () => {
    setIsEditFormOpen(true);
  };

  const handleCloseEditForm = () => {
    setIsEditFormOpen(false);
    // Don't clear pendingFormDataRef here - it might be needed for PM warning dialog
    // The ref will be cleared after successful update or when canceling PM change
  };

  // Helper to get PM data content details (notes and completed items)
  const getPMDataContentDetails = (pmData?: PMData | null) => {
    if (!pmData) return { hasNotes: false, hasCompletedItems: false };
    const hasNotes = !!(pmData.notes && pmData.notes.trim().length > 0);
    const checklistData = pmData.checklist_data as PMChecklistItem[] | undefined;
    const hasCompletedItems = Array.isArray(checklistData) && checklistData.some(
      item => item.condition != null || (item.notes && item.notes.trim().length > 0)
    );
    return { hasNotes, hasCompletedItems };
  };

  // Check if PM data has meaningful content that would be lost
  const hasMeaningfulPMData = useCallback(() => {
    const { hasNotes, hasCompletedItems } = getPMDataContentDetails(pmData);
    return hasNotes || hasCompletedItems;
  }, [pmData]);

  // Get PM data details for warning dialog
  const getPMDataDetails = useCallback(() => {
    return getPMDataContentDetails(pmData);
  }, [pmData]);

  const getTemplateChecklistData = useCallback(async (templateId: string): Promise<PMChecklistItem[]> => {
    // The offline download holds full templates under the organization-scoped list key.
    const cached = !navigator.onLine
      ? queryClient.getQueryData<PMTemplate[]>(queryKeys.pmTemplates.list(organizationId))
        ?.find(template => template.id === templateId)
      : undefined;
    const template = cached ?? await pmChecklistTemplatesService.getTemplate(templateId);
    const items = template?.template_data;
    if (!Array.isArray(items) || !items.length || items.some(item =>
      !item || ![item.id, item.title, item.section].every(value => typeof value === 'string' && value.trim()) ||
      (item.required !== undefined && typeof item.required !== 'boolean')
    )) {
      throw new Error('The selected PM template has no usable checklist.');
    }
    return items.map(item => ({ ...item, condition: undefined, notes: '' }));
  }, [organizationId, queryClient]);

  // Perform the actual update
  const performUpdate = useCallback(async (data: WorkOrderFormData, equipmentId?: string) => {
    if (!organizationId) {
      toast.error('Organization not loaded. Please try again.');
      throw new Error('organizationId is required for PM operations');
    }

    const persistedDue = persistDue(parseDue({
      dueDate: data.dueDate,
      dueDateHasTime: data.dueDateHasTime,
    }));

    const updateData: UpdateWorkOrderData = {
      title: data.title,
      description: data.description,
      priority: data.priority,
      dueDate: persistedDue.dueDate ?? undefined,
      dueDateHasTime: persistedDue.dueDateHasTime,
      hasPM: data.hasPM,
    };
    
    // Handle PM operations based on changes
    const pmExists = !!pmData?.id;
    const pmTemplateChanged = pmData?.template_id !== data.pmTemplateId;
    const pmBeingEnabled = data.hasPM === true && !pmExists;
    const pmBeingDisabled = data.hasPM === false && pmExists;

    const replacing = !!(pmData && pmTemplateChanged && data.hasPM && data.pmTemplateId);
    const runPMChanges = async (allowOfflineQueue: boolean, checklistData?: PMChecklistItem[]) => {
      // 1. If PM is being disabled (hasPM: false) and PM exists, delete it
      if (pmBeingDisabled && pmData?.id) {
        if (allowOfflineQueue && user?.id) {
          const svc = new OfflineAwareWorkOrderService(organizationId, user.id);
          const result = await svc.deletePM(pmData.id);
          if (result.queuedOffline) {
            refreshOfflineQueue?.();
          }
          return;
        }

        const deleted = await deletePM(pmData.id, organizationId);
        if (!deleted) {
          throw new Error('Failed to remove PM checklist');
        }
        return;
      }

      // 2. If PM is being enabled (hasPM: true) and PM doesn't exist, create it
      // Prioritize form's equipmentId over parameter to handle equipment changes during update
      if (pmBeingEnabled && data.pmTemplateId && checklistData) {
        const effectiveEquipmentId = data.equipmentId || equipmentId;
        if (!effectiveEquipmentId) return;

        if (allowOfflineQueue && user?.id) {
          const svc = new OfflineAwareWorkOrderService(organizationId, user.id);
          const result = await svc.initPM({
            workOrderId,
            equipmentId: effectiveEquipmentId,
            templateId: data.pmTemplateId,
            checklistData,
          });
          if (result.queuedOffline) {
            refreshOfflineQueue?.();
          } else if (!result.data) {
            throw new Error('Failed to create PM checklist');
          }
          return;
        }

        const created = await createPM({
          workOrderId,
          equipmentId: effectiveEquipmentId,
          organizationId,
          checklistData,
          templateId: data.pmTemplateId,
        });
        if (!created) {
          throw new Error('Failed to create PM checklist');
        }
        return;
      }

      // 3. If PM template is being changed and PM exists, update the template
      if (replacing && pmData?.updated_at && data.pmTemplateId && checklistData) {
        const payload = {
          templateId: data.pmTemplateId,
          checklistData, // Reset checklist to new template
          status: 'pending' as const, // Reset status since checklist is new
          completedAt: null,
          completedBy: null,
        };

        if (allowOfflineQueue && user?.id) {
          const svc = new OfflineAwareWorkOrderService(organizationId, user.id);
          const result = await svc.updatePM(pmData.id, payload, pmData.updated_at);
          if (result.queuedOffline) {
            refreshOfflineQueue?.();
          } else if (!result.data) {
            throw new Error('Failed to update PM checklist');
          }
          return;
        }

        const updated = await updatePM(pmData.id, payload, organizationId, pmData.updated_at);
        if (!updated) {
          throw new Error('Failed to update PM checklist');
        }
      }
    };

    try {
      // Resolve the replacement before either write, including the offline work-order enqueue.
      if (replacing && !pmData?.updated_at) throw new Error('Missing PM revision');
      const needsTemplate = replacing || (pmBeingEnabled && (data.equipmentId || equipmentId));
      const checklistData = data.pmTemplateId && needsTemplate
        ? await getTemplateChecklistData(data.pmTemplateId)
        : undefined;
      if (navigator.onLine) {
        // Online path: apply PM changes first so PM failures never commit a
        // mismatched hasPM state on the work order.
        await runPMChanges(false, checklistData);
        await updateWorkOrderMutation.mutateAsync({
          workOrderId,
          data: updateData,
        });
      } else {
        // Offline path: queue work-order update first to preserve FIFO replay
        // order (work_order_update before pm_init/pm_update follow-ups).
        await updateWorkOrderMutation.mutateAsync({
          workOrderId,
          data: updateData,
        });
        await runPMChanges(true, checklistData);
      }
    } catch (pmError) {
      if (replacing) {
        void queryClient.invalidateQueries({ queryKey: preventiveMaintenance.byWorkOrder(workOrderId) });
      }
      const message = pmBeingDisabled
        ? 'Failed to remove PM checklist. Check your connection and try again.'
        : pmBeingEnabled
          ? 'Failed to create PM checklist. Check your connection and try again.'
          : 'Could not replace the checklist. Review the latest inspection and template, then try again.';
      toast.error(message);
      throw pmError;
    }
    
    // Refresh the work order and PM caches after update
    invalidateWorkOrderCaches(queryClient, organizationId, workOrderId);
    const effectiveEquipmentId = pmData?.equipment_id || equipmentId || data.equipmentId;
    if (effectiveEquipmentId) {
      queryClient.invalidateQueries({
        queryKey: preventiveMaintenance.byWorkOrderAndEquipment(workOrderId, effectiveEquipmentId, organizationId),
      });
    }
    queryClient.invalidateQueries({
      queryKey: preventiveMaintenance.byWorkOrder(workOrderId),
    });
    
    setIsEditFormOpen(false);
  }, [
    workOrderId,
    organizationId,
    queryClient,
    updateWorkOrderMutation,
    pmData,
    getTemplateChecklistData,
    user?.id,
    refreshOfflineQueue,
  ]);

  // Handle form submission with PM change detection
  const handleUpdateWorkOrder = useCallback(async (
    data: WorkOrderFormData,
    originalHasPM?: boolean,
    equipmentId?: string,
  ): Promise<WorkOrderUpdateOutcome> => {
    // Check if PM is being disabled when PM data exists
    const pmBeingDisabled = originalHasPM === true && data.hasPM === false;
    
    // Check if PM template is being changed when PM has meaningful data
    // This includes: changing from one template to another, OR setting a template on a PM that didn't have one
    const pmTemplateChanged = pmData?.id && (pmData.template_id ?? null) !== (data.pmTemplateId ?? null);
    
    if ((pmBeingDisabled || pmTemplateChanged) && hasMeaningfulPMData()) {
      pendingFormDataRef.current = { data, equipmentId, reviewKey };
      setPmChangeType(pmBeingDisabled ? 'disable' : 'change_template');
      setShowPMWarning(true);
      return 'confirmation_required';
    }
    
    // No warning needed, perform update directly
    await performUpdate(data, equipmentId || pmData?.equipment_id);
    return 'completed';
  }, [pmData, reviewKey, hasMeaningfulPMData, performUpdate]);

  const handleConfirmPMChange = useCallback(async () => {
    const pending = pendingFormDataRef.current;
    pendingFormDataRef.current = null;
    setShowPMWarning(false);
    if (!pending) return false;

    // A refetch between opening the warning and clicking Confirm cannot grant
    // permission to overwrite the new inspection. The write checks again atomically.
    if (pending.reviewKey !== reviewKey) {
      toast.error('This inspection changed. Review it again before replacing it.');
      return false;
    }
    try {
      await performUpdate(pending.data, pending.equipmentId ?? pmData?.equipment_id);
      return true;
    } catch {
      // performUpdate already reported the failure. Leave the editor open for retry.
      return false;
    }
  }, [performUpdate, pmData?.equipment_id, reviewKey]);

  // Cancel PM change
  const handleCancelPMChange = useCallback(() => {
    setShowPMWarning(false);
    pendingFormDataRef.current = null; // Clear the ref when canceling
  }, []);

  /** Called after admin Reopen work order (and similar status side-effects). */
  const handleStatusUpdate = () => {
    // Details page reads workOrderKeys.detail via useWorkOrderById — must not
    // invalidate legacy keys only (#1278 / same class as #599).
    invalidateWorkOrderCaches(queryClient, organizationId, workOrderId);
    queryClient.invalidateQueries({
      queryKey: preventiveMaintenance.byWorkOrder(workOrderId),
    });
  };

  const handlePMUpdate = () => {
    // Don't invalidate PM queries for routine save/complete — mutation hooks update cache.
    // Still refresh the work order record so status/lock state stays in sync (e.g. after
    // Revert PM also reopens a completed work order).
    invalidateWorkOrderRecord(queryClient, organizationId, workOrderId);
  };

  return {
    isEditFormOpen,
    showMobileSidebar,
    setShowMobileSidebar,
    handleEditWorkOrder,
    handleCloseEditForm,
    handleUpdateWorkOrder,
    handleStatusUpdate,
    handlePMUpdate,
    // PM warning dialog state
    showPMWarning,
    setShowPMWarning,
    pmChangeType,
    handleConfirmPMChange,
    handleCancelPMChange,
    getPMDataDetails,
    isUpdating: updateWorkOrderMutation.isPending,
  };
};
