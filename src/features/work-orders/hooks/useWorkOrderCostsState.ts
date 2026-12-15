import { parseCostDecimal } from '@/features/work-orders/utils/workOrderCostFormatters';
import { useState, useCallback } from 'react';
import { WorkOrderCost } from '@/features/work-orders/services/workOrderCostsService';

export interface WorkOrderCostItem extends Omit<WorkOrderCost, 'id' | 'created_at' | 'updated_at' | 'created_by' | 'created_by_name'> {
  id: string;
  isNew?: boolean;
  quantityDraft?: string;
  priceDraft?: string;
  isDeleted?: boolean;
  /** Source inventory item ID (null if manually entered) */
  inventory_item_id?: string | null;
  /** Original quantity when created from inventory (for delta calculations) */
  original_quantity?: number | null;
}

export type AddFilledWorkOrderCostInput = Pick<
  WorkOrderCostItem,
  'id' | 'work_order_id' | 'description' | 'quantity' | 'unit_price_cents' | 'inventory_item_id' | 'original_quantity'
>;

function mapPropsCostsToItems(newCosts: WorkOrderCost[]): WorkOrderCostItem[] {
  return newCosts.map((cost) => ({
    id: cost.id,
    work_order_id: cost.work_order_id,
    description: cost.description,
    quantity: cost.quantity,
    unit_price_cents: cost.unit_price_cents,
    total_price_cents: cost.total_price_cents,
    inventory_item_id: cost.inventory_item_id,
    original_quantity: cost.original_quantity,
  }));
}

function createPlaceholderRowId(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  return `new-cost-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

function createEmptyPlaceholderCost(): WorkOrderCostItem {
  return {
    id: createPlaceholderRowId(),
    work_order_id: '',
    description: '',
    quantity: 1,
    unit_price_cents: 0,
    total_price_cents: 0,
    isNew: true,
  };
}

export const useWorkOrderCostsState = (initialCosts: WorkOrderCost[] = []) => {
  const [costs, setCosts] = useState<WorkOrderCostItem[]>(() => mapPropsCostsToItems(initialCosts));

  const addCost = useCallback(() => {
    setCosts((prev) => [...prev, createEmptyPlaceholderCost()]);
  }, []);

  /**
   * Add a pre-filled cost item (e.g., from inventory selection).
   * This allows immediate UI feedback when adding items from external sources.
   * 
   * Note: This also removes any empty placeholder rows (new items with empty description)
   * to ensure validation passes when the filled cost is the only real item.
   */
  const addFilledCost = useCallback((data: AddFilledWorkOrderCostInput) => {
    const newCost: WorkOrderCostItem = {
      id: data.id,
      work_order_id: data.work_order_id,
      description: data.description,
      quantity: data.quantity,
      unit_price_cents: data.unit_price_cents,
      total_price_cents: data.quantity * data.unit_price_cents,
      isNew: false, // Already saved to database
      inventory_item_id: data.inventory_item_id,
      original_quantity: data.original_quantity
    };
    setCosts(prev => {
      // Remove empty placeholder rows (new items with empty description)
      // before adding the filled cost - this ensures validation passes
      const filtered = prev.filter(cost => 
        !(cost.isNew && cost.description.trim() === '')
      );
      return [...filtered, newCost];
    });
  }, []);

  const removeCost = useCallback((id: string) => {
    setCosts(prev => prev.flatMap((cost) => {
      if (cost.id !== id) return cost;
      if (cost.isNew) {
        return [];
      }
      return { ...cost, isDeleted: true };
    }));
  }, []);

  const updateCost = useCallback(<K extends keyof WorkOrderCostItem>(id: string, field: K, value: WorkOrderCostItem[K]) => {
    setCosts(prev => prev.map(cost => {
      if (cost.id === id) {
        const updatedCost: WorkOrderCostItem = { ...cost, [field]: value };
        
        // Preserve partial edits (including an empty value) until save or cancel.
        if (field === 'quantityDraft' || field === 'priceDraft') {
          const amount = parseCostDecimal(String(value)) ?? 0;
          if (field === 'quantityDraft') updatedCost.quantity = amount;
          else updatedCost.unit_price_cents = Math.round(amount * 100);
        }
        // Recalculate total when quantity or unit price changes
        if (field === 'quantity' || field === 'unit_price_cents' || field === 'quantityDraft' || field === 'priceDraft') {
          updatedCost.total_price_cents = updatedCost.quantity * updatedCost.unit_price_cents;
        }
        
        return updatedCost;
      }
      return cost;
    }));
  }, []);

  const getCleanCosts = useCallback(() => {
    return costs
      .filter(cost => !cost.isDeleted && cost.description.trim() !== '')
      .map(cost => ({
        ...cost,
        description: cost.description.trim()
      }));
  }, [costs]);

  const getNewCosts = useCallback(() => {
    return costs.filter(cost => cost.isNew && !cost.isDeleted && cost.description.trim() !== '');
  }, [costs]);

  const getUpdatedCosts = useCallback(() => {
    return costs.filter(cost => !cost.isNew && !cost.isDeleted);
  }, [costs]);

  const getDeletedCosts = useCallback(() => {
    return costs.filter(cost => cost.isDeleted && !cost.isNew);
  }, [costs]);

  /**
   * Get costs that have an inventory source (for special handling on delete/edit)
   */
  const getInventorySourcedCosts = useCallback(() => {
    return costs.filter(cost => !cost.isDeleted && cost.inventory_item_id);
  }, [costs]);

  const validateCosts = useCallback(() => {
    return costs.every(cost => 
      cost.isDeleted || 
      (cost.description.trim() !== '' && cost.quantity > 0 && cost.unit_price_cents >= 0
        && (cost.priceDraft === undefined || parseCostDecimal(cost.priceDraft) !== null))
    );
  }, [costs]);

  const resetCosts = useCallback((newCosts: WorkOrderCost[]) => {
    setCosts(mapPropsCostsToItems(newCosts));
  }, []);

  /**
   * Replace editing state from props and ensure at least one editable row when props are empty,
   * in a single setState (avoids reading stale `costs` after resetCosts + ensureMinimumCosts).
   */
  const resetCostsWithMinimum = useCallback((newCosts: WorkOrderCost[]) => {
    const mapped = mapPropsCostsToItems(newCosts);
    setCosts(mapped.length === 0 ? [createEmptyPlaceholderCost()] : mapped);
  }, []);

  /**
   * Check if a specific cost has an inventory source
   */
  const hasInventorySource = useCallback((id: string) => {
    const cost = costs.find(c => c.id === id);
    return !!cost?.inventory_item_id;
  }, [costs]);

  /**
   * Get inventory info for a cost (for confirmation dialogs)
   */
  const getInventoryInfo = useCallback((id: string) => {
    const cost = costs.find(c => c.id === id);
    if (!cost?.inventory_item_id) return null;
    return {
      inventory_item_id: cost.inventory_item_id,
      quantity: cost.quantity,
      original_quantity: cost.original_quantity
    };
  }, [costs]);

  return {
    costs: costs.filter(cost => !cost.isDeleted),
    addCost,
    addFilledCost,
    removeCost,
    updateCost,
    getCleanCosts,
    getNewCosts,
    getUpdatedCosts,
    getDeletedCosts,
    getInventorySourcedCosts,
    hasInventorySource,
    getInventoryInfo,
    validateCosts,
    resetCosts,
    resetCostsWithMinimum
  };
};
