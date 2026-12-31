import {
  allocation,
  normalized,
  completeCosts,
  expenses,
  saleOptions,
  saleReadiness,
  type Lot,
} from './model';

export function proposal(l: Lot) {
  const d = l.proposal;
  if (l.approved_at || !d || !allocation(l, d).sell) return;
  const net = completeCosts(d) && Number(d.price) > 0 ? allocation(l, d).net.toFixed(2) : 'Unknown';
  const options = saleOptions(l, d);
  return {
    channel: d.channel || 'eBay',
    net,
    comparison: d.comparison,
    date: d.asof,
    costs: expenses.map((k) => k + ' ' + (d[k] || 'unknown')).join(' / '),
    best: options[0] ? options[0].channel + ' ' + options[0].net.toFixed(2) : 'Unknown',
    alternatives: options.map((o) => o.channel + ' ' + o.net.toFixed(2)).join(' / '),
    asking: d.price,
    floor: d.floor,
  };
}
export const missingPacket = (l: Lot) =>
  l.sale_status === 'reserved'
    ? saleReadiness(
        l,
        l.decision?.checkedPhoto && l.data.photos?.split('|').includes(l.decision.checkedPhoto) ? 1 : 0
      )
    : [];
export function quotePlan(lots: Lot[], rows: string[][], column: string) {
  const lookupKey = (value: string) => (column === 'tag' ? value.trim().toUpperCase() : normalized(value));
  const prices: Record<string, string> = {};
  const versions: Record<string, string> = {};
  const errors: string[] = [];
  const lookup = new Map<string, Lot[]>();
  for (const l of lots) {
    if (!l.approved_at || !allocation(l).keep) continue;
    const value = column === 'tag' ? l.tag : l.data.sku;
    if (!value) continue;
    const key = lookupKey(value);
    if (!key) continue;
    const group = lookup.get(key) ?? [];
    group.push(l);
    lookup.set(key, group);
  }
  let amount = 0,
    overwrites = 0;
  rows.forEach(([value, price, ...extra], i) => {
    const group = lookup.get(lookupKey(value ?? ''));
    if (
      !group ||
      extra.length ||
      !/^[0-9]{1,10}(\.[0-9]{1,2})?$/.test(price?.trim()) ||
      group.some((l) => l.id in prices) ||
      new Set(group.map((l) => l.unit)).size > 1
    ) {
      errors.push('Line ' + (i + 2) + ' · check identifier, stock unit, price or duplicate');
      return;
    }
    for (const l of group) {
      prices[l.id] = price.trim();
      versions[l.id] = String(l.version);
      amount += Number(price) * allocation(l).keep;
      if (l.decision?.replacement) overwrites++;
    }
  });
  return { prices, versions, errors, amount, overwrites };
}
