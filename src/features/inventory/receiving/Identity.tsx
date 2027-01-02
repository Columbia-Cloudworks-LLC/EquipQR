import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { getAlternatesForPartNumber } from '../services/partAlternatesService';
import { marks, matches, normalized, receiptMatch, type Lot, type Work } from './model';
import { input, row } from './Controls';

export function identityIssues(w: Work, l: Lot) {
  return matches(l.data, w.catalog, w.data.lots, w.data.aliases).filter((i) => {
    const evidence = receiptMatch(i, l.data);
    return !!evidence.alternate || (evidence.direct && i.id !== l.item);
  });
}

export function Markings({ w, l }: { w: Work; l: Lot }) {
  const issues = identityIssues(w, l);
  const numbers = [
    ...new Set(
      marks
        .map((k) => l.data[k])
        .filter((n) => n && issues.some((i) => i.crossReferences?.some((r) => r.number === normalized(n))))
    ),
  ];
  const result = useQuery({
    queryKey: ['receipt-alternates', w.org, numbers],
    enabled: !!numbers.length && w.online,
    queryFn: async () => (await Promise.all(numbers.map((n) => getAlternatesForPartNumber(w.org, n)))).flat(),
  });
  if (!issues.length) return null;
  const groups = new Map(
    (result.data ?? []).filter((r) => r.group_id && r.is_matching_input).map((r) => [r.group_id, r])
  );
  return (
    <div className="rounded-md border p-3 text-sm space-y-1">
      <strong>Check physical markings before release</strong>
      <p>
        {marks
          .filter((k) => l.data[k])
          .map((k) => k + ' ' + l.data[k])
          .join(' · ')}
      </p>
      {issues.map((i) => (
        <p key={i.id}>
          {i.name} · {i.sku} · {receiptMatch(i, l.data).label}
        </p>
      ))}
      {result.isError && <p role="alert">Group notes unavailable. Verify fit independently.</p>}
      {[...groups].map(([id, r]) => (
        <p key={id}>
          <a
            className="underline"
            target="_blank"
            rel="noreferrer"
            href={'/dashboard/alternate-groups/' + id}
          >
            {r.group_name} ↗
          </a>
          {' · '}
          {r.group_verified ? 'Verified substitute' : 'Unverified · confirm application'} · {r.group_notes}
        </p>
      ))}
      {!l.approved_at && (
        <a
          className="underline"
          href={'/dashboard/inventory/receiving?job=' + w.job.id + '&view=Count&lot=' + l.id}
        >
          Review catalog link in Count
        </a>
      )}
      <p>Keep uncertain parts on hold. Substitutes retain their own identity.</p>
    </div>
  );
}

export function SharedSku({ w }: { w: Work }) {
  const groups = new Map<string, Lot[]>();
  for (const lot of w.data.lots) {
    const sku = normalized(lot.data.sku);
    if (
      sku &&
      !lot.item &&
      !lot.approved_at &&
      !lot.proposal &&
      !lot.data.serial?.trim() &&
      !w.job.closed.includes(lot.container)
    ) {
      const list = groups.get(sku) ?? [];
      list.push(lot);
      groups.set(sku, list);
    }
  }
  return (
    <>
      {[...groups]
        .filter(([, group]) => group.length > 1)
        .map(([sku, group]) => (
          <LinkLots key={group.map((l) => l.id + ':' + l.version).join('/')} w={w} lots={group} sku={sku} />
        ))}
    </>
  );
}
function LinkLots({ w, lots, sku }: { w: Work; lots: Lot[]; sku: string }) {
  const [choice, setChoice] = useState('');
  const existing = w.catalog.filter((i) => normalized(i.sku) === sku);
  const first = lots[0].data;
  const different = lots.some((l) => l.unit !== lots[0].unit);
  return (
    <details className="rounded-md border p-3">
      <summary className="cursor-pointer">
        Review shared SKU {first.sku} · {lots.length} lots
      </summary>
      <p className="text-sm">
        Confirm these are the same part. This links the records without posting stock or merging lots.
      </p>
      <ul className="max-h-44 overflow-auto text-sm">
        {lots.map((l) => (
          <li key={l.id}>
            {l.container} · {l.tag} · {l.bin} · {l.data.name} · {l.qty ?? 'Uncounted'} {l.unit} ·{' '}
            {l.data.condition} · {l.data.barcode}
          </li>
        ))}
      </ul>
      <div className={row}>
        <select
          className={input + ' sm:max-w-sm'}
          aria-label={'Catalog record for ' + first.sku}
          value={choice}
          onChange={(e) => setChoice(e.target.value)}
        >
          <option value="">Choose a catalog record…</option>
          {existing.map((i) => (
            <option value={i.id} key={i.id}>
              {i.name} · {i.sku}
            </option>
          ))}
          {!existing.length && first.name?.trim() && <option value="new">Create once · {first.name}</option>}
        </select>
        <Button
          disabled={!choice || different || !w.online || w.busy}
          onClick={() =>
            void w.send('identify', {
              sku: first.sku,
              name: first.name ?? '',
              item: choice === 'new' ? null : choice,
              versions: Object.fromEntries(lots.map((l) => [l.id, String(l.version)])),
            })
          }
        >
          Confirm identity for {lots.length} lots
        </Button>
        {different && <p>Reconcile stock units first.</p>}
      </div>
    </details>
  );
}
