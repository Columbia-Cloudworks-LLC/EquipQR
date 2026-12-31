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
    barcode: z.string().nullish(),
    direct: z.boolean().optional(),
    related: z.boolean().optional(),
    name: z.string().nullish(),
    qty: z.number().nullable(),
    unit: z.string(),
    planned: z.number().optional(),
    spares: z.number().optional(),
    label: z.string().optional(),
    restricted: z.boolean().optional(),
    destinations: z.array(destination).optional(),
    trace: z.string().nullish(),
    serial: z.string().nullish(),
    holdReason: z.string().optional(),
    awaiting: z.boolean().optional(),
    returned: z.number().optional(),
    sale: z.number(),
    sale_status: z.string(),
    shop: z.number(),
    scrap: z.number(),
  })
);

export function useReceiptMatches(org: string | undefined, value: string, item?: string, trace = false) {
  const key = value.split('\n').map(normalized).filter(Boolean).join('\n');
  const number = useDebounced(key, 250);
  const query = useQuery({
    queryKey: ['receipt-matches', org, number, item, trace],
    enabled: !!org && (!!number || !!item) && number === key,
    retry: false,
    queryFn: async () =>
      matches.parse(
        await command(org ?? '', '', 'find', {
          numbers: number.split('\n'),
          item: item ?? null,
          ...(trace ? { trace: number } : {}),
        })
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
    return <p role="alert">Receipt search unavailable. <a href="/dashboard/inventory/receiving" className="underline">Check Receiving</a> before changing stock.</p>;
  const direct = result.data?.filter((l) => l.direct !== false) ?? [];
  const holds = (result.data ?? []).filter(
    (l) => (heldOnly || l.related) && (l.qty == null || l.qty > l.shop + l.sale + l.scrap)
  );
  if (heldOnly) return <HitList hits={holds} heldOnly />;
  return (
    <>
      {holds.length > 0 && (
        <details className="rounded-md border p-3 text-sm">
          <summary className="cursor-pointer font-semibold">
            Part Alternates · {holds.length} related holds
          </summary>
          <p className="my-2">
            Check fit and condition before substituting. Direct receipt matches may also appear here.
          </p>
          <HitList hits={holds} heldOnly />
        </details>
      )}
      <HitList hits={direct} opening={opening} />
    </>
  );
}

function HitList({
  hits,
  heldOnly,
  opening,
}: {
  hits: z.infer<typeof matches>;
  heldOnly?: boolean;
  opening?: boolean;
}) {
  if (!hits.length) return null;
  const first = hits[0];
  const unresolved = hits.filter((l) => l.holdReason === 'Unresolved marking').length;
  return (
    <aside
      className="space-y-2 rounded-md border p-3 text-sm"
      aria-label={heldOnly ? 'Held lots in Part Alternates' : 'Matching receipt lots'}
    >
      <strong>
        {heldOnly ? (
          <>
            {unresolved} unresolved marking {unresolved === 1 ? 'lot' : 'lots'} · {hits.length} held
          </>
        ) : (
          <>
            {hits.length} matching receipt {hits.length === 1 ? 'lot' : 'lots'}
          </>
        )}{' '}
        · counted separately from available stock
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
            {l.trace && (
              <strong>
                Exact {l.trace.toLowerCase()} {l.serial ?? l.tag} ·{' '}
              </strong>
            )}
            {heldOnly && <strong>{l.holdReason ?? 'Other hold'} · </strong>}
            {l.title} · {l.container} / {l.tag} ·{' '}
            {l.sku || l.name || (l.barcode ? l.barcode + ' · Unidentified' : 'Unidentified')} · Intake {l.bin}{' '}
            ·{' '}
            {l.qty == null
              ? 'Uncounted'
              : [
                  l.shop && l.shop + ' shop',
                  l.sale &&
                    (l.sale_status === 'shipped'
                      ? l.sale - (l.returned ?? 0) + ' shipped'
                      : l.sale + ' sale (' + l.sale_status + ')'),
                  l.returned && l.returned + ' returned',
                  l.scrap && l.scrap + ' scrap',
                  l.qty - l.shop - l.sale - l.scrap && l.qty - l.shop - l.sale - l.scrap + ' hold',
                  l.qty === 0 && '0 counted',
                ]
                  .filter(Boolean)
                  .join(' · ') +
                ' ' +
                l.unit}
            {l.shop > 0 && l.destinations && (
              <span className="block">
                Remaining in shop bins ·{' '}
                {l.destinations.filter((d) => d.purpose === 'SHOP').reduce((sum, d) => sum + (d.qty ?? 0), 0)}{' '}
                {l.unit}
              </span>
            )}
            {!!l.planned && <span className="block">{l.planned} reserved for work orders</span>}
            {!!l.spares && <span className="block">{l.spares} reserved as spares</span>}
            {!!l.shop && (l.awaiting ?? (l.label && l.label !== 'verified')) && (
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
