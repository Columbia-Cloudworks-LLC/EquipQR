import { isOrgAdminRole } from '@/features/teams/utils/teamAccessScope';
import { downloadInventoryForOffline } from '@/features/offline-queue/services/offlineWorkDataDownload';
import { useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOfflineQueueOptional } from '@/contexts/OfflineQueueContext';
import { OfflineAwareWorkOrderService } from '@/services/offlineAwareService';
import { findKnownInventoryItem } from '@/features/offline-queue/utils/queuedInventory';
import { useAppToast } from '@/hooks/useAppToast';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useAuth } from '@/hooks/useAuth';
import { getErrorMessage } from '@/utils/errorHandling';
import {
  useCreateWorkOrderCost,
  useUpdateWorkOrderCostWithInventory,
  useDeleteWorkOrderCostWithInventoryRestore,
} from '@/features/work-orders/hooks/useWorkOrderCosts';
import type { WorkOrderCost } from '@/features/work-orders/services/workOrderCostsService';
import type {
  AddFilledWorkOrderCostInput,
  WorkOrderCostItem,
} from '@/features/work-orders/hooks/useWorkOrderCostsState';

type CostValidationPhase = 'pristine' | 'dirty';

type UseInlineWorkOrderCostActionsParams = {
  workOrderId: string;
  costs: WorkOrderCost[];
  isEditing: boolean;
  setIsEditing: (value: boolean) => void;
  setIsSaving: (value: boolean) => void;
  costValidationPhase: CostValidationPhase;
  setCostValidationPhase: (phase: CostValidationPhase) => void;
  getNewCosts: () => WorkOrderCostItem[];
  getUpdatedCosts: () => WorkOrderCostItem[];
  getDeletedCosts: () => WorkOrderCostItem[];
  getInventoryInfo: (id: string) => { quantity: number } | null;
  validateCosts: () => boolean;
  resetCosts: (costs: WorkOrderCost[]) => void;
  resetCostsWithMinimum: (costs: WorkOrderCost[]) => void;
  removeCost: (id: string) => void;
  addFilledCost: (cost: AddFilledWorkOrderCostInput) => void;
};

