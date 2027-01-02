import { refreshStockViews } from '@/features/inventory/utils/refreshPartViews';
import { isDashboardQuery } from '@/lib/queryKeys/dashboard';
import type { QueryClient } from '@tanstack/react-query';
import { workOrders, organization, equipment, preventiveMaintenance } from '@/lib/queryKeys';
import type { OfflineQueueItem } from './offlineQueueService';

const WORK_ORDER_ITEM_TYPES = new Set([
  'work_order_create',
  'work_order_update',
  'work_order_status',
  'work_order_note',
]);

const EQUIPMENT_ITEM_TYPES = new Set([
  'equipment_create',
  'equipment_create_full',
  'equipment_update',
  'equipment_hours',
  'equipment_note',
]);

const INVENTORY_ITEM_TYPES = new Set([
  'inventory_create',
  'inventory_update',
  'inventory_adjust',
  'inventory_delete',
  // A part used on a work order also takes stock.
  'work_order_part_use',
]);

function hasPmItems(items: OfflineQueueItem[]): boolean {
  return items.some(
    i =>
      i.type === 'pm_init' ||
      i.type === 'pm_update' ||
      i.type === 'pm_delete' ||
      (i.type === 'work_order_update' && i.payload.inspection) ||
      (i.type === 'work_order_create' && i.payload.hasPM),
  );
}

export function invalidateOfflineSyncQueries(queryClient: QueryClient, items: OfflineQueueItem[]): void {
  const orgIds = [...new Set(items.map(i => i.organizationId))];
  const hasWorkOrderItems = items.some(i => WORK_ORDER_ITEM_TYPES.has(i.type));
  const hasEquipmentItems = items.some(i => EQUIPMENT_ITEM_TYPES.has(i.type));
  const hasPMItems = hasPmItems(items);

  for (const orgId of orgIds) {
    if (hasWorkOrderItems) {
      queryClient.invalidateQueries({ queryKey: workOrders.root });
      queryClient.invalidateQueries({ queryKey: workOrders.enhanced(orgId) });
      queryClient.invalidateQueries({ queryKey: workOrders.optimized(orgId) });
      queryClient.invalidateQueries({ queryKey: ['enhanced-work-orders', orgId] });
      queryClient.invalidateQueries({ queryKey: ['workOrders', orgId] });
      queryClient.invalidateQueries({ queryKey: ['work-orders-filtered-optimized', orgId] });
      queryClient.invalidateQueries({ queryKey: ['team-based-work-orders', orgId] });
      queryClient.invalidateQueries({ queryKey: ['equipment-work-orders', orgId] });
      queryClient.invalidateQueries({ queryKey: ['work-order-notes-with-images'] });
      queryClient.invalidateQueries({ queryKey: ['work-order-images'] });
    }
    if (hasEquipmentItems) {
      queryClient.invalidateQueries({ queryKey: equipment.root });
      queryClient.invalidateQueries({ queryKey: ['equipment', orgId] });
      queryClient.invalidateQueries({ queryKey: ['equipment-notes-with-images'] });
      queryClient.invalidateQueries({ queryKey: ['equipment-images'] });
    }
    if (hasPMItems) {
      queryClient.invalidateQueries({ queryKey: preventiveMaintenance.root });
    }
    if (items.some(i => i.type === 'team_create')) {
      queryClient.invalidateQueries({ queryKey: ['teams', orgId] });
      queryClient.invalidateQueries({ queryKey: ['teams-optimized', orgId] });
      queryClient.invalidateQueries({ queryKey: ['access-snapshot'] });
    }
    if (items.some(i => i.type === 'work_order_part_use' || i.type === 'work_order_labor')) {
      queryClient.invalidateQueries({ queryKey: ['work-order-costs'] });
      queryClient.invalidateQueries({ queryKey: ['work-order-costs-subtotal'] });
    }
    if (items.some(i => INVENTORY_ITEM_TYPES.has(i.type))) {
      refreshStockViews(queryClient, orgId);
    }
    queryClient.invalidateQueries({ queryKey: organization(orgId).dashboardStats() });
    queryClient.invalidateQueries({ queryKey: ['dashboardStats', orgId] });
    queryClient.invalidateQueries({ predicate: ({ queryKey }) => isDashboardQuery(queryKey, orgId) });
  }
}
