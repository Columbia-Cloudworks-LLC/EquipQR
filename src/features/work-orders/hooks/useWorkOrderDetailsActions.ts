import { useState, useCallback, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useUpdateWorkOrder, UpdateWorkOrderData } from '@/features/work-orders/hooks/useWorkOrderUpdate';
import type { WorkOrderFormData } from '@/features/work-orders/hooks/useWorkOrderForm';
import type { PMChecklistItem } from '@/features/pm-templates/services/preventativeMaintenanceService';
import { pmChecklistTemplatesService, type PMTemplate } from '@/features/pm-templates/services/pmChecklistTemplatesService';
import type { InspectionChange } from '@/services/offlineQueueService';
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

export const useWorkOrderDetailsActions = (workOrderId: string, organizationId: string, pmData?: PMData | null, version?: string) => {
  const reviewed = useRef<{ order?: string; inspection?: string } | null>(null);
  const [isEditFormOpen, setIsEditFormOpen] = useState(false);
  const [showMobileSidebar, setShowMobileSidebar] = useState(false);
  const [showPMWarning, setShowPMWarning] = useState(false);
  const [pmChangeType, setPmChangeType] = useState<'disable' | 'change_template'>('disable');
  const reviewKey = JSON.stringify([organizationId, workOrderId, version, pmData?.status, pmData?.id, pmData?.template_id, pmData?.updated_at]);
  const pendingFormDataRef = useRef<{
    data: WorkOrderFormData;
    equipmentId?: string;
    reviewKey: string;
  } | null>(null);
  const queryClient = useQueryClient();
  const updateWorkOrderMutation = useUpdateWorkOrder();

  const handleEditWorkOrder = () => {
    reviewed.current = { order: version, inspection: reviewKey };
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

    };
    
    // Handle PM operations based on changes
    const pmExists = !!pmData?.id;
    const pmTemplateChanged = pmData?.template_id !== data.pmTemplateId;
    const pmBeingEnabled = data.hasPM === true && !pmExists;
    const pmBeingDisabled = data.hasPM === false && pmExists;

    const replacing = !!(pmData && pmTemplateChanged && data.hasPM && data.pmTemplateId);
    try {
      if (reviewed.current && reviewed.current.inspection !== reviewKey) {
        throw new Error('Record changed. Reopen the editor to review it.');
      }
      let inspection: InspectionChange | undefined;
      if (replacing || pmBeingDisabled || pmBeingEnabled) {
        if (pmData && (!pmData.updated_at || !pmData.status)) throw new Error('Missing PM revision');
        const unit = data.equipmentId || equipmentId || pmData?.equipment_id;
        if (!pmBeingDisabled && (!data.pmTemplateId || !unit)) throw new Error('Select equipment and a PM template.');
        inspection = {
          action: pmBeingDisabled ? 'remove' : replacing ? 'replace' : 'create',
          id: pmData?.id, status: pmData?.status, version: pmData?.updated_at ?? undefined,
          equipmentId: unit, templateId: data.pmTemplateId || undefined,
          items: !pmBeingDisabled && data.pmTemplateId ? await getTemplateChecklistData(data.pmTemplateId) : undefined,
        };
      }
      await updateWorkOrderMutation.mutateAsync({
        workOrderId, data: updateData, serverUpdatedAt: reviewed.current?.order ?? version, inspection,
      });
      reviewed.current = null;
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
    version,
    reviewKey,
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
