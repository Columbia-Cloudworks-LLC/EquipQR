import { beginSubmission } from '@/utils/replayKey';
import { logger } from '@/utils/logger';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import { requireAuthUserIdFromClaims } from '@/lib/authClaims';
import {
  fetchCreatorName,
  fetchCreatorNameMap,
} from '@/features/work-orders/services/workOrderCostProfileHelpers';
import { resolveWorkOrderCostTotalCents } from '@/features/work-orders/services/workOrderCostListHelpers';
import { verifyWorkOrderOrganizationScope } from '@/features/work-orders/services/workOrderOrganizationGate';
import type { 
  WorkOrderCost, 
  CreateWorkOrderCostData, 
  UpdateWorkOrderCostData
} from '@/features/work-orders/types/workOrderCosts';

// Re-export types for backward compatibility
export type { WorkOrderCost, CreateWorkOrderCostData, UpdateWorkOrderCostData };

// Get all costs for a work order
export const getWorkOrderCosts = async (
  workOrderId: string,
  organizationId?: string
): Promise<WorkOrderCost[]> => {
  try {
    // If organization_id is provided, verify the work order belongs to that organization
    // This provides explicit multi-tenancy filtering as a failsafe (per coding guidelines)
    if (
      organizationId &&
      !(await verifyWorkOrderOrganizationScope(workOrderId, organizationId))
    ) {
      return [];
    }

    // Get costs (RLS policies also enforce multi-tenancy)
    const { data, error } = await supabase
      .from('work_order_costs')
      .select('*')
      .eq('work_order_id', workOrderId)
      .order('created_at', { ascending: true });

    if (error) throw error;

    // Get creator names separately to avoid join issues
    const costs = data || [];
    const creatorIds = [...new Set(costs.map(cost => cost.created_by))];
    
    const profilesMap = await fetchCreatorNameMap(creatorIds);

    return costs.map(cost => ({
      ...cost,
      total_price_cents: resolveWorkOrderCostTotalCents(cost),
      created_by_name: profilesMap[cost.created_by] || 'Unknown'
    }));
  } catch (error) {
    logger.error('Error fetching work order costs:', error);
    throw error;
  }
};

type WorkOrderCostRow = Tables<'work_order_costs'>;

/** Rows asked for per request; no larger than the API's own row limit. */
const COST_PAGE_SIZE = 1000;

/**
 * Costs of several work orders, grouped by work order. Every
 * id asked for gets an entry (empty when it has no costs the user may see).
 * Used to save costs for offline use. Throws when the request fails.
 */
export const getWorkOrderCostsByWorkOrder = async (
  workOrderIds: readonly string[],
): Promise<Map<string, WorkOrderCost[]>> => {
  const byWorkOrder = new Map<string, WorkOrderCost[]>(workOrderIds.map(id => [id, []]));
  if (workOrderIds.length === 0) return byWorkOrder;

  // The API returns at most a page of rows per request, so read every page:
  // a truncated answer would be saved as "these work orders have no costs".
  const data: WorkOrderCostRow[] = [];
  for (let from = 0; ; from += COST_PAGE_SIZE) {
    const { data: page, error } = await supabase
      .from('work_order_costs')
      .select('*')
      .in('work_order_id', [...workOrderIds])
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + COST_PAGE_SIZE - 1);
    if (error) throw error;
    data.push(...page);
    if (page.length < COST_PAGE_SIZE) break;
  }

  const profilesMap = await fetchCreatorNameMap([...new Set(data.map(cost => cost.created_by))]);
  for (const cost of data) {
    byWorkOrder.get(cost.work_order_id)?.push({
      ...cost,
      total_price_cents: resolveWorkOrderCostTotalCents(cost),
      created_by_name: profilesMap[cost.created_by] || 'Unknown',
    });
  }
  return byWorkOrder;
};

