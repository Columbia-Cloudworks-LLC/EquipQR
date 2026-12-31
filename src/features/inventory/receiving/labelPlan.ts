import type { Lot, Destination } from './model';
import { tagPath } from './printing';

export const groupLabel = (d: Destination) => d.purpose + ' / ' + d.bin;
export const allDestinations = (l: Lot): Destination[] =>
  l.destinations ?? [{ bin: l.bin, purpose: 'HOLD', qty: l.qty }];
const issued = (l: Lot, g: Destination) =>
  l.label === 'pending' ? (l.stickers?.filter((s) => s.bin === g.bin && s.purpose === g.purpose) ?? []) : [];

export const destinations = (l: Lot, scope = 'All'): Destination[] =>
  allDestinations(l).filter((g) => {
    const copies = issued(l, g);
    if (copies.length >= (copies[0]?.needed ?? 1)) return false;
    return (
      scope === 'All' ||
      (scope === 'Final' && g.purpose !== 'HOLD') ||
      (scope === 'Hold' && g.purpose === 'HOLD') ||
      scope === groupLabel(g)
    );
  });
export function prepareLabels(l: Lot, mode: string, repeats: number, scope = 'All') {
  const groups = destinations(l, scope);
  const packs = Number(l.data.quantity);
  const size = mode === 'piece' ? 1 : mode === 'pack' ? (l.qty ?? 0) / packs : null;
  const invalid = (issue: string) => ({ issue, count: 0, groups: [] });
  if (!groups.length) return invalid('No remaining units in this selection');
  if (mode === 'lot' && repeats > 999) return invalid('Choose 1 to 999 copies of a lot label');
  if (mode === 'piece' && l.unit !== 'ea') return invalid('Measured stock needs a lot label');
  if (
    mode === 'pack' &&
    (!Number.isInteger(packs) || packs < 1 || !Number.isInteger(size) || !size || size < 1)
  )
    return invalid('No whole packs. Choose lot or piece labels');
  const parts = groups.map((g) => {
    const already = issued(l, g);
    const needed = size === null ? repeats : (g.qty ?? 0) / size;
    return {
      ...g,
      destination: g,
      needed,
      offset: already.length,
      count: needed - already.length,
      resume: already[0],
      qty: size ?? g.qty,
    };
  });
  for (const g of parts) {
    if (g.resume && (g.resume.mode !== mode || g.resume.needed !== g.needed))
      return invalid('Resume per ' + g.resume.mode + ' labels (' + g.resume.needed + ' total)');
    if (!Number.isInteger(g.count) || g.count <= 0)
      return invalid(
        mode === 'pack' ? 'Split pack. Use lot or piece labels' : 'Choose a positive whole quantity'
      );
  }
  return { issue: '', count: parts.reduce((n, g) => n + g.count, 0), groups: parts };
}

type Plan = ReturnType<typeof prepareLabels>;
type LabelRun = { l: Lot; plan: Plan };

// A range advances both the lot version and the QR sequence only after the
// previous PDF commits. An interrupted run resumes from persisted stickers.
export function printRanges({ l, plan }: LabelRun) {
  const runs: (LabelRun & { last: boolean })[] = [];
  let start = 0;
  // Keep the number of generated PDFs in a single download bounded.
  while (start < plan.count && runs.length < 5) {
    let count = Math.min(1000, plan.count - start);
    let skip = start,
      space = count;
    const groups = plan.groups.flatMap((g) => {
      if (skip >= g.count) {
        skip -= g.count;
        return [];
      }
      if (!space) return [];
      const take = Math.min(space, g.count - skip);
      const next = { ...g, count: take, offset: g.offset + skip };
      // Resuming a previous reprint must not also replace an untouched
      // destination in that same command.
      if (skip > 0 && l.label !== 'pending') {
        count -= space - take;
        space = take;
      }
      skip = 0;
      space -= take;
      return [next];
    });
    runs.push({
      l: { ...l, copies: l.copies + start, version: l.version + runs.length },
      plan: { issue: '', groups, count },
      last: start + count === plan.count,
    });
    start += count;
  }
  return runs;
}

function stickerLines(l: Lot, mode: string, g: Destination, number: number, needed: number) {
  const kind = mode === 'pack' ? 'Pack' : mode === 'piece' ? 'Piece' : 'Label';
  return [
    l.tag,
    l.data.sku || l.data.mpn || 'Provisional',
    l.data.name || 'Unknown',
    kind + ' ' + number + ' of ' + needed + ' / ' + (g.qty ?? '?') + ' ' + l.unit,
    groupLabel(g),
    l.data.serial ? 'SN ' + l.data.serial : l.data.condition,
    'Container ' + l.container,
  ];
}

export function replacementTags(job: string, l: Lot, first: number, last: number) {
  const stickers = l.stickers ?? [];
  if (
    !Number.isInteger(first) ||
    !Number.isInteger(last) ||
    first < 1 ||
    last < first ||
    last > stickers.length ||
    last - first >= 1000
  )
    throw Error('Choose 1 to 1,000 current sticker positions.');
  const seen = new Map<string, number>();
  return stickers.slice(0, last).flatMap((s, i) => {
    const key = groupLabel(s);
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return i + 1 < first
      ? []
      : [
          {
            copies: 1,
            url: tagPath(job, l.id, l.copies + i + 2 - first),
            lines: stickerLines(l, s.mode ?? 'lot', s, n, s.needed ?? 1),
          },
        ];
  });
}

export function printTags(job: string, l: Lot, mode: string, plan: ReturnType<typeof prepareLabels>) {
  if (plan.issue) throw Error(plan.issue);
  let index = 0;
  return plan.groups.flatMap((g) =>
    Array.from({ length: g.count }, (_, i) => {
      index++;
      return {
        copies: 1,
        url: tagPath(job, l.id, l.copies + index),
        lines: stickerLines(l, mode, g, g.offset + i + 1, g.needed),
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
