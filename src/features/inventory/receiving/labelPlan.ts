import type { Lot, Destination } from './model';
import { tagPath } from './printing';

export const destinations = (l: Lot): Destination[] =>
  (l.destinations ?? [{ bin: l.bin, purpose: 'HOLD', qty: l.qty }]).filter(
    (g) =>
      l.label !== 'pending' ||
      !l.stickers?.some((s) => s.bin === g.bin && s.purpose === g.purpose && s.state === 'verified')
  );
export function prepareLabels(l: Lot, mode: string, repeats: number) {
  const groups = destinations(l);
  const packs = Number(l.data.quantity);
  const size = mode === 'piece' ? 1 : mode === 'pack' ? (l.qty ?? 0) / packs : null;
  if (!groups.length) return { issue: 'No remaining units', count: 0, groups: [] };
  if (mode === 'piece' && l.unit !== 'ea')
    return { issue: 'Measured stock needs a lot label', count: 0, groups: [] };
  if (
    mode === 'pack' &&
    (!Number.isInteger(packs) || packs < 1 || !Number.isInteger(size) || !size || size < 1)
  )
    return { issue: 'No whole packs. Choose lot or piece labels', count: 0, groups: [] };
  const parts = groups.map((g) => ({
    ...g,
    count: size === null ? repeats : (g.qty ?? 0) / size,
    qty: size ?? g.qty,
  }));
  if (parts.some((g) => !Number.isInteger(g.count) || g.count <= 0))
    return {
      issue: mode === 'pack' ? 'Split pack. Use lot or piece labels' : 'Choose a positive whole quantity',
      count: 0,
      groups: [],
    };
  const count = parts.reduce((n, g) => n + g.count, 0);
  return { issue: count > 999 ? 'Maximum 999 labels per lot' : '', count, groups: parts };
}

export function printTags(job: string, l: Lot, mode: string, plan: ReturnType<typeof prepareLabels>) {
  if (plan.issue) throw Error(plan.issue);
  let index = 0;
  return plan.groups.flatMap((g) =>
    Array.from({ length: g.count }, () => {
      index++;
      return {
        copies: 1,
        url: tagPath(job, l.id, l.copies + index),
        lines: [
          l.tag,
          l.data.sku || l.data.mpn || 'Provisional',
          l.data.name || 'Unknown',
          (mode === 'pack' ? 'Pack' : mode === 'piece' ? 'Piece' : 'Label') +
            ' ' +
            index +
            ' of ' +
            plan.count +
            ' / ' +
            (g.qty ?? '?') +
            ' ' +
            l.unit,
          g.purpose + ' / ' + g.bin,
          (l.data.serial || l.data.condition) + ' / ' + l.container,
        ],
      };
    })
  );
}

export function printBatches<T extends { plan: { count: number } }>(lots: T[]) {
  const batches: T[][] = [];
  let size = 0;
  for (const lot of lots) {
    if (!batches.length || batches[batches.length - 1].length >= 250 || size + lot.plan.count > 1000) {
      batches.push([]);
      size = 0;
    }
    batches[batches.length - 1].push(lot);
    size += lot.plan.count;
  }
  return batches;
}
export const holdLabel = (l: Lot) => !l.approved_at || destinations(l).every((g) => g.purpose === 'HOLD');
