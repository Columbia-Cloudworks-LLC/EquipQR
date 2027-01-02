import { refreshPartViews } from '../utils/refreshPartViews';
import { inventorySearch, inventoryBins } from '../utils/inventorySearch';
import { beginSubmission } from '@/utils/replayKey';
import { useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import {
  getInventoryItems,
  inventoryWindow,
  type InventoryWindow,
  getInventoryListMetadata,
  getRecentlyAdjustedInventoryItemIds,
  getInventoryItemById,
  deleteInventoryItem,
  adjustInventoryQuantity,
  getInventoryTransactions,
  getCompatibleInventoryItems,
  DEFAULT_TRANSACTION_LIMIT,
  type TransactionPaginationParams,
  type PaginatedTransactionsResult
} from '@/features/inventory/services/inventoryService';
import {
  getCompatibleEquipmentForItem,
  bulkLinkEquipmentToItem
} from '@/features/inventory/services/inventoryCompatibilityService';
import {
  getCompatibilityRulesForItem,
  bulkSetCompatibilityRules,
  countEquipmentMatchingRules,
  getEquipmentMatchingItemRules
} from '@/features/inventory/services/inventoryCompatibilityRulesService';
import type {
  InventoryQuantityAdjustment,
  InventoryFilters,
  InventoryItem,
  PartialInventoryItem,
  PartCompatibilityRule,
  PartCompatibilityRuleFormData,
  EquipmentMatchedByRules
} from '@/features/inventory/types/inventory';
import type { InventoryItemFormData } from '@/features/inventory/schemas/inventorySchema';
import { useAppToast } from '@/hooks/useAppToast';
import { inventory as inventoryKeys } from '@/lib/queryKeys';
import {
  offlineSavedKeys,
  shouldUseSavedList,
  useOfflineSavedList,
} from '@/features/offline-queue/utils/offlineSavedData';
import { useOfflineQueueOptional } from '@/contexts/OfflineQueueContext';
import { OfflineAwareWorkOrderService } from '@/services/offlineAwareService';
import type { OfflineQueueItem } from '@/services/offlineQueueService';
import { useQueuedItems } from '@/features/offline-queue/hooks/useQueuedLookups';
import { downloadInventoryForOffline } from '@/features/offline-queue/services/offlineWorkDataDownload';
import {
  buildPendingInventoryItem,
  mergeQueuedInventory,
  planUnsyncedItemDeletion,
  resolveQueuedInventoryItem,
  type QueuedInventoryItem,
} from '@/features/offline-queue/utils/queuedInventory';
import { invalidateEquipmentLinkQueries } from '@/features/inventory/hooks/inventoryEquipmentLinkMutations';

const DEFAULT_STALE_TIME = 5 * 60 * 1000; // 5 minutes

const QUEUED_INVENTORY_TYPES: ReadonlySet<string> = new Set([
  'inventory_create',
  'inventory_update',
  'inventory_adjust',
  'inventory_delete',
  'work_order_part_use',
]);

function isQueuedInventoryChange(item: OfflineQueueItem): boolean {
  return QUEUED_INVENTORY_TYPES.has(item.type) && (item.status === 'pending' || item.status === 'processing');
}

type ItemScopedQueryOptions = {
  staleTime?: number;
  enabled?: boolean;
};

function useInventoryItemQuery<T>(
  queryKeyPrefix: string,
  organizationId: string | undefined,
  itemId: string | undefined,
  queryFn: (orgId: string, id: string) => Promise<T>,
  emptyValue: T,
  options?: ItemScopedQueryOptions,
) {
  const staleTime = options?.staleTime ?? DEFAULT_STALE_TIME;
  const enabled = options?.enabled ?? true;

  return useQuery({
    queryKey: [queryKeyPrefix, organizationId, itemId],
    queryFn: async () => {
      if (!organizationId || !itemId) return emptyValue;
      return await queryFn(organizationId, itemId);
    },
    enabled: enabled && !!organizationId && !!itemId,
    staleTime,
  });
}

// ============================================
// Query Hooks
// ============================================

/** Columns the server sorts by; the list page sorts the remaining ones itself. */
const SERVER_SORTED_FIELDS = [
  'name',
  'sku',
  'external_id',
  'quantity_on_hand',
  'low_stock_threshold',
  'location',
  'default_unit_cost',
  'created_at',
  'updated_at',
] as const;

type ServerSortedField = (typeof SERVER_SORTED_FIELDS)[number];

function isServerSortedField(field: string): field is ServerSortedField {
  return SERVER_SORTED_FIELDS.some((candidate) => candidate === field);
}

/**
 * The inventory list's search, filters and server-side sort, applied on the
 * device to the saved copy (no connection).
 */
export function filterInventoryOffline(items: readonly InventoryItem[], filters: InventoryFilters): InventoryItem[] {
  const matches = inventorySearch(filters.search);
  const location = filters.location;
  const matching = items.filter((item) => {
    if (!matches(item)) return false;
    if (location && inventoryBins(item).base !== location && !Object.hasOwn(item.shopBins ?? {}, location)) return false;
    if (filters.lowStockOnly && !item.isLowStock) return false;
    return true;
  });

  // Same rule as the server: an unknown column falls back to name, ascending.
  const requested = filters.sortBy ?? 'name';
  const field: ServerSortedField = isServerSortedField(requested) ? requested : 'name';
  const sign = isServerSortedField(requested) && filters.sortOrder === 'desc' ? -1 : 1;

  return matching.sort((a, b) => {
    const left = a[field];
    const right = b[field];
    let order: number;
    if (left === right) order = 0;
    else if (left === null || left === undefined) order = 1;
    else if (right === null || right === undefined) order = -1;
    else if (typeof left === 'number' && typeof right === 'number') order = left - right;
    else order = String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: 'base' });
    return order === 0 ? a.id.localeCompare(b.id) * sign : order * sign;
  });
}

