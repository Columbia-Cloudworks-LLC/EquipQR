import type { InventoryItem } from '../types/inventory';

// Keep this in step with inventory_number() and inventory_window(). A literal
// search must not remove matches before pending edits are applied on device.
const number = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');

export function inventorySearch(search?: string) {
  const text = search?.trim().toLowerCase();
  const key = text && number(text);
  return (item: InventoryItem) => {
    if (!text) return true;
    if ([item.name, item.sku, item.external_id, item.location].some(value => value?.toLowerCase().includes(text))) {
      return true;
    }
    if (!key) return false;
    return [item.sku, item.external_id].some(value => value && number(value).includes(key)) ||
      !!item.part_identifiers?.some(identifier => number(identifier.norm_value).includes(key));
  };
}
