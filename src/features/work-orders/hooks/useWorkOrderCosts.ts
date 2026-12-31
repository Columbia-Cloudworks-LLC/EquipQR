import { refreshStockViews } from '@/features/inventory/utils/refreshPartViews';

import { useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { logger } from '@/utils/logger';
import {
  getWorkOrderCosts,
  createWorkOrderCost,
  deleteWorkOrderCostWithInventoryInfo,
  updateWorkOrderCostWithQuantityTracking,
  type UpdateWorkOrderCostData
} from '@/features/work-orders/services/workOrderCostsService';
import { useOfflineQueueOptional } from '@/contexts/OfflineQueueContext';
import { isOfflinePlaceholderId } from '@/services/offlineQueuePlaceholders';
import { useQueuedItems } from '@/features/offline-queue/hooks/useQueuedLookups';
import {
  findQueuedPartUse,
  mergeQueuedPartUseCosts,
  queuedPartUseCosts,
} from '@/features/offline-queue/utils/queuedPartUse';
import type { WorkOrderCost } from '@/features/work-orders/types/workOrderCosts';

export const useWorkOrderCosts = (workOrderId: string, enabled = true) => {
  // A work order created offline has no costs on the server yet, and its
  // placeholder id is never sent there.
  const isUnsynced = isOfflinePlaceholderId(workOrderId);
  const query = useQuery({
    queryKey: ['work-order-costs', workOrderId],
    queryFn: () => getWorkOrderCosts(workOrderId),
    enabled: enabled && !!workOrderId && !isUnsynced
  });

  // Parts added from inventory with no connection wait in the offline queue;
  // show their cost lines with the saved ones.
  const queuedItems = useQueuedItems();
  const saved = query.data ?? (isUnsynced ? NO_COSTS : undefined);
  const withQueued = useMemo(() => {
    const queued = queuedPartUseCosts(workOrderId, queuedItems);
    if (queued.length === 0) return saved;
    return mergeQueuedPartUseCosts(saved ?? NO_COSTS, workOrderId, queuedItems);
  }, [saved, workOrderId, queuedItems]);

  if (withQueued === query.data) return query;
  return { ...query, data: withQueued, isPending: false, isLoading: false, isError: false, error: null };
};

const NO_COSTS: WorkOrderCost[] = [];

/** Offline queue access for the cost mutations that have to act on a queued part. */
function useQueuedPartActions() {
  const offlineCtx = useOfflineQueueOptional();
  return {
    /**
     * Once a part or labor charge was sent, a lost reply could hide a
     * successful write. Freeze the original values until sync confirms it.
     */
    findQueued: (costId: string) => {
      const listed = findQueuedPartUse(costId, offlineCtx?.queuedItems ?? []);
      // The list on screen can be a moment behind the stored queue (sync may
      // have just picked the item up), so check the stored item itself.
      const stored = listed ? offlineCtx?.queueServiceInstance?.getById(listed.id) : undefined;
      const queued = stored ? findQueuedPartUse(costId, [stored]) : undefined;
      if (listed && !queued) {
        throw new Error('This charge is syncing right now. Try again in a moment.');
      }
      const sendingStarted =
        queued &&
        (queued.status === 'processing' ||
          queued.payload.submitted ||
          (queued.type === 'work_order_part_use' &&
            (queued.payload.stockDeducted || queued.payload.lastMovementBeforeReplay !== undefined)));
      if (sendingStarted) {
        throw new Error('This charge is syncing right now. Try again in a moment.');
      }
      return queued;
    },
    offlineCtx,
  };
}

export const useCreateWorkOrderCost = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createWorkOrderCost,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['work-order-costs', data.work_order_id] });
      toast.success('Cost item added successfully');
    },
    onError: (error) => {
      logger.error('Error creating cost item', error);
      toast.error('Failed to add cost item');
    }
  });
};

/**
 * Delete a cost item with inventory restoration.
 * If the cost was created from inventory, restores the quantity back to the source inventory item.
 */
