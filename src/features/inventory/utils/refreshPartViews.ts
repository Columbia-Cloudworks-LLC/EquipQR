import { inventory } from '@/lib/queryKeys';
import type { QueryClient } from '@tanstack/react-query';

// The caller already refreshes the edited record. Invalidate its other views too.
export function refreshPartViews(client: QueryClient, org: string, source: 'inventory' | 'alternates') {
  const related =
    source === 'inventory' ? ['alternate-group', 'alternate-groups'] : ['inventory', 'inventory-item'];
  for (const key of [
    ...related,
    'inventory-possible-duplicates',
    'receipt-fit',
    'receipt-alternates',
    'receipt-matches',
    'pick-sources',
    'compatible-inventory-items',
    'inventory-item-alternates',
    'part-alternates',
    'make-model-parts',
  ]) {
    void client.invalidateQueries({ queryKey: [key, org] });
  }
}

export function refreshStockViews(client: QueryClient, org: string) {
  refreshPartViews(client, org, 'inventory');
  for (const queryKey of [
    inventory.listPrefix(org),
    inventory.metadata(org),
    ['inventory', org],
    ['inventory-item', org],
    ['inventory-transactions', org],
    ['receipt', org],
    ['work-allocations', org],
  ]) {
    void client.invalidateQueries({ queryKey });
  }
}
