import type { PartialInventoryItem } from '../types/inventory';

// A catalog location only describes units without a receipt position.
export function inventoryBins(item: PartialInventoryItem) {
  const bins = Object.entries(item.shopBins ?? {});
  const original = item.quantity_on_hand - bins.reduce((sum, [, n]) => sum + n, 0);
  return { bins, original, base: !bins.length || original > 0 ? item.location : null };
}

export function inventoryLocation(item: PartialInventoryItem, includeTotal = true) {
  const { bins, original, base } = inventoryBins(item);
  if (!bins.length) return base || '';
  const positions = bins.map(
    ([code, quantity]) =>
      code +
      ' × ' +
      quantity +
      (item.pickableBins?.[code] != null && item.pickableBins[code] < quantity
        ? ' (' + item.pickableBins[code] + ' available)'
        : '')
  );
  if (original > 0) positions.push((base || 'Unassigned') + ' × ' + original);
  if (item.reservedUnits) positions.push(item.reservedUnits + ' reserved');
  if (item.pendingLabelUnits) positions.push(item.pendingLabelUnits + ' awaiting labels');
  if (includeTotal && item.availableUnits != null) positions.push(item.availableUnits + ' available');
  return positions.join(' · ');
}

// Keep this in step with inventory_number() and inventory_window(). A literal
// search must not remove matches before pending edits are applied on device.
export const normalized = (value?: string | null) => (value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function matchNumber(item: PartialInventoryItem, values: (string | undefined)[]) {
  const keys = new Set(values.map((value) => normalized(value ?? '')).filter(Boolean));
  const own = new Set(
    [item.sku, item.external_id, ...(item.part_identifiers ?? []).map((i) => i.norm_value)]
      .map(normalized)
      .filter(Boolean)
  );
  const hasExact = [...keys].some((key) => own.has(key));
  const refs = item.crossReferences?.filter((ref) => keys.has(ref.number) && !own.has(ref.number)) ?? [];
  const alternate = refs.find((r) => !r.verified) ?? refs[0];
  const mixed = hasExact && !!alternate;
  const direct = hasExact && !mixed;
  const label = mixed
    ? 'Mixed identifiers · verify the physical part'
    : direct
      ? 'Exact number'
      : alternate
        ? (alternate.verified ? 'Verified alternate' : 'Possible alternate · pending review') +
          ' · ' +
          alternate.group
        : 'Check identity';
  return { direct, alternate, mixed, label };
}

// A partial search can suggest a replacement, but issuing it requires the
// complete number so the work order records what the technician requested.
export function searchMatch(item: PartialInventoryItem, search?: string) {
  const match = matchNumber(item, [search]);
  const key = normalized(search ?? '');
  if (
    !key ||
    match.direct ||
    match.alternate ||
    [item.sku, item.external_id, ...(item.part_identifiers ?? []).map((i) => i.norm_value)].some(
      (value) => value && normalized(value).includes(key)
    ) ||
    (search && item.name.toLowerCase().includes(search.trim().toLowerCase()))
  ) {
    return { ...match, partial: false };
  }
  const alternate = item.crossReferences?.find((ref) => ref.number.includes(key));
  if (!alternate) return { ...match, partial: false };
  return {
    direct: false,
    alternate,
    partial: true,
    label: 'Alternate number ' + alternate.number + ' · enter the full number to confirm',
  };
}

export const available = (item: PartialInventoryItem) => item.availableUnits ?? item.quantity_on_hand;

export function inventorySearch(search?: string) {
  const text = search?.trim().toLowerCase();
  const key = text && normalized(text);
  return (item: PartialInventoryItem) => {
    if (!text) return true;
    const { bins, base } = inventoryBins(item);
    if (bins.some(([bin]) => bin.toLowerCase().includes(text) || (key && normalized(bin).includes(key))))
      return true;
    if ([item.name, item.sku, item.external_id, base].some((value) => value?.toLowerCase().includes(text))) {
      return true;
    }
    if (!key) return false;
    return (
      [item.sku, item.external_id].some((value) => value && normalized(value).includes(key)) ||
      !!item.crossReferences?.some((ref) => ref.number.includes(key)) ||
      !!item.part_identifiers?.some((identifier) => normalized(identifier.norm_value).includes(key))
    );
  };
}
