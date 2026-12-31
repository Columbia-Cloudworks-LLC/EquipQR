import type { InventoryItem } from '../types/inventory';

// A catalog location only describes units without a receipt position.
export function inventoryBins(item: InventoryItem) {
  const bins = Object.entries(item.shopBins ?? {});
  const original = item.quantity_on_hand - bins.reduce((sum, [, n]) => sum + n, 0);
  return { bins, original, base: !bins.length || original > 0 ? item.location : null };
}

export function inventoryLocation(item: InventoryItem) {
  const { bins, original, base } = inventoryBins(item);
  if (!bins.length) return base || '';
  const positions = bins.map(([code, quantity]) => code + ' × ' + quantity);
  if (original > 0) positions.push((base || 'Unassigned') + ' × ' + original);
  if (item.reservedUnits) positions.push(item.reservedUnits + ' reserved');
  if (item.pendingLabelUnits) positions.push(item.pendingLabelUnits + ' awaiting labels');
  if (item.availableUnits != null) positions.push(item.availableUnits + ' available');
  return positions.join(' · ');
}

// Keep this in step with inventory_number() and inventory_window(). A literal
// search must not remove matches before pending edits are applied on device.
const number = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');

export function inventorySearch(search?: string) {
  const text = search?.trim().toLowerCase();
  const key = text && number(text);
  return (item: InventoryItem) => {
    if (!text) return true;
    const { bins, base } = inventoryBins(item);
    if (bins.some(([bin]) => bin.toLowerCase().includes(text) || (key && number(bin).includes(key)))) return true;
    if ([item.name, item.sku, item.external_id, base].some(value => value?.toLowerCase().includes(text))) {
      return true;
    }
    if (!key) return false;
    return [item.sku, item.external_id].some(value => value && number(value).includes(key)) ||
      !!item.part_identifiers?.some(identifier => number(identifier.norm_value).includes(key));
  };
}