export const useInventoryItems = (
  organizationId: string | undefined,
  filters: InventoryFilters = {},
  options?: {
    staleTime?: number;
    page?: { index: number; size: number; quick: string[] };
  }
) => {
  const staleTime = options?.staleTime ?? DEFAULT_STALE_TIME;

  // With no connection the server cannot search the list. Use the copy the
  // background download saved on this device and filter it here.
  const savedList = useOfflineSavedList<InventoryItem>(
    organizationId ? offlineSavedKeys.inventoryList(organizationId) : undefined,
  );

  const client = useQueryClient();
  const queuedItems = useQueuedItems();
  const hasQueuedInventory = queuedItems.some(isQueuedInventoryChange);
  const page = hasQueuedInventory ? undefined : options?.page;
  const pageKey = (index: number) => [...inventoryKeys.list(organizationId ?? '', filters),
    'page', page?.quick, page?.size, index] as const;
  const windowQuery = useQuery({
    queryKey: pageKey(page?.index ?? 1),
    enabled: !!organizationId && !!page,
    queryFn: () => {
      if (!organizationId || !page) throw new Error('Missing inventory page');
      const previous = page.index > 1 ? client.getQueryData<InventoryWindow>(pageKey(page.index - 1)) : undefined;
      return inventoryWindow(organizationId, filters, page, previous?.rows.at(-1));
    },
    staleTime,
    placeholderData: (previous, query) =>
      query?.queryKey[1] === organizationId ? previous : undefined,
  });
  // Pending edits can make previously hidden items match a search or bin.
  // Cache the full scoped list once and filter after applying local changes.
  const listFilters = hasQueuedInventory ? {} : filters;
  const query = useQuery({
    queryKey: inventoryKeys.list(organizationId ?? '', listFilters),
    queryFn: async () => {
      if (!organizationId) return [];
      return await getInventoryItems(organizationId, listFilters);
    },
    enabled: !!organizationId && !page,
    staleTime,
    // Keep the previous list visible while sort/filter refetches so mobile
    // filter sheets stay mounted and users can keep adjusting options.
    // Do not carry placeholder data across organization switches.
    placeholderData: (previousData, previousQuery) => {
      const previousOrgId = previousQuery?.queryKey[1];
      if (previousOrgId !== organizationId) {
        return undefined;
      }
      return previousData;
    },
  });
  const useSaved = shouldUseSavedList(savedList, page ? windowQuery : query);
  const liveRows = query.data;
  const offlineItems = useMemo(() => {
    const rows = useSaved && savedList ? savedList.rows : hasQueuedInventory ? liveRows : undefined;
    if (!rows) return null;
    return filterInventoryOffline(
      hasQueuedInventory ? mergeQueuedInventory(rows, queuedItems, organizationId) : rows,
      filters,
    );
  }, [useSaved, savedList, hasQueuedInventory, liveRows, queuedItems, organizationId, filters]);

  if (offlineItems) return { ...query, data: offlineItems, window: undefined,
    isPending: false, isLoading: false, isError: false, error: null };
  if (page) return { ...windowQuery, data: windowQuery.data?.rows, window: windowQuery.data };
  return { ...query, window: undefined };
};

