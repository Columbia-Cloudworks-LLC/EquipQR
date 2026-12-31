import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { useDebounced } from '@/hooks/useDebounced';
import { command } from './client';
import { destination, normalized } from './model';

const matches = z.array(
  z.object({
    id: z.string(),
    job: z.string(),
    title: z.string(),
    container: z.string(),
    tag: z.string(),
    bin: z.string(),
    sku: z.string().nullish(),
    name: z.string().nullish(),
    qty: z.number().nullable(),
    unit: z.string(),
    planned: z.number().optional(),
    spares: z.number().optional(),
    label: z.string().optional(),
    restricted: z.boolean().optional(),
    destinations: z.array(destination).optional(),
    sale: z.number(),
    sale_status: z.string(),
    shop: z.number(),
    scrap: z.number(),
  })
);

export function useReceiptMatches(org: string | undefined, value: string, item?: string) {
  const key = value.split('\n').map(normalized).filter(Boolean).join('\n');
  const number = useDebounced(key, 250);
  const query = useQuery({
    queryKey: ['receipt-matches', org, number, item],
    enabled: !!org && (!!number || !!item) && number === key,
    retry: false,
    queryFn: async () =>
      matches.parse(
        await command(org ?? '', '', 'find', { numbers: number.split('\n'), item: item ?? null })
      ),
  });
  return { ...query, data: number === key ? query.data : undefined };
}

export function ReceiptMatches({
  result,
  opening = false,
  heldOnly = false,
}: {
  result: ReturnType<typeof useReceiptMatches>;
  opening?: boolean;
  heldOnly?: boolean;
}) {
  if (result.isError)
    return <p role="alert">Receipt search unavailable. Check Receiving before changing stock.</p>;
  const hits = heldOnly
    ? result.data?.filter((l) => l.qty == null || l.qty > l.shop + l.sale + l.scrap)
    : result.data;
  if (!hits?.length) return null;
  const first = hits[0];
  return (
    <aside className="space-y-2 rounded-md border p-3 text-sm" aria-label="Matching receipt lots">
      <strong>
        {hits.length} {heldOnly ? 'unresolved marking' : 'matching receipt'}{' '}
        {hits.length === 1 ? 'lot' : 'lots'} · counted separately from available stock
      </strong>
      {opening && (
        <p>
          Open the matching lot or start this catalog record at zero. For a separate delivery,{' '}
          <a
            className="underline"
            href={'/dashboard/inventory/receiving?new=1&sku=' + encodeURIComponent(first.sku ?? '')}
            target="_blank"
            rel="noreferrer"
          >
            record a new receipt and its source
          </a>
          .
        </p>
      )}
      <div className="max-h-44 space-y-2 overflow-auto">
        {hits.map((l) => (
          <a
            className="block underline"
            key={l.id}
            target="_blank"
            rel="noreferrer"
            href={'/dashboard/inventory/receiving?job=' + l.job + '&view=Decisions&lot=' + l.id}
          >
            {l.title} · {l.container} / {l.tag} · {l.sku || l.name} · Intake {l.bin} ·{' '}
            {l.qty == null
              ? 'Uncounted'
              : [
                  l.shop && l.shop + ' shop',
                  l.sale && l.sale + ' sale (' + l.sale_status + ')',
                  l.scrap && l.scrap + ' scrap',
                  l.qty - l.shop - l.sale - l.scrap && l.qty - l.shop - l.sale - l.scrap + ' hold',
                  l.qty === 0 && '0 counted',
                ]
                  .filter(Boolean)
                  .join(' · ') +
                ' ' +
                l.unit}
            {!!l.planned && <span className="block">{l.planned} reserved for work orders</span>}
            {!!l.spares && <span className="block">{l.spares} reserved as spares</span>}
            {!!l.shop && l.label && l.label !== 'verified' && (
              <span className="block">Awaiting placement</span>
            )}
            {l.destinations?.map((d) => (
              <span key={d.purpose + d.bin} className="block">
                {d.purpose} · {d.bin} × {d.qty ?? 'uncounted'}
              </span>
            ))}
          </a>
        ))}
      </div>
    </aside>
  );
}