export function useInlineWorkOrderCostActions({
  workOrderId,
  costs,
  isEditing,
  setIsEditing,
  setIsSaving,
  setCostValidationPhase,
  getNewCosts,
  getUpdatedCosts,
  getDeletedCosts,
  getInventoryInfo,
  validateCosts,
  resetCosts,
  resetCostsWithMinimum,
  removeCost,
  addFilledCost,
}: UseInlineWorkOrderCostActionsParams) {
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  const { toast } = useAppToast();
  const queryClient = useQueryClient();
  const offlineCtx = useOfflineQueueOptional();
  const [savingLabor, setSavingLabor] = useState(false);
  const createCostMutation = useCreateWorkOrderCost();
  const updateCostWithInventoryMutation = useUpdateWorkOrderCostWithInventory();
  const deleteCostWithInventoryMutation = useDeleteWorkOrderCostWithInventoryRestore();

  const [laborDialogOpen, setLaborDialogOpen] = useState(false);
  const [laborHours, setLaborHours] = useState('');
  const [laborRate, setLaborRate] = useState('');
  const [laborNote, setLaborNote] = useState('');
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [costToDelete, setCostToDelete] = useState<{
    id: string;
    hasInventory: boolean;
    quantity: number;
  } | null>(null);

  const handleStartEdit = useCallback(() => {
    resetCostsWithMinimum(costs);
    setCostValidationPhase('pristine');
    setIsEditing(true);
  }, [costs, resetCostsWithMinimum, setCostValidationPhase, setIsEditing]);

  const handleSave = useCallback(async () => {
    if (!validateCosts()) {
      setCostValidationPhase('dirty');
      return;
    }
    if (!currentOrganization) {
      return;
    }

    setIsSaving(true);
    try {
      const newCosts = getNewCosts();
      for (const cost of newCosts) {
        await createCostMutation.mutateAsync({
          work_order_id: workOrderId,
          description: cost.description,
          quantity: cost.quantity,
          unit_price_cents: cost.unit_price_cents,
        });
      }

      const updatedCosts = getUpdatedCosts();
      for (const cost of updatedCosts) {
        const originalCost = costs.find((entry) => entry.id === cost.id);
        if (
          originalCost &&
          (originalCost.description !== cost.description ||
            originalCost.quantity !== cost.quantity ||
            originalCost.unit_price_cents !== cost.unit_price_cents)
        ) {
          await updateCostWithInventoryMutation.mutateAsync({
            costId: cost.id,
            updateData: {
              description: cost.description,
              quantity: cost.quantity,
              unit_price_cents: cost.unit_price_cents,
            },
            organizationId: currentOrganization.id,
          });
        }
      }

      const deletedCosts = getDeletedCosts();
      for (const cost of deletedCosts) {
        await deleteCostWithInventoryMutation.mutateAsync({
          costId: cost.id,
          organizationId: currentOrganization.id,
        });
      }

      setIsEditing(false);
    } catch (error) {
      console.error('Error saving costs:', error);
    } finally {
      setIsSaving(false);
    }
  }, [
    costs,
    createCostMutation,
    currentOrganization,
    deleteCostWithInventoryMutation,
    getDeletedCosts,
    getNewCosts,
    getUpdatedCosts,
    setCostValidationPhase,
    setIsEditing,
    setIsSaving,
    updateCostWithInventoryMutation,
    validateCosts,
    workOrderId,
  ]);

  const handleCancel = useCallback(() => {
    resetCosts(costs);
    setCostValidationPhase('pristine');
    setIsEditing(false);
  }, [costs, resetCosts, setCostValidationPhase, setIsEditing]);

  const resetLaborForm = useCallback(() => {
    setLaborHours('');
    setLaborRate('');
    setLaborNote('');
  }, []);

  const handleAddFromInventory = useCallback(
    async (itemId: string, quantity: number, unitCost: number) => {
      if (!currentOrganization || !user) return;

      const service = new OfflineAwareWorkOrderService(currentOrganization.id, user.id);
      try {
        const queued = service.shouldQueue(workOrderId);
        let part: { name: string; quantity_on_hand: number } | undefined = findKnownInventoryItem(queryClient, currentOrganization.id, itemId, offlineCtx?.queuedItems ?? []);
        if (!queued && !part) {
          const { data, error } = await supabase.from('inventory_items').select('name, quantity_on_hand')
            .eq('id', itemId).eq('organization_id', currentOrganization.id).single();
          if (error) throw error;
          part = data;
        }
        if (!part) throw new Error('This part is not saved on this device. Reconnect and try again.');
        if (queued && part.quantity_on_hand < quantity) {
          throw new Error(`Insufficient stock: requested ${quantity} units, but only ${part.quantity_on_hand} available`);
        }
        const costId = crypto.randomUUID();
        const unitPriceCents = Math.round(unitCost * 100);
        const description = part.name;
        const result = await service.saveCharge({ costId, workOrderId, itemId, description, quantity, unitPriceCents });
        if (result.queuedOffline) {
          offlineCtx?.refresh();
        } else {
          void queryClient.invalidateQueries({ queryKey: ['work-order-costs', workOrderId] });
          void queryClient.invalidateQueries({ queryKey: ['work-order-costs-subtotal'] });
          for (const key of ['inventory', 'inventory-item', 'inventory-transactions']) {
            void queryClient.invalidateQueries({ queryKey: [key, currentOrganization.id] });
          }
          // The saved inventory query is disabled and will not refetch on invalidation.
          void downloadInventoryForOffline(queryClient, currentOrganization.id, user.id, {
            isOrgAdmin: isOrgAdminRole(currentOrganization.userRole),
          });
        }
        if (isEditing) {
          setCostValidationPhase('dirty');
          addFilledCost({
            id: costId, work_order_id: workOrderId, description, quantity, unit_price_cents: unitPriceCents,
            inventory_item_id: itemId, original_quantity: quantity,
          });
        }
        toast({ title: result.queuedOffline ? 'Part saved offline' : 'Part added',
          description: result.queuedOffline ? 'The charge and stock change will sync together.' : description });
      } catch (error) {

        const errorMessage =
          error instanceof Error
            ? error.message
            : error && typeof error === 'object' && 'message' in error
              ? String((error as { message: unknown }).message)
              : error && typeof error === 'object' && 'details' in error
                ? String((error as { details: unknown }).details)
                : String(error);

        if (errorMessage.includes('Insufficient stock')) {
          const match = errorMessage.match(
            /Insufficient stock: requested (\d+) units, but only (\d+) available/,
          );
          if (match) {
            toast({
              title: 'Cannot add part',
              description: `Insufficient stock: Only ${match[2]} unit(s) available, but ${match[1]} requested. The quantity may have changed since you selected this item.`,
              variant: 'error',
            });
          } else {
            toast({
              title: 'Cannot add part',
              description:
                'Insufficient stock available. The quantity may have changed since you selected this item.',
              variant: 'error',
            });
          }
        } else {
          toast({ title: 'Cannot add part', description: errorMessage, variant: 'error' });
        }
      }
    },
    [
      addFilledCost,
      currentOrganization,
      offlineCtx,
      queryClient,
      isEditing,
      setCostValidationPhase,
      toast,
      user,
      workOrderId,
    ],
  );

  const handleConfirmLabor = useCallback(async () => {
    const hours = Number(laborHours);
    const rate = Number(laborRate);
    if (!Number.isFinite(hours) || hours <= 0 || hours !== Number(hours.toFixed(2))) {
      toast({
        title: 'Invalid hours',
        description: 'Enter positive hours with up to two decimal places.',
        variant: 'error',
      });
      return;
    }
    if (!laborRate.trim() || !Number.isFinite(rate) || rate < 0 || rate !== Number(rate.toFixed(2))) {
      toast({
        title: 'Invalid rate',
        description: 'Enter a rate of zero or more with up to two decimal places.',
        variant: 'error',
      });
      return;
    }

    const unitPriceCents = Math.round(rate * 100);
    const trimmedNote = laborNote.trim();
    const description = trimmedNote ? `Labor - ${trimmedNote}` : 'Labor';

    if (!currentOrganization || !user || savingLabor) return;
    setSavingLabor(true);
    try {
      const costId = crypto.randomUUID();
      const service = new OfflineAwareWorkOrderService(currentOrganization.id, user.id);
      const result = await service.saveCharge({ costId, workOrderId, description, quantity: hours, unitPriceCents });
      if (result.queuedOffline) {
        offlineCtx?.refresh();
        toast({ title: 'Labor saved offline', description: 'Your hours will sync when you reconnect.' });
      } else {
        void queryClient.invalidateQueries({ queryKey: ['work-order-costs', workOrderId] });
        void queryClient.invalidateQueries({ queryKey: ['work-order-costs-subtotal'] });
        toast({ title: 'Labor added' });
      }
      if (isEditing) {
        setCostValidationPhase('dirty');
        addFilledCost({
          id: costId, work_order_id: workOrderId, description, quantity: hours, unit_price_cents: unitPriceCents,
          inventory_item_id: null, original_quantity: null,
        });
      }
      setLaborDialogOpen(false);
      resetLaborForm();
    } catch (error) {
      toast({ title: 'Cannot save labor', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setSavingLabor(false);
    }
  }, [
    addFilledCost,
    currentOrganization, user, savingLabor, offlineCtx, queryClient,
    isEditing,
    laborHours,
    laborNote,
    laborRate,
    resetLaborForm,
    setCostValidationPhase,
    toast,
    workOrderId,
  ]);

  const handleRemoveCost = useCallback(
    (id: string) => {
      const inventoryInfo = getInventoryInfo(id);
      if (inventoryInfo) {
        setCostToDelete({
          id,
          hasInventory: true,
          quantity: inventoryInfo.quantity,
        });
        setDeleteConfirmOpen(true);
      } else {
        setCostValidationPhase('dirty');
        removeCost(id);
      }
    },
    [getInventoryInfo, removeCost, setCostValidationPhase],
  );

  const confirmDelete = useCallback(() => {
    setCostValidationPhase('dirty');
    if (costToDelete) {
      removeCost(costToDelete.id);
      setCostToDelete(null);
    }
    setDeleteConfirmOpen(false);
  }, [costToDelete, removeCost, setCostValidationPhase]);

  return {
    laborDialogOpen,
    setLaborDialogOpen,
    laborHours,
    setLaborHours,
    laborRate,
    setLaborRate,
    laborNote,
    setLaborNote,
    deleteConfirmOpen,
    setDeleteConfirmOpen,
    costToDelete,
    setCostToDelete,
    handleStartEdit,
    handleSave,
    handleCancel,
    handleAddFromInventory,
    handleConfirmLabor,
    handleRemoveCost,
    confirmDelete,
    resetLaborForm,
    savingLabor,
  };
}