export const useInventoryListMetadata = (
  organizationId: string | undefined,
  options?: {
    staleTime?: number;
  }
) => {
  const staleTime = options?.staleTime ?? DEFAULT_STALE_TIME;

  return useQuery({
    queryKey: inventoryKeys.metadata(organizationId ?? ''),
    queryFn: async () => {
      if (!organizationId) {
        return {
          uniqueLocations: [],
          totalCount: 0,
          negativeStockCount: 0,
          outOfStockCount: 0,
          lowStockCount: 0,
          healthyCount: 0,
          missingLocationCount: 0,
          missingUnitCostCount: 0,
          missingSkuCount: 0,
          estimatedInventoryValue: 0,
        };
      }

      return await getInventoryListMetadata(organizationId);
    },
    enabled: !!organizationId,
    staleTime,
  });
};

export const useRecentlyAdjustedInventoryItemIds = (
  organizationId: string | undefined,
  options?: {
    staleTime?: number;
    days?: number;
  }
) => {
  const staleTime = options?.staleTime ?? 2 * 60 * 1000;
  const days = options?.days ?? 30;

  return useQuery({
    queryKey: ['inventory-recent-adjustments', organizationId, days],
    queryFn: async () => {
      if (!organizationId) return {};
      return await getRecentlyAdjustedInventoryItemIds(organizationId, days);
    },
    enabled: !!organizationId,
    staleTime,
  });
};

export const useInventoryItem = (
  organizationId: string | undefined,
  itemId: string | undefined,
  options?: {
    staleTime?: number;
  }
) => {
  const staleTime = options?.staleTime ?? DEFAULT_STALE_TIME;

  const query = useQuery({
    queryKey: ['inventory-item', organizationId, itemId],
    queryFn: async () => {
      if (!organizationId || !itemId) return null;
      return await getInventoryItemById(organizationId, itemId);
    },
    enabled: !!organizationId && !!itemId,
    staleTime
  });

  // An item created offline is only in the queue; edits and stock changes
  // made offline are shown on top of the saved record.
  const queuedItems = useQueuedItems();
  const resolved = useMemo(
    () => resolveQueuedInventoryItem(itemId, query.data, queuedItems),
    [itemId, query.data, queuedItems],
  );
  // `null` is a real answer here: the item was deleted on this device and its
  // server delete is waiting to sync, so the screen must not keep showing it.
  if (resolved === undefined || resolved === query.data) return query;
  return { ...query, data: resolved, isPending: false, isLoading: false, isError: false, error: null };
};

const EMPTY_PAGINATED_RESULT: PaginatedTransactionsResult = {
  transactions: [],
  totalCount: 0,
  page: 1,
  limit: DEFAULT_TRANSACTION_LIMIT,
  hasMore: false
};

export const useInventoryTransactions = (
  organizationId: string | undefined,
  itemId?: string,
  options?: {
    staleTime?: number;
    pagination?: TransactionPaginationParams;
  }
) => {
  const staleTime = options?.staleTime ?? 2 * 60 * 1000; // 2 minutes for transactions
  const pagination = options?.pagination;

  return useQuery({
    queryKey: ['inventory-transactions', organizationId, itemId, pagination?.page, pagination?.limit],
    queryFn: async () => {
      if (!organizationId) return EMPTY_PAGINATED_RESULT;
      return await getInventoryTransactions(organizationId, itemId, pagination);
    },
    enabled: !!organizationId,
    staleTime
  });
};

export const useCompatibleInventoryItems = (
  organizationId: string | undefined,
  equipmentIds: string[],
  options?: {
    staleTime?: number;
  }
) => {
  const staleTime = options?.staleTime ?? DEFAULT_STALE_TIME;

  // Create stable sorted key using useMemo to avoid recomputation on every render
  // This ensures the key only changes when IDs change, not when array reference changes
  const sortedKey = useMemo(() => {
    return equipmentIds.length > 0 
      ? [...equipmentIds].sort().join(',')
      : '';
  }, [equipmentIds]);

  return useQuery({
    queryKey: ['compatible-inventory-items', organizationId, sortedKey],
    queryFn: async () => {
      if (!organizationId || equipmentIds.length === 0) return [];
      return await getCompatibleInventoryItems(organizationId, equipmentIds);
    },
    enabled: !!organizationId && equipmentIds.length > 0,
    staleTime
  });
};

