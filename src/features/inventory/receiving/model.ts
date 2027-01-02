import { matchNumber, normalized } from '../utils/inventorySearch';
import { z } from 'zod';
import type { InventoryItem } from '../types/inventory';

const textFields = z.record(z.string(), z.string());
const job = z.object({
  id: z.string(),
  title: z.string(),
  containers: z.array(z.string()),
  counters: z.array(z.string()),
  closed: z.array(z.string()),
});
export const destination = z.object({ purpose: z.string(), bin: z.string(), qty: z.number().nullable() });
export type Destination = z.infer<typeof destination>;
const sticker = destination.extend({
  needed: z.number().optional(),
  mode: z.string().optional(),
  copy: z.number(),
  state: z.string(),
});
export type Sticker = z.infer<typeof sticker>;
const lot = z.object({
  id: z.string(),
  tag: z.string(),
  container: z.string(),
  bin: z.string(),
  data: textFields,
  unit: z.string(),
  qty: z.number().nullable(),
  expected: z.number().nullish(),
  split_from: z.string().nullish(),
  original_qty: z.number().nullish(),
  original_expected: z.number().nullish(),
  item: z.string().nullable(),
  version: z.number(),
  counted_by: z.string().nullable(),
  claimed_at: z.string().optional(),
  counted_at: z.string().nullable(),
  label: z.string(),
  plannedReady: z.boolean().optional(),
  available: z.number().optional(),
  awaitingLabels: z.number().optional(),
  returnOf: z
    .object({ job: z.string(), lot: z.string(), tag: z.string(), title: z.string().optional() })
    .nullish(),
  returns: z
    .array(
      z.object({
        receipt: z.string(),
        title: z.string().optional(),
        tag: z.string().optional(),
        at: z.string(),
        qty: z.number(),
        refund: z.number(),
        cost: z.number(),
        bin: z.string(),
        inspection: z.string(),
      })
    )
    .optional(),
  copies: z.number(),
  reservation: z
    .object({ planned: z.number(), spares: z.number(), workOrder: z.string().nullable() })
    .nullish(),
  destinations: z.array(destination).optional(),
  stickers: z.array(sticker).optional(),
  positions: z.record(z.string(), z.number()).default({}),
  approved_by: z.string().nullable(),
  approved_at: z.string().nullable(),
  proposal: z.record(z.string(), z.coerce.string()).nullish(),
  proposed_by: z.string().nullish(),
  balance_qty: z.number().nullish(),
  stock_version: z.string().nullish(),
  balance_version: z.string().nullish(),
  decision: z.record(z.string(), z.coerce.string()).nullish(),
  sale_status: z.string(),
  listing: z.string().nullish(),
  proceeds: z.number().nullish(),
});
export const sourceRow = z.object({
  row: z.number(),
  source: z.string(),
  tag: z.string(),
  state: z.enum(['posted', 'skipped', 'failed', 'pending', 'superseded']),
  origin: z.string().optional(),
  rowId: z.string().optional(),
  originalTag: z.string().optional(),
  editor: z.string().optional(),
  reason: z.string(),
});
export type SourceRow = z.infer<typeof sourceRow>;
export const manifestDraft = z.object({
  sheetId: z.string().optional(),
  rowIds: z.array(z.string()).optional(),
  text: z.string(),
  mapping: textFields,
  accepted: textFields,
  reasons: textFields,
  errors: z.array(z.string()).default([]),
  posted: textFields.default({}),
});
export const snapshot = z.object({
  manager: z.boolean(),
  draft: manifestDraft.nullish(),
  remaining: z.number().optional(),
  revision: z.string().nullish(),
  priorLots: z
    .array(
      z.object({
        id: z.string(),
        job: z.string(),
        tag: z.string(),
        title: z.string(),
        delivery: z.string().nullish(),
        serial: z.string().nullish(),
        bin: z.string().optional(),
        item: z.string().nullish(),
        restricted: z.boolean(),
        keys: z.array(z.string()),
        claimed: z.string(),
      })
    )
    .optional(),
  handoff: z.string().nullish(),
  sheets: z
    .array(
      z.object({
        actor: z.string(),
        revision: z.string(),
        saved: z.string().nullish(),
        archived: z.boolean().optional(),
        handoffAt: z.string().nullish(),
        handoffReason: z.string().nullish(),
        fromName: z.string().nullish(),
        name: z.string(),
        remaining: z.number(),
        rows: z.array(sourceRow),
      })
    )
    .optional(),
  otherPending: z.number().optional(),
  asOf: z.string().optional(),
  people: textFields.optional(),
  canReleaseSale: z.boolean().default(false),
  jobs: z.array(job),
  bins: z.array(z.string()),
  devices: z.array(z.string()),
  mine: z.array(z.string()).default([]),
  aliases: z.array(textFields).default([]),
  lots: z.array(lot),
  events: z.array(
    z.object({
      actor: z.string(),
      source: z.string().nullish(),
      lot: z.string().nullable(),
      action: z.string(),
      occurred: z.string(),
      reason: z.string().nullish(),
      bin: z.string().nullish(),
      qty: z.string().nullish(),
    })
  ),
});
export type Snapshot = z.infer<typeof snapshot>;
export type Lot = z.infer<typeof lot>;
export type Job = z.infer<typeof job>;
export type Fields = Record<string, string>;
export type PickSource = { copy?: number; lot: string | null; bin: string; qty: number };
export type Payload = Record<
  string,
  | string
  | number
  | Fields
  | z.infer<typeof manifestDraft>
  | string[]
  | Destination[]
  | PickSource[]
  | SourceRow[]
  | null
