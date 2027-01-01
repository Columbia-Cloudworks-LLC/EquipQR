import { conflictingLot } from './claims';
import { SharedSku } from './Identity';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Check, Field, grid, panel, row } from './Controls';
import {
  conditionReady,
  receiptIndex,
  normalized,
  receiptMatch,
  variance,
  type Lot,
  type Work,
} from './model';
import { runBatch } from './client';

export function reviewGroup(l: Lot, w: Work, repeated: Set<string>, lookup: ReturnType<typeof receiptIndex>) {
  // A verified label or posted lot can still conflict with another receipt.
  if (conflictingLot(w.data, l.data, l)) return 'Conflicting tag';
  if (l.approved_at || w.job.closed.includes(l.container)) return 'Posted';
  if (l.proposal) return 'Proposal';
  if (l.qty == null || l.qty === 0 || (l.expected != null && l.expected !== l.qty)) return 'Check count';
  if (!conditionReady(l.data.condition) || l.data.defects?.trim() || l.data.expiry || l.data.serial)
    return 'Inspect separately';
  if (l.label !== 'pending' && l.label !== 'verified') return 'Check labels';
  const candidates = lookup(l.data);
  if (candidates.some((i) => receiptMatch(i, l.data).alternate)) return 'Possible substitute';
  if (l.item) {
    if (l.stock_version !== l.balance_version) return 'Stock changed';
    if (candidates.length === 1 && candidates[0].id === l.item && receiptMatch(candidates[0], l.data).direct)
      return 'Exact matches';
    return 'Check identity';
  }
  if (candidates.length || repeated.has(normalized(l.data.sku))) return 'Check identity';
  return normalized(l.data.sku) && l.data.name?.trim() ? 'New parts' : 'Unidentified';
}

export function BulkReview({ w, choose }: { w: Work; choose: (id: string) => void }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [filter, setFilter] = useState('All');
  const [source, setSource] = useState('All');
  const [destination, setDestination] = useState('');
  const [reason, setReason] = useState('');
  const [test, setTest] = useState('');
  const [fit, setFit] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [result, setResult] = useState('');
  const rows = useMemo(() => {
    const lookup = receiptIndex(w.catalog, w.data.lots, w.data.aliases);
    const seen = new Set<string>();
    const repeated = new Set<string>();
    for (const l of w.data.lots) {
      const sku = normalized(l.data.sku);
      if (sku && seen.has(sku)) repeated.add(sku);
      seen.add(sku);
    }
    return w.data.lots
      .map((l) => ({ l, group: reviewGroup(l, w, repeated, lookup) }))
      .filter((r) => r.group !== 'Posted' && (source === 'All' || r.l.container === source));
  }, [w, source]);
  const visible = rows.filter((r) => filter === 'All' || r.group === filter);
  const eligible = visible.filter((r) => ['Exact matches', 'New parts'].includes(r.group));
  const individualCount = visible.length - eligible.length;
  const picked = eligible.filter((r) => selected.includes(r.l.id + ':' + r.l.version));
  const totals = new Map<string, number>();
  for (const { l } of picked) totals.set(l.unit, (totals.get(l.unit) ?? 0) + (l.qty ?? 0));
  const reset = (keys: string[] = []) => {
    setSelected(keys);
    setConfirmed(false);
  };
  const submit = async () => {
    setResult('');
    setErrors([]);
    try {
      const failures = await runBatch(
        w.org,
        w.job.id,
        picked.map(({ l }) => ({
          tag: l.tag,
          item: l.item,
          action: 'approve',
          params: {
            id: l.id,
            version: l.version,
            decision: {
              reason,
              test,
              fit,
              fitConfirmed: 'true',
              finalLabels: 'true',
              create: String(!l.item),
              keep: String(l.qty),
              destination: destination || l.bin,
            },
          },
        }))
      );
      setErrors(failures);
      setResult(picked.length - failures.length + ' approved · verify final labels before picking.');
      reset();
      setFilter('All');
    } finally {
      await w.refresh();
    }
  };
  return (
    <section className={panel}>
      <h2 className="font-semibold">Review by exception</h2>
      <SharedSku w={w} />
      <p className="text-sm">
        Only inspected, uniquely identified stock can be approved together. Check other lots individually.
        Sale and reservation decisions stay separate.
      </p>
      <div className={grid}>
        <Field
          label="Container filter"
          options={['All', ...w.job.containers]}
          value={source}
          onChange={(s) => {
            setSource(s);
            setFilter('All');
            reset();
          }}
        />
        <Field
          label="Review group"
          options={['All', ...new Set(rows.map((r) => r.group))]}
          value={filter}
          onChange={(s) => {
            setFilter(s);
            reset();
          }}
        />
      </div>
      <div className={row}>
        <Button
          variant="outline"
          disabled={w.busy || !eligible.length}
          onClick={() => reset(eligible.map(({ l }) => l.id + ':' + l.version))}
        >
          Select {eligible.length} eligible
        </Button>
        <Button variant="ghost" onClick={() => reset()}>
          Clear
        </Button>
        <span className="text-sm">
          {individualCount} {individualCount === 1 ? 'needs' : 'need'} individual review
        </span>
      </div>
      <div className="max-h-72 divide-y overflow-auto">
        {visible.map(({ l, group }) => {
          const key = l.id + ':' + l.version;
          return (
            <div key={key} className={row + ' py-2 text-sm'}>
              <input
                type="checkbox"
                aria-label={'Approve ' + l.tag}
                disabled={!eligible.some((r) => r.l.id === l.id)}
                checked={selected.includes(key)}
                onChange={(e) =>
                  reset(e.target.checked ? [...selected, key] : selected.filter((k) => k !== key))
                }
              />
              <button className="min-w-0 flex-1 break-words text-left underline" onClick={() => choose(l.id)}>
                {l.container} · {l.tag} · {l.data.sku || l.data.barcode} · {l.data.name || 'Unknown'}
              </button>
              <span>
                {l.qty ?? '?'} {l.unit} · {l.data.condition} · {variance(l)} · {destination || l.bin}
              </span>
              <strong>{group}</strong>
            </div>
          );
        })}
      </div>
      {!!picked.length && (
        <>
          <div className={grid}>
            <Field
              label="Shop bin (blank keeps current bins)"
              options={['', ...w.data.bins]}
              value={destination}
              onChange={(s) => {
                setDestination(s);
                setConfirmed(false);
              }}
            />
            <Field label="Inspection result" value={test} onChange={setTest} />
            <Field label="Equipment fit or general use" value={fit} onChange={setFit} />
            <Field label="Reason for keeping" value={reason} onChange={setReason} />
          </div>
          <p>
            {picked.length} lots · {[...totals].map(([unit, n]) => n + ' ' + unit).join(' + ')} to shop ·{' '}
            {picked.filter((r) => !r.l.item).length} new SKUs · no sales
          </p>
          <Check
            label="I checked every selected part, unit, destination and fit. Create the listed new SKUs and hold stock until label verification."
            checked={confirmed}
            onChange={setConfirmed}
          />
          <Button
            disabled={w.busy || !w.online || !confirmed || !test.trim() || !reason.trim() || !fit.trim()}
            onClick={() => void w.run(submit)}
          >
            Approve {picked.length} lots for shop
          </Button>
        </>
      )}
      <p role="status">{result}</p>
      {errors.map((e) => (
        <p role="alert" key={e}>
          {e}
        </p>
      ))}
    </section>
  );
}