/**
 * The parts offered when adding a part to a work order: the ones that fit its
 * equipment. Which parts fit is worked out by the server, so with no
 * connection the whole saved inventory is offered instead (with queued stock
 * changes applied) and `isOfflineFallback` tells the picker to say so.
 */
export const useWorkOrderPartPickerItems = (
  organizationId: string | undefined,
  equipmentIds: string[],
): { items: PartialInventoryItem[]; isLoading: boolean; isOfflineFallback: boolean; isError: boolean } => {
  const compatible = useCompatibleInventoryItems(organizationId, equipmentIds);
  const savedList = useOfflineSavedList<InventoryItem>(
    organizationId ? offlineSavedKeys.inventoryList(organizationId) : undefined,
  );
  const queuedItems = useQueuedItems();
  const savedRows = savedList?.rows;
  const allSavedItems = useMemo<PartialInventoryItem[] | undefined>(
    () =>
      savedRows
        ? mergeQueuedInventory(savedRows, queuedItems, organizationId).sort((a, b) => a.name.localeCompare(b.name))
        : undefined,
    [savedRows, queuedItems, organizationId],
  );

  if (allSavedItems) return { items: allSavedItems, isLoading: false, isOfflineFallback: true, isError: false };
  return {
    items: compatible.data ?? NO_PARTS,
    isLoading: compatible.isLoading,
    isOfflineFallback: false,
    isError: compatible.data === undefined && (compatible.isError || compatible.isPaused),
  };
};

const NO_PARTS: PartialInventoryItem[] = [];

export const useCompatibleEquipmentForItem = (
  organizationId: string | undefined,
  itemId: string | undefined,
  options?: ItemScopedQueryOptions,
) =>
  useInventoryItemQuery(
    'compatible-equipment',
    organizationId,
    itemId,
    getCompatibleEquipmentForItem,
    [],
    options,
  );

// ============================================
// Mutation Hooks
// ============================================

/** Sends an inventory change through the offline queue when there is no connection. */
function useInventoryOfflineSupport() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const offlineCtx = useOfflineQueueOptional();

  // After a change that reached the server, save a fresh copy of the list so
  // it is what the device shows the next time the signal drops.
  const refreshSavedInventory = (organizationId: string) => {
    if (!user?.id) return;
    void downloadInventoryForOffline(queryClient, organizationId, user.id, { isOrgAdmin: true });
  };

  return { user, offlineCtx, refreshSavedInventory };
}

export const useCreateInventoryItem = () => {
  const queryClient = useQueryClient();
  const { toast } = useAppToast();
  const { user, offlineCtx, refreshSavedInventory } = useInventoryOfflineSupport();

  return useMutation({
    mutationFn: async ({
      organizationId,
      formData
    }: {
      organizationId: string;
      formData: InventoryItemFormData;
    }) => {
      if (!user) throw new Error('User not authenticated');
      // The id is chosen here so an item created offline can be opened,
      // edited and counted before it syncs.
      const submission = beginSubmission(['create-inventory', organizationId, user.id, formData]);
      const itemId = submission.requestId;
      const service = new OfflineAwareWorkOrderService(organizationId, user.id);
      const result = await service.createInventoryItem(itemId, formData);
      submission.acknowledge();
      if (result.queuedOffline || !result.data) {
        offlineCtx?.refresh();
        return buildPendingInventoryItem({
          itemId,
          organizationId,
          userId: user.id,
          formData,
          queuedAt: result.queuedAt ?? Date.now(),
        });
      }
      return result.data satisfies QueuedInventoryItem;
    },
    onSuccess: (data: QueuedInventoryItem, variables) => {
      if (data._isPendingSync) {
        toast({
          title: 'Saved offline',
          description: `${data.name} will be added to inventory when your connection returns.`
        });
        return;
      }
      refreshSavedInventory(variables.organizationId);
      // Invalidate inventory items list
      refreshPartViews(queryClient, variables.organizationId, 'inventory');
      queryClient.invalidateQueries({
        queryKey: inventoryKeys.listPrefix(variables.organizationId),
      });
      queryClient.invalidateQueries({
        queryKey: inventoryKeys.metadata(variables.organizationId),
      });
      toast({
        title: 'Inventory item created',
        description: `${data.name} has been added to inventory.`
      });
    },
    onError: (error) => {
      toast({
        title: 'Error creating inventory item',
        description: error instanceof Error ? error.message : 'Failed to create inventory item',
        variant: 'error'
      });
    }
  });
};