>;
type Change = (action: string, fields: Payload) => Promise<void>;
export interface Work {
  run: (fn: () => Promise<void>) => Promise<void>;
  job: Job;
  data: Snapshot;
  org: string;
  user: string;
  catalog: InventoryItem[];
  send: Change;
  busy: boolean;
  manifestPending?: number;
  manifestSaving?: boolean;
  online: boolean;
  refresh: () => Promise<void>;
}
export const conditions = ['untested', 'sealed', 'opened', 'serviceable', 'damaged', 'core', 'expired'];
export const units: Record<string, [string, number]> = {
  each: ['ea', 1],
  inches: ['in', 1],
  feet: ['in', 12],
  metres: ['mm', 1000],
  kilograms: ['g', 1000],
  litres: ['ml', 1000],
  millimetres: ['mm', 1],
  millilitres: ['ml', 1],
  grams: ['g', 1],
};
export function count(value: string, pack: string, measure: string) {
  if (!value?.trim()) return null;
  const size = Number(pack || 1);
  const raw = Number(value) * size * (units[measure]?.[1] ?? NaN);
  if (
    !Number.isSafeInteger(size) ||
    size < 1 ||
    !(raw >= 0 && raw <= 2147483647) ||
    Math.abs(Math.round(raw) - raw) > 1e-7
  )
    throw Error(
      'Enter a nonnegative count that converts to whole stock units and a positive whole pack size.'
    );
  return Math.round(raw);
}
export { normalized };
export const marks = ['sku', 'barcode', 'mpn', 'oem', 'aftermarket', 'casting', 'alias'];
export const receiptMatch = (item: InventoryItem, fields: Fields) =>
  matchNumber(
    item,
    marks.map((k) => fields[k])
  );
// Build once for a page of manifest or review rows. Keep carton markings
// searchable without promoting unconfirmed markings to catalog identities.
export function receiptIndex(catalog: InventoryItem[], lots: Lot[], aliases: Fields[] = []) {
  const index = new Map<string, Set<InventoryItem>>();
  const items = new Map(catalog.map((item) => [item.id, item]));
  const add = (item: InventoryItem, mark?: string | null) => {
    const key = normalized(mark);
    if (!key) return;
    const values = index.get(key) ?? new Set<InventoryItem>();
    values.add(item);
    index.set(key, values);
  };
  for (const item of catalog) {
    add(item, item.sku);
    add(item, item.external_id);
    for (const id of item.part_identifiers ?? []) add(item, id.norm_value);
    for (const ref of item.crossReferences ?? []) add(item, ref.number);
  }
  for (const lot of lots) {
    const item = lot.item && items.get(lot.item);
    if (item) for (const key of marks) add(item, lot.data[key]);
  }
  for (const alias of aliases) {
    const item = items.get(alias.item);
    if (item) for (const key of marks) add(item, alias[key]);
  }
  return (fields: Fields) => {
    const result = new Set<InventoryItem>();
    for (const mark of marks) for (const item of index.get(normalized(fields[mark])) ?? []) result.add(item);
    return [...result];
  };
}
export function matches(fields: Fields, catalog: InventoryItem[], lots: Lot[], aliases: Fields[] = []) {
  return receiptIndex(catalog, lots, aliases)(fields);
}
export function blankLine(source: string, bin: string): Fields {
  const id = crypto.randomUUID();
  return {
    id,
    source,
    tag: source + '-' + id.slice(0, 8).toUpperCase(),
    bin,
    pack: '1',
    measure: 'each',
    condition: 'untested',
    version: '0',
  };
}
export function editLine(l: Lot): Fields {
  return {
    ...l.data,
    source: l.container,
    bin: l.bin,
    tag: l.tag,
    id: l.id,
    version: String(l.version),
    item: l.item ?? '',
    expected: l.expected == null ? '' : String(l.expected),
    reason: '',
  };
}
export function receipt(fields: Fields): Payload {
  const { id, tag, source, bin, item, expected, reason, version, ...data } = fields;
  if (!source || !tag?.trim() || !bin || !units[data.measure])
    throw Error('Choose a source, tag, unit and bin.');
  const qty = count(data.quantity, data.pack, data.measure);
  if (data.serial?.trim() && !normalized(data.serial)) throw Error('Check the serial number.');
  if (data.serial?.trim() && qty != null && qty > 1) throw Error('Count a serialized unit individually.');
  return {
    id,
    tag: tag.trim().toUpperCase(),
    source,
    bin,
    item: item || null,
    reason: reason || '',
    version: Number(version),
    expected: count(expected, '1', 'each'),
    qty,
    unit: units[data.measure][0],
    data,
  };
}
export const dollars = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
export const expenses = ['fees', 'shipping', 'packing', 'labour'];
export const completeCosts = (d: Fields) =>
  expenses.every((k) => !!d[k]?.trim() && Number.isFinite(+d[k]) && +d[k] >= 0);