export const useDeleteWorkOrderCostWithInventoryRestore = () => {
  const queryClient = useQueryClient();
  const { findQueued, offlineCtx } = useQueuedPartActions();

  return useMutation({
    mutationFn: async ({ 
      costId, 
      expectedUpdatedAt
    }: { 
      costId: string; 
      expectedUpdatedAt?: string;
      organizationId: string;
    }) => {
      // A part added offline that has not synced: take it out of the queue.
      // Nothing was written or deducted, so there is nothing to restore.
      const queued = findQueued(costId);
      if (queued) {
        offlineCtx?.removeItem(queued.id);
        return { inventoryRestored: false, quantity: 0 };
      }

      // The successful DELETE restores stock in its own transaction.
      const inventoryInfo = await deleteWorkOrderCostWithInventoryInfo(costId, expectedUpdatedAt);
      return { inventoryRestored: !!inventoryInfo, quantity: inventoryInfo?.quantity ?? 0 };
    },
    onSuccess: (result, variables) => {
      queryClient.invalidateQueries({ queryKey: ['work-order-costs'] });
      refreshStockViews(queryClient, variables.organizationId);
      void queryClient.invalidateQueries({ queryKey: ['work-order-costs-subtotal'] });
      
      if (result.inventoryRestored) {
        toast.success(`Cost deleted. ${result.quantity} unit(s) restored to inventory.`);
      } else {
        toast.success('Cost item deleted successfully');
      }
    },
    onError: (error) => {
      logger.error('Error deleting cost item with inventory restore', error);
      toast.error(error.message || 'Failed to delete cost item');
    }
  });
};

/**
 * Update a cost item with inventory adjustment when quantity changes.
 * Calculates delta and adjusts source inventory accordingly.
 */
export const useUpdateWorkOrderCostWithInventory = () => {
  const queryClient = useQueryClient();
  const { findQueued, offlineCtx } = useQueuedPartActions();

  return useMutation({
    mutationFn: async ({ 
      costId, 
      updateData,
      expectedUpdatedAt
    }: { 
      costId: string; 
      updateData: UpdateWorkOrderCostData;
      expectedUpdatedAt?: string;
      organizationId: string;
    }) => {
      // A part added offline that has not synced: change it in the queue, so
      // the quantity it will take from stock changes with it.
      const queued = findQueued(costId);
      if (queued) {
        const quantity = updateData.quantity ?? queued.payload.quantity;
        if (queued.type === 'work_order_part_use' && queued.payload.sources && quantity !== queued.payload.quantity) {
          throw new Error('Remove the unsynced pick and select its sources again.');
        }
        const changed = {
          description: updateData.description ?? queued.payload.description,
          quantity,
          unitPriceCents: updateData.unit_price_cents ?? queued.payload.unitPriceCents,
        };
        if (!offlineCtx?.queueServiceInstance?.updatePayload(queued.id, changed)) {
          throw new Error('Could not save the change on this device.');
        }
        offlineCtx.refresh();
        const saved = offlineCtx.queueServiceInstance.getById(queued.id);
        if (!saved) throw new Error('Could not read the updated charge on this device.');
        const [cost] = queuedPartUseCosts(queued.payload.workOrderId, [saved]);
        return { cost, inventoryAdjusted: false, delta: 0 };
      }

      const result = await updateWorkOrderCostWithQuantityTracking(costId, updateData, expectedUpdatedAt);
      return { 
        cost: result.cost, 
        inventoryAdjusted: !!result.inventoryAdjustment,
        delta: result.inventoryAdjustment?.delta ?? 0
      };
    },
    onSuccess: (result, variables) => {
      queryClient.invalidateQueries({ queryKey: ['work-order-costs', result.cost.work_order_id] });
      refreshStockViews(queryClient, variables.organizationId);
      void queryClient.invalidateQueries({ queryKey: ['work-order-costs-subtotal'] });
      
      if (result.inventoryAdjusted) {
        const action = result.delta > 0 ? 'restored to' : 'taken from';
        toast.success(`Cost updated. ${Math.abs(result.delta)} unit(s) ${action} inventory.`);
      } else {
        toast.success('Cost item updated successfully');
      }
    },
    onError: (error) => {
      logger.error('Error updating cost item with inventory', error);
      toast.error(error.message || 'Failed to update cost item');
    }
  });
};
