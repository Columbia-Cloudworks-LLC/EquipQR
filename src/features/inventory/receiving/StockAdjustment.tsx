import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { inventory } from '@/lib/queryKeys';
import { beginSubmission } from '@/utils/replayKey';
import { refreshPartViews } from '../utils/refreshPartViews';
import type { Payload } from './model';
import { command } from './client';
import { Field, input, row } from './Controls';

const stock = z.object({
  unit: z.string().nullable(),
  bins: z.array(z.string()),
  sources: z.array(
    z.object({
      lot: z.string().nullable(),
      title: z.string().nullish(),
      tag: z.string(),
      bin: z.string(),
      free: z.number(),
    })
  ),
});
type Stock = z.infer<typeof stock>;
const key = (s: Stock['sources'][number]) => JSON.stringify([s.lot, s.bin]);

export function usePickSources(org?: string, item?: string) {
  return useQuery({
    queryKey: ['pick-sources', org, item],
    enabled: !!org && !!item,
    retry: false,
    queryFn: async () => stock.parse(await command(org ?? '', '', 'pick_sources', { item: item ?? '' })),
  });
}

export function StockAdjustment({
  org,
  item,
  data,
  close,
}: {
  org: string;
  item: string;
  data: Stock;
  close: () => void;
}) {
  const cache = useQueryClient();
  const navigate = useNavigate();
  const [found, setFound] = useState(false);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState('');
  const [bin, setBin] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [serial, setSerial] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sources = data.sources.map((s) => ({ ...s, qty: Number(quantities[key(s)] || 0) }));
  const selected = sources.filter((s) => s.qty > 0);
  const invalid =
    sources.some((s) => !Number.isSafeInteger(s.qty) || s.qty < 0 || s.qty > s.free) ||
    Object.keys(quantities).some((k) => Number(quantities[k]) > 0 && !sources.some((s) => key(s) === k));
  const term = filter.trim().toUpperCase();
  const visible = sources.filter(
    (s) => !term || s.tag.toUpperCase().includes(term) || s.bin.toUpperCase().includes(term)
  );
  const ready = found
    ? data.bins.includes(bin) &&
      reason.trim() &&
      Number.isSafeInteger(+quantity) &&
      +quantity > 0 &&
      (!serial.trim() || +quantity === 1)
    : selected.length && !invalid;
  async function save() {
    if (!ready || busy) return;
    const op = found ? 'found' : 'pick';
    const params: Payload = found
      ? { item, bin, qty: Number(quantity), reason: reason.trim(), serial: serial.trim() }
      : { item, reason: reason.trim(), sources: selected.map(({ lot, bin, qty }) => ({ lot, bin, qty })) };
    const intent = beginSubmission([op, org, params]);
    setBusy(true);
    setError('');
    try {
      await command(org, '', op, { ...params, request: intent.requestId });
      intent.acknowledge();
      refreshPartViews(cache, org, 'inventory');
      for (const queryKey of [
        inventory.listPrefix(org),
        inventory.metadata(org),
        ['inventory-item', org],
        ['inventory-transactions', org],
        ['receipt', org],
      ])
        void cache.invalidateQueries({ queryKey });
      close();
      if (found)
        navigate(
          '/dashboard/inventory/receiving?job=' + intent.requestId + '&view=Count&lot=' + intent.requestId
        );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Check the connection and retry.');
      void cache.invalidateQueries({ queryKey: ['pick-sources', org, item] });
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset className="space-y-3 text-sm" disabled={busy}>
      <div className={row}>
        <Button aria-pressed={!found} variant={found ? 'outline' : 'default'} onClick={() => setFound(false)}>
          Pick stock
        </Button>
        <Button aria-pressed={found} variant={found ? 'default' : 'outline'} onClick={() => setFound(true)}>
          Receive a find
        </Button>
      </div>
      {found ? (
        <>
          <p>
            Start a receipt for newly found stock. Check existing holds first. Units become available after
            approval and label verification.
          </p>
          <Field label="Found in bin" value={bin} onChange={setBin} options={['', ...data.bins]} />
          <Field
            label={'Quantity found (' + data.unit + ')'}
            type="number"
            min={1}
            value={quantity}
            onChange={setQuantity}
          />
          <Field label="Serial number, if present" value={serial} onChange={setSerial} />
          {serial.trim() && Number(quantity) !== 1 && <p role="alert">Use one tag per serial number.</p>}
        </>
      ) : (
        <>
          <p>
            Enter how many you took from each source. Available quantities exclude reservations and pending
            labels.
          </p>
          {sources.length > 1 && (
            <Field label="Filter by bin or lot tag" value={filter} onChange={setFilter} />
          )}
          <div className="max-h-56 overflow-auto">
            {visible.map((s) => (
              <label key={key(s)} className="flex justify-between items-center gap-2 border-b py-2">
                <span>
                  {s.bin} · {s.tag}
                  {s.title && <span className="block text-xs">{s.title}</span>}
                  <span className="block text-muted-foreground">
                    {s.free} {data.unit} available
                  </span>
                </span>
                <input
                  type="number"
                  min={0}
                  max={s.free}
                  placeholder="0"
                  className={input + ' max-w-24'}
                  aria-label={'Take from ' + s.bin + ' · ' + s.tag}
                  value={quantities[key(s)] ?? ''}
                  onChange={(e) => setQuantities({ ...quantities, [key(s)]: e.target.value })}
                />
              </label>
            ))}
          </div>
          {!visible.length && <p>{term ? 'No matching source.' : 'No stock available to pick.'}</p>}
          {invalid && <p role="alert">Check the quantity at each source. Clear the pick if stock changed.</p>}
          {(!!selected.length || invalid) && (
            <div className={row}>
              <p aria-live="polite">
                {selected.map((s) => s.bin + ' / ' + s.tag + ' × ' + s.qty).join(' · ')}
              </p>
              <Button variant="link" onClick={() => setQuantities({})}>
                Clear pick
              </Button>
            </div>
          )}
        </>
      )}
      <Field
        label={found ? 'Reason for receiving' : 'Reason (optional)'}
        value={reason}
        onChange={setReason}
        maxLength={500}
      />
      {error && <p role="alert">{error}</p>}
      <div className={row}>
        <Button variant="outline" onClick={close}>
          Cancel
        </Button>
        <Button disabled={!ready || busy} onClick={() => void save()}>
          {found ? 'Create receipt and inspect' : 'Confirm pick · ' + selected.reduce((n, s) => n + s.qty, 0)}
        </Button>
      </div>
    </fieldset>
  );
}