export function saleOptions(l: Lot, d: Fields = l.decision ?? {}) {
  const offers: { channel: string; net: number }[] = [];
  if (completeCosts(d) && Number(d.price) > 0)
    offers.push({ channel: d.channel || 'eBay', net: allocation(l, d).net });
  for (const [field, channel] of [
    ['comparisonLocal', 'Local pickup'],
    ['comparisonBundle', 'Bundle'],
  ]) {
    if (d[field]?.trim() && Number.isFinite(+d[field]) && channel !== d.channel)
      offers.push({ channel, net: Number(d[field]) });
  }
  return offers.sort((a, b) => b.net - a.net);
}
export function listingIdentity(l: Lot) {
  const d = l.decision ?? {};
  const brand = d.unbranded === 'true' ? 'Unbranded' : (d.listingBrand ?? l.data.manufacturer ?? '').trim();
  const mpn = (d.listingMpn ?? l.data.mpn ?? '').trim();
  return { brand, mpn, reason: mpn ? '' : (d.noMpnReason?.trim() ?? '') };
}

export function saleReadiness(l: Lot, photos: number) {
  const { brand, mpn, reason } = listingIdentity(l);
  return [
    l.label !== 'verified' && 'verify current stickers',
    !brand && 'enter a brand or confirm unbranded',
    !mpn && !reason && 'enter an MPN or explain why it does not apply',
    !photos && 'select a product photo',
    !l.data.dimensions?.trim() && 'add dimensions',
    !l.data.weight?.trim() && 'add weight',
    !l.decision?.test?.trim() && 'record an inspection',
    !completeCosts(l.decision ?? {}) && 'confirm selling costs',
  ].filter((s): s is string => !!s);
}
export function allocation(l: Lot, decision: Fields = l.decision ?? {}) {
  const n = (key: string) => Number(decision[key] || 0);
  const keep = n('keep') + n('planned') + n('spares');
  const sell = ['cancelled', 'returned'].includes(l.sale_status) ? 0 : n('sell');
  const scrap = n('scrap');
  const hold = (l.qty ?? 0) - keep - sell - scrap;
  const costs = expenses.reduce((total, k) => total + n(k), 0);
  const net = sell ? Math.round((n('price') - costs) * 100) / 100 : 0;
  return {
    keep,
    sell,
    hold,
    scrap,
    net,
    avoided: keep * n('replacement'),
    free: Math.max(0, (l.qty ?? 0) - keep - scrap - sell),
  };
}
export function stockNow(l: Lot) {
  const a = allocation(l);
  const positions = Object.values(l.positions).reduce((sum, n) => sum + n, 0);
  const returns = l.returns ?? [];
  const returned = returns.reduce((sum, r) => sum + r.qty, 0);
  const refund = returns.reduce((sum, r) => sum + Math.round(r.refund * 100), 0) / 100;
  const costs = returns.reduce((sum, r) => sum + Math.round(r.cost * 100), 0) / 100;
  return {
    available: l.available ?? 0,
    issued: Math.max(0, a.keep - positions),
    awaiting: l.awaitingLabels ?? 0,
    reserved: (l.reservation?.planned ?? 0) + (l.reservation?.spares ?? 0),
    forSale: ['reserved', 'listed'].includes(l.sale_status) ? a.sell : 0,
    toShip: ['sold', 'picked'].includes(l.sale_status) ? a.sell : 0,
    shipped: l.sale_status === 'shipped' ? a.sell - returned : 0,
    returned,
    refund,
    costs,
    actual: Math.round(((l.proceeds ?? 0) - refund - costs) * 100) / 100,
  };
}
export function summarize(lots: Lot[]) {
  const balances = new Map<
    string,
    { counted: number; keep: number; sell: number; hold: number; scrap: number } & ReturnType<typeof stockNow>
  >();
  let avoided = 0,
    net = 0,
    actual = 0,
    priced = 0,
    unknownCost = 0,
    unknownNet = 0,
    open = 0;
  for (const l of lots) {
    const a = allocation(l);
    const live = stockNow(l);
    const b = balances.get(l.unit) ?? {
      counted: 0,
      keep: 0,
      sell: 0,
      hold: 0,
      scrap: 0,
      available: 0,
      issued: 0,
      awaiting: 0,
      reserved: 0,
      forSale: 0,
      toShip: 0,
      shipped: 0,
      returned: 0,
      refund: 0,
      costs: 0,
      actual: 0,
    };
    for (const k of Object.keys(live) as (keyof typeof live)[]) b[k] += live[k];
    b.counted += l.qty ?? 0;
    for (const k of ['keep', 'sell', 'hold', 'scrap'] as const) b[k] += a[k];
    balances.set(l.unit, b);
    avoided += a.avoided;
    if (a.sell && l.proceeds == null && !completeCosts(l.decision ?? {})) unknownNet++;
    else if (l.proceeds == null) net += a.net;
    else actual += live.actual;
    if (a.keep && !l.decision?.replacement) unknownCost++;
    else if (a.keep) priced++;
    if (!l.approved_at) open++;
  }
  return { balances, avoided, net, actual, priced, unknownCost, unknownNet, open };
}