export const useUpdateInventoryItem = () => {
  const queryClient = useQueryClient();
  const { toast } = useAppToast();
  const { user, offlineCtx, refreshSavedInventory } = useInventoryOfflineSupport();

  return useMutation({
    mutationFn: async ({
      organizationId,
      itemId,
      formData,
      version,
    }: {
      organizationId: string;
      itemId: string;
      version?: string;
      formData: Partial<InventoryItemFormData>;
    }) => {
      if (!user) throw new Error('User not authenticated');
      const service = new OfflineAwareWorkOrderService(organizationId, user.id);
      const result = await service.updateInventoryItem(itemId, formData, version);
      if (result.queuedOffline) offlineCtx?.refresh();
      return result.data;
    },
    onSuccess: (data, variables) => {
      if (!data) {
        toast({
          title: 'Saved offline',
          description: 'Your changes will sync when your connection returns.'
        });
        return;
      }
      refreshSavedInventory(variables.organizationId);
      // Invalidate related queries
      refreshPartViews(queryClient, variables.organizationId, 'inventory');
      queryClient.invalidateQueries({
        queryKey: inventoryKeys.listPrefix(variables.organizationId),
      });
      queryClient.invalidateQueries({
        queryKey: inventoryKeys.metadata(variables.organizationId),
      });
      queryClient.invalidateQueries({
        queryKey: ['inventory-item', variables.organizationId, variables.itemId]
      });
      toast({
        title: 'Inventory item updated',
        description: `${data.name} has been updated.`
      });
    },
    onError: (error) => {
      toast({
        title: 'Error updating inventory item',
        description: error instanceof Error ? error.message : 'Failed to update inventory item',
        variant: 'error'
      });
    }
  });
};

export const useDeleteInventoryItem = () => {
  const queryClient = useQueryClient();
  const { toast } = useAppToast();
  const { user, offlineCtx } = useInventoryOfflineSupport();

  return useMutation({
    mutationFn: async ({
      organizationId,
      itemId
    }: {
      organizationId: string;
      itemId: string;
    }) => {
      // An item created offline that has not synced exists in the queue.
      // Take it (and the changes made to it) out of the queue, or its create
      // would bring it back on the next sync. The stored queue is read, not
      // the list on screen, which can be a moment behind a running sync.
      const stored = offlineCtx?.queueServiceInstance?.getAll() ?? offlineCtx?.queuedItems ?? [];
      const unsynced = planUnsyncedItemDeletion(itemId, stored);
      if (unsynced) {
        unsynced.entryIds.forEach((queueItemId) => offlineCtx?.removeItem(queueItemId));
        // Its create may still have reached the server (sent, answer lost).
        // That copy has to go too: now when connected and nothing is being
        // sent, otherwise as a queued delete that runs after what is in flight.
        if (unsynced.mayExistOnServer && user) {
          if (navigator.onLine && !unsynced.syncInFlight) {
            await deleteInventoryItem(organizationId, itemId);
          } else {
            new OfflineAwareWorkOrderService(organizationId, user.id).queueInventoryDelete(itemId);
            offlineCtx?.refresh();
          }
        }
        return;
      }
      return await deleteInventoryItem(organizationId, itemId);
    },
    onSuccess: (_, variables) => {
      // Invalidate inventory items list
      refreshPartViews(queryClient, variables.organizationId, 'inventory');
      queryClient.invalidateQueries({
        queryKey: inventoryKeys.listPrefix(variables.organizationId),
      });
      queryClient.invalidateQueries({
        queryKey: inventoryKeys.metadata(variables.organizationId),
      });
      toast({
        title: 'Inventory item deleted',
        description: 'The inventory item has been removed.'
      });
    },
    onError: (error) => {
      toast({
        title: 'Error deleting inventory item',
        description: error instanceof Error ? error.message : 'Failed to delete inventory item',
        variant: 'error'
      });
    }
  });
};

/**
 * @param options.requireServer - Send the change to the server or fail; never
 *   queue it. For callers that pair the stock change with another write that
 *   cannot be queued (a work order cost line): queueing only the stock change
 *   would deduct stock later with nothing to show for it.
 */
