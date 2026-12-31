import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { command } from './client';
import { Field, input, row } from './Controls';
import type { PickSource } from './model';

const stock = z.object({
  unit: z.string().nullable(),
  bins: z.array(z.string()),
  sources: z.array(
    z.object({
      lot: z.string().nullable(),
      job: z.string().nullish(),
      copies: z.array(z.number()).optional(),
      title: z.string().nullish(),
      tag: z.string(),
      bin: z.string(),
      free: z.number(),
    })
  ),
});
export type Stock = z.infer<typeof stock>;
const key = (s: Stock['sources'][number]) => JSON.stringify([s.lot, s.bin]);

export async function loadPickSources(org: string, item: string, work = false) {
  return stock.parse(await command(org, '', work ? 'work_sources' : 'pick_sources', { item }));
}
export function usePickSources(org?: string, item?: string, work = false) {
  return useQuery({
    queryKey: ['pick-sources', org, item, work],
    enabled: !!org && !!item,
    retry: false,
    queryFn: () => loadPickSources(org ?? '', item ?? '', work),
  });
}

type Source = Stock['sources'][number];
type Selection = Record<string, { value: string; copy?: number }>;

function stickerMatch(value: string, sources: Source[]) {
  if (!/^(https?:|\/dashboard\/)/i.test(value)) return undefined;
  try {
    const url = new URL(value, window.location.origin);
    const q = url.searchParams;
    const copy = Number(q.get('copy'));
    if (
      url.origin !== window.location.origin ||
      url.pathname !== '/dashboard/inventory/receiving' ||
      q.get('view') !== 'Labels' ||
      !q.get('lot') ||
      !q.get('job') ||
      !Number.isSafeInteger(copy) ||
      copy < 1
    )
      return null;
    const source = sources.find(
      (s) => s.job === q.get('job') && s.lot === q.get('lot') && s.copies?.includes(copy)
    );
    return source ? { source, copy } : null;
  } catch {
    return null;
  }
}

export function useSourcePick(data?: Stock, quick = false) {
  const [draft, setDraft] = useState<Selection>({});
  const [filter, setFilter] = useState('');
  const sources = data?.sources ?? [];
  const quantities: Selection =
    quick && sources.length === 1 && Object.keys(draft).length === 0
      ? { [key(sources[0])]: { value: '1' } }
      : draft;
  const term = filter.trim();
  const scan = stickerMatch(term, sources);
  const visible = sources.filter((s) =>
    scan !== undefined
      ? scan?.source === s
      : !term || [s.tag, s.bin].some((t) => t.toLowerCase().includes(term.toLowerCase()))
  );
  const invalid =
    scan === null ||
    Object.entries(quantities).some(([id, { value, copy }]) => {
      const s = sources.find((source) => key(source) === id);
      const n = Number(value);
      return (
        !Number.isSafeInteger(n) ||
        n < 0 ||
        (n > 0 && (!s || n > s.free || (copy != null && !s.copies?.includes(copy))))
      );
    });
  const selected = sources.flatMap((s) => {
    const entry = quantities[key(s)];
    const qty = Number(entry?.value);
    return qty > 0 ? [{ ...s, qty, copy: entry.copy }] : [];
  });
  const lines: PickSource[] = selected.map(({ lot, bin, qty, copy }) => ({
    lot,
    bin,
    qty,
    ...(copy ? { copy } : {}),
  }));
  const change = (s: Source, value: string, copy = quantities[key(s)]?.copy) =>
    setDraft({ ...quantities, [key(s)]: { value, copy } });
  function search(value: string) {
    setFilter(value);
    const match = stickerMatch(value.trim(), sources);
    if (match)
      change(
        match.source,
        Number(quantities[key(match.source)]?.value) > 0 ? quantities[key(match.source)].value : '1',
        match.copy
      );
  }
  function clear() {
    setFilter('');
    setDraft(Object.fromEntries(sources.map((s) => [key(s), { value: '' }])));
  }
  return {
    unit: data?.unit,
    filter,
    search,
    visible,
    invalid,
    quantities,
    selected,
    lines,
    change,
    clear,
    scan,
    total: lines.reduce((n, s) => n + s.qty, 0),
  };
}

export function SourcePicker({
  pick,
  quick = false,
}: {
  pick: ReturnType<typeof useSourcePick>;
  quick?: boolean;
}) {
  const { filter, search, visible, invalid, quantities, selected, change, clear, scan } = pick;
  return (
    <div className="space-y-2 text-sm">
      <p>Choose the bin and lot you took stock from. Reserved and unverified units are excluded.</p>
      <Field
        label="Filter by bin or lot tag"
        placeholder="Scan a shop sticker or enter a bin or tag"
        value={filter}
        onChange={search}
      />
      <div className="max-h-48 overflow-auto">
        {visible.map((s) => (
          <div key={key(s)} className="flex items-center justify-between gap-2 border-b py-2">
            <span className="min-w-0 break-words">
              {s.bin} · {s.tag}
              {s.title && <span className="block text-xs">{s.title}</span>}
              <span className="block text-muted-foreground">
                {s.free} {pick.unit} available
              </span>
            </span>
            {quick && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-label={'Choose one from ' + s.bin + ' · ' + s.tag}
                onClick={() => change(s, '1')}
              >
                Use 1
              </Button>
            )}
            <input
              type="number"
              min={0}
              max={s.free}
              placeholder="0"
              className={input + ' max-w-20'}
              aria-label={'Take from ' + s.bin + ' · ' + s.tag}
              value={quantities[key(s)]?.value ?? ''}
              onChange={(e) => change(s, e.target.value)}
            />
          </div>
        ))}
      </div>
      {scan === null ? (
        <p role="alert">
          Sticker replaced, unverified or for a different source. Scan a current shop sticker.
        </p>
      ) : (
        !visible.length && <p>{filter ? 'No matching source.' : 'No stock available to pick.'}</p>
      )}
      {invalid && scan !== null && (
        <p role="alert">Check the quantity at each source. Clear the pick if stock changed.</p>
      )}
      {(selected.length > 0 || invalid) && (
        <div className={row}>
          <p aria-live="polite">{selected.map((s) => s.bin + ' / ' + s.tag + ' × ' + s.qty).join(' · ')}</p>
          <Button type="button" variant="link" onClick={clear}>
            Clear pick
          </Button>
        </div>
      )}
    </div>
  );
}