// Create a new cost item
export const createWorkOrderCost = async (costData: CreateWorkOrderCostData): Promise<WorkOrderCost> => {
  try {
    const userId = await requireAuthUserIdFromClaims();

    const submission = beginSubmission(['cost', userId, costData]);
    const id = costData.id ?? submission.requestId;
    const { error } = await supabase.from('work_order_costs').upsert(
      { ...costData, id, created_by: userId }, { onConflict: 'id', ignoreDuplicates: true },
    );
    if (error) throw error;
    const { data, error: readError } = await supabase.from('work_order_costs').select()
      .eq('id', id).eq('work_order_id', costData.work_order_id).eq('created_by', userId).single();
    if (readError) throw readError;
    if (data.description !== costData.description || data.quantity !== costData.quantity ||
        data.unit_price_cents !== costData.unit_price_cents) throw new Error('Charge changed');
    submission.acknowledge();

    return {
      ...data,
      total_price_cents: resolveWorkOrderCostTotalCents(data),
      created_by_name: await fetchCreatorName(userId),
    };
  } catch (error) {
    logger.error('Error creating work order cost:', error);
    throw error;
  }
};

/**
 * Get a single cost by ID.
 * Used to check for inventory_item_id before deletion.
 */
export const getWorkOrderCostById = async (costId: string): Promise<WorkOrderCost | null> => {
  try {
    const { data, error } = await supabase
      .from('work_order_costs')
      .select('*')
      .eq('id', costId)
      .single();

    if (error) {
      if (error.code === 'PGRST116') {
        // No rows found
        return null;
      }
      throw error;
    }

    return data as WorkOrderCost;
  } catch (error) {
    logger.error('Error fetching work order cost by ID:', error);
    throw error;
  }
};

/**
 * Delete a cost item and optionally restore inventory.
 * Returns the deleted cost's inventory info for the caller to handle restoration.
 * 
 * @param costId - The cost item ID to delete
 * @returns Object with inventory_item_id and quantity if cost was from inventory, null otherwise
 */
export const deleteWorkOrderCostWithInventoryInfo = async (
  costId: string, expectedUpdatedAt?: string
): Promise<{ inventory_item_id: string; quantity: number; work_order_id: string } | null> => {
  try {
    let query = supabase.from('work_order_costs').delete().eq('id', costId);
    if (expectedUpdatedAt) query = query.eq('updated_at', expectedUpdatedAt);
    const { data, error } = await query.select('inventory_item_id,quantity,work_order_id').maybeSingle();
    if (error) throw error;
    if (!data) throw new Error('Cost item not found or changed');
    return data?.inventory_item_id ? { ...data, inventory_item_id: data.inventory_item_id } : null;
  } catch (error) {
    logger.error('Error deleting work order cost with inventory info:', error);
    throw error;
  }
};

/**
 * Update a cost item and return old/new quantity info for inventory adjustment.
 * Used when updating quantity of an inventory-sourced cost.
 * 
 * @param costId - The cost item ID to update
 * @param updateData - Fields to update
 * @returns The updated cost and quantity delta info if applicable
 */
export const updateWorkOrderCostWithQuantityTracking = async (
  costId: string,
  updateData: UpdateWorkOrderCostData, expectedUpdatedAt?: string
): Promise<{ 
  cost: WorkOrderCost; 
  inventoryAdjustment: { inventory_item_id: string; delta: number } | null 
}> => {
  try {
    // Fetch current cost to get original values and inventory link
    const currentCost = await getWorkOrderCostById(costId);
    
    if (!currentCost) {
      throw new Error('Cost item not found');
    }

    // Calculate quantity delta if this is an inventory-sourced cost and quantity is changing
    let inventoryAdjustment: { inventory_item_id: string; delta: number } | null = null;
    
    if (
      currentCost.inventory_item_id && 
      updateData.quantity !== undefined && 
      updateData.quantity !== currentCost.quantity
    ) {
      // Delta: positive means returning to inventory, negative means taking more
      // If current=3 and new=2, delta=1 (returning 1 to inventory)
      // If current=2 and new=3, delta=-1 (taking 1 more from inventory)
      const delta = currentCost.quantity - updateData.quantity;
      inventoryAdjustment = {
        inventory_item_id: currentCost.inventory_item_id,
        delta
      };
    }

    // Perform the update
    const { data, error } = await supabase
      .from('work_order_costs')
      .update(updateData)
      .eq('id', costId)
      .eq('updated_at', expectedUpdatedAt ?? currentCost.updated_at)
      .select()
      .single();

    if (error) throw error;

    return {
      cost: {
        ...data,
        total_price_cents: resolveWorkOrderCostTotalCents(data),
        created_by_name: await fetchCreatorName(data.created_by),
      },
      inventoryAdjustment
    };
  } catch (error) {
    logger.error('Error updating work order cost with quantity tracking:', error);
    throw error;
  }
};