export const useAdjustInventoryQuantity = (options: { requireServer?: boolean } = {}) => {
  const { requireServer = false } = options;
  const queryClient = useQueryClient();
  const { toast } = useAppToast();
  const { user, offlineCtx, refreshSavedInventory } = useInventoryOfflineSupport();

  return useMutation({
    mutationFn: async ({
      organizationId,
      adjustment
    }: {
      organizationId: string;
      adjustment: InventoryQuantityAdjustment;
    }) => {
      if (!user) throw new Error('User not authenticated');
      if (requireServer) return await adjustInventoryQuantity(organizationId, adjustment);
      // The server refuses to take more than is in stock. With no connection
      // say so now, from the quantity on this device, instead of queueing a
      // change that can only fail when it syncs.
      if (!navigator.onLine && adjustment.delta < 0) {
        const known = resolveQueuedInventoryItem(
          adjustment.itemId,
          queryClient.getQueryData<InventoryItem | null>(['inventory-item', organizationId, adjustment.itemId]),
          offlineCtx?.queuedItems ?? [],
        );
        if (known && known.quantity_on_hand + adjustment.delta < 0) {
          throw new Error(
            `Insufficient stock: requested ${Math.abs(adjustment.delta)} units, but only ${known.quantity_on_hand} available`,
          );
        }
      }
      const service = new OfflineAwareWorkOrderService(organizationId, user.id);
      const result = await service.adjustInventoryQuantity(adjustment);
      if (result.queuedOffline) offlineCtx?.refresh();
      return result.data;
    },
    onSuccess: (newQuantity, variables) => {
      if (newQuantity === null) {
        const { delta } = variables.adjustment;
        toast({
          title: 'Saved offline',
          description: `${delta > 0 ? `+${delta}` : delta} will sync when your connection returns.`
        });
        return;
      }
      refreshSavedInventory(variables.organizationId);
      // Invalidate related queries
      refreshPartViews(queryClient, variables.organizationId, 'inventory');
      queryClient.invalidateQueries({
        queryKey: inventoryKeys.listPrefix(variables.organizationId),
      });
      queryClient.invalidateQueries({
        queryKey: inventoryKeys.metadata(variables.organizationId),
      });
      queryClient.invalidateQueries({
        queryKey: ['inventory-item', variables.organizationId, variables.adjustment.itemId]
      });
      // Invalidate all transaction queries for this item (uses TanStack Query's partial key matching,
      // which will match any query key that starts with these elements regardless of pagination params)
      queryClient.invalidateQueries({
        queryKey: ['inventory-transactions', variables.organizationId, variables.adjustment.itemId]
      });

      // Show warning if quantity is negative
      if (newQuantity < 0) {
        toast({
          title: 'Inventory adjusted',
          description: `Quantity is now negative: ${newQuantity}`,
          variant: 'warning'
        });
      } else {
        toast({
          title: 'Inventory adjusted',
          description: `New quantity: ${newQuantity}`
        });
      }
    },
    onError: (error) => {
      toast({
        title: 'Error adjusting inventory',
        description: error instanceof Error ? error.message : 'Failed to adjust inventory quantity',
        variant: 'error'
      });
    }
  });
};

export const useBulkLinkEquipmentToItem = () => {
  const queryClient = useQueryClient();
  const { toast } = useAppToast();

  return useMutation({
    mutationFn: async ({
      organizationId,
      itemId,
      equipmentIds,
      originalIds,
    }: {
      organizationId: string;
      itemId: string;
      equipmentIds: string[];
      originalIds: string[];
    }) => {
      return await bulkLinkEquipmentToItem(organizationId, itemId, equipmentIds, originalIds);
    },
    onSettled: (_result, _error, variables) => invalidateEquipmentLinkQueries(queryClient, variables),
    onSuccess: (result) => {
      // Show summary toast with counts
      const { added, removed } = result;
      const messages: string[] = [];
      if (added > 0) messages.push(`${added} added`);
      if (removed > 0) messages.push(`${removed} removed`);
      
      toast({
        title: 'Equipment compatibility updated',
        description: messages.length > 0 ? messages.join(', ') : 'No changes made'
      });
    },
    onError: (error) => {
      toast({
        title: 'Error updating equipment compatibility',
        description: error instanceof Error ? error.message : 'Failed to update equipment compatibility',
        variant: 'error'
      });
    }
  });
};