export const transitions: Record<string, string[]> = {
  reserved: ['listed', 'cancelled'],
  listed: ['sold', 'cancelled'],
  sold: ['picked', 'cancelled'],
  picked: ['shipped', 'cancelled'],
  shipped: [],
};
export const conditionReady = (v: string) => ['sealed', 'opened', 'serviceable'].includes(v);
export function validation(l: Lot, d: Fields) {
  const a = allocation(l, d);
  if (l.qty == null || (l.label !== 'verified' && !(l.label === 'pending' && d.finalLabels === 'true')))
    return 'Count the lot and verify its label first.';
  if (
    ['keep', 'planned', 'spares', 'sell', 'scrap'].some(
      (k) => !Number.isSafeInteger(Number(d[k] || 0)) || Number(d[k] || 0) < 0
    ) ||
    a.hold < 0
  )
    return 'Use whole stock units and allocate no more than counted.';
  if (
    ['cost', 'replacement', 'price', 'floor', 'fees', 'shipping', 'packing', 'labour'].some(
      (k) => d[k] && (!Number.isFinite(Number(d[k])) || Number(d[k]) < 0)
    )
  )
    return 'Enter nonnegative prices and expenses.';
  if (!d.reason?.trim()) return 'Record the decision and next action.';
  if (l.expected != null && l.expected !== l.qty && d.variance !== 'true') return 'Review the variance.';
  if (
    (a.keep || a.sell) &&
    (!conditionReady(l.data.condition) || !d.test?.trim() || (!l.item && !l.data.sku?.trim()))
  )
    return 'Identify and inspect usable stock. Hold anything unverified.';
  if (a.keep && (!d.fit?.trim() || (!l.item && (d.create !== 'true' || !l.data.name?.trim()))))
    return 'Confirm shop demand and the catalog destination.';
  if (a.keep && l.item && l.stock_version !== l.balance_version && d.rechecked !== 'true')
    return 'Reconcile intervening stock movements.';
  if (
    a.sell &&
    (!d.comparison?.trim() || !d.asof || !(Number(d.price) > 0) || Number(d.price) < Number(d.floor || 0))
  )
    return 'Enter a dated comparable and price at or above the floor.';
  if (a.keep && d.fitConfirmed !== 'true') return 'Confirm fit or general shop use before approval.';
  if (Number(d.planned) > 0 && !d.workOrder) return 'Choose the open work order for planned parts.';
  if (a.sell && !completeCosts(d))
    return 'Complete fees, shipping, packing and labor. Enter 0 for confirmed no cost.';
  if (a.sell && a.net <= 0 && d.loss !== 'true') return 'Review the projected loss before approval.';
  return '';
}
export function variance(l: Lot) {
  if (l.qty === null) return 'Uncounted';
  if (l.expected == null) return 'Unplanned';
  return l.qty === l.expected
    ? 'Matched'
    : l.qty > l.expected
      ? 'Over ' + (l.qty - l.expected)
      : 'Short ' + (l.expected - l.qty);
}
export function includesLot(l: Lot, value: string) {
  if (!value) return true;
  const term = value.trim().toLowerCase();
  return [l.tag, l.bin, l.container, l.id, ...Object.keys(l.positions), ...Object.values(l.data)].some(
    (s) =>
      s.toLowerCase().includes(term) || Boolean(normalized(term) && normalized(s).includes(normalized(term)))
  );
}
