/**
 * Inventory and alternate-group stock formatting helpers (#1192).
 */

export function formatUnitCost(dollars: number | null): string {
  if (dollars === null) return "";
  return `$${dollars.toFixed(2)}`;
}

export function computeIsLowStock(quantityOnHand: number, lowStockThreshold: number): string {
  return lowStockThreshold > 0 && quantityOnHand <= lowStockThreshold ? "Yes" : "No";
}

export function formatPrimaryFlag(isPrimary: boolean): string {
  return isPrimary ? "Yes" : "No";
}

export function resolveMemberType(inventoryItemId: string | null): string {
  return inventoryItemId ? "Inventory Item" : "Part Identifier";
}