// ============================================
// Compatibility Rules Hooks
// ============================================

/**
 * Hook to fetch compatibility rules for an inventory item.
 */
export const useCompatibilityRulesForItem = (
  organizationId: string | undefined,
  itemId: string | undefined,
  options?: ItemScopedQueryOptions,
) =>
  useInventoryItemQuery(
    'compatibility-rules',
    organizationId,
    itemId,
    getCompatibilityRulesForItem,
    [] as PartCompatibilityRule[],
    options,
  );

/**
 * Hook to fetch equipment that matches an inventory item's compatibility rules.
 * 
 * This is the inverse of useCompatibleInventoryItems - instead of finding parts
 * for equipment, it finds equipment that matches a part's compatibility rules.
 */
export const useEquipmentMatchingItemRules = (
  organizationId: string | undefined,
  itemId: string | undefined,
  options?: ItemScopedQueryOptions,
) =>
  useInventoryItemQuery(
    'equipment-matching-rules',
    organizationId,
    itemId,
    getEquipmentMatchingItemRules,
    [] as EquipmentMatchedByRules[],
    options,
  );

/**
 * Hook to bulk set (replace) all compatibility rules for an item.
 */
export const useBulkSetCompatibilityRules = () => {
  const queryClient = useQueryClient();
  const { toast } = useAppToast();

  return useMutation({
    mutationFn: async ({
      organizationId,
      itemId,
      rules
    }: {
      organizationId: string;
      itemId: string;
      rules: PartCompatibilityRuleFormData[];
    }) => {
      return await bulkSetCompatibilityRules(organizationId, itemId, rules);
    },
    onSuccess: (result, variables) => {
      // Invalidate rules query
      queryClient.invalidateQueries({
        queryKey: ['compatibility-rules', variables.organizationId, variables.itemId]
      });
      queryClient.invalidateQueries({
        queryKey: ['equipment-matching-rules', variables.organizationId, variables.itemId]
      });
      // Invalidate compatible items queries
      queryClient.invalidateQueries({
        queryKey: ['compatible-inventory-items', variables.organizationId]
      });
      
      toast({
        title: 'Compatibility rules updated',
        description: `${result.rulesSet} rule${result.rulesSet !== 1 ? 's' : ''} set`
      });
    },
    onError: (error) => {
      toast({
        title: 'Error updating compatibility rules',
        description: error instanceof Error ? error.message : 'Failed to update rules',
        variant: 'error'
      });
    }
  });
};

/**
 * Hook to count equipment matching a set of rules.
 * Used for displaying match count in the UI.
 */
export const useEquipmentMatchCount = (
  organizationId: string | undefined,
  rules: PartCompatibilityRuleFormData[],
  options?: {
    staleTime?: number;
  }
) => {
  const staleTime = options?.staleTime ?? 30 * 1000; // 30 seconds for count

  // Memoize a stable rules array based on its content.
  // 
  // Why JSON.stringify in dependencies?
  // - react-hook-form recreates the rules array reference on every render
  // - Using [rules] directly would cause useMemo to recompute every render
  // - JSON.stringify creates a content-based comparison: same content = same string
  // - The stringify runs once per render (unavoidable), but useMemo only returns
  //   a new array reference when the content actually changes
  //
  // Alternative approaches considered:
  // - [rules]: Would defeat memoization entirely (new reference every render)
  // - useDeepCompareEffect: Adds a dependency for minimal benefit
  // - Custom hook: Over-engineering for this use case
  //
  // This is the standard pattern for content-based memoization in React.
  const stableRules = useMemo(
    () => rules,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- content-based comparison via JSON.stringify
    [JSON.stringify(rules)]
  );

  // Create a stable string key from rules for React Query cache.
  const rulesKey = useMemo(() => {
    if (stableRules.length === 0) return '';
    return stableRules
      .map(r => `${r.manufacturer.toLowerCase().trim()}|${r.model?.toLowerCase().trim() ?? ''}`)
      .sort()
      .join(',');
  }, [stableRules]);

  return useQuery({
    queryKey: ['equipment-match-count', organizationId, rulesKey],
    queryFn: async () => {
      if (!organizationId || stableRules.length === 0) return 0;
      return await countEquipmentMatchingRules(organizationId, stableRules);
    },
    enabled: !!organizationId && stableRules.length > 0,
    staleTime
  });
};
