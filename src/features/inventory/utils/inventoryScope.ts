import type { InventoryFilters, InventoryItem, InventoryQuickFilterKey } from '../types/inventory';
import { inventoryWindow } from '../services/inventoryService';

export async function loadInventoryScope(org: string, filters: InventoryFilters, quick: InventoryQuickFilterKey[], expected: number) {
  const rows: InventoryItem[] = [];
  const ids = new Set<string>();
  const size = 200;
  for (let index = 1; rows.length < expected; index++) {
    const page = await inventoryWindow(org, filters, { index, size, quick }, rows.at(-1));
    for (const row of page.rows) ids.add(row.id);
    rows.push(...page.rows);
    if (page.total !== expected || !page.rows.length || ids.size !== rows.length || rows.length > expected) {
      throw new Error('Inventory changed. Refresh before continuing.');
    }
  }
  return rows;
}

export interface DownloadScope {
  total: number;
  load: () => Promise<InventoryItem[]>;
  busy: boolean;
}

export function scopedInventoryRows(items: InventoryItem[], scope: unknown, org?: string) {
  if (!scope || typeof scope !== 'object' || !('org' in scope) || scope.org !== org ||
    !('ids' in scope) || !Array.isArray(scope.ids)) return [];
  const ids = new Set(scope.ids);
  return items.filter(row => ids.has(row.id));
}
