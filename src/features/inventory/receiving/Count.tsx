import { SerialWarning, duplicateSerial, ClaimWarning, conflictingLot, deliveryRef } from './claims';
import { receiptMatch } from './model';
import { inventoryLocation } from '../utils/inventorySearch';
import { useFields } from './useFields';
import { useEffect, useRef, useState } from 'react';
import { del } from 'idb-keyval';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { stageOfflineImages } from '@/services/offlineBlobStore';
import { Field, Scanner, grid, input, panel, row } from './Controls';
import {
  blankLine,
  editLine,
  matches,
  receipt,
  conditions,
  units,
  type Fields,
  type Work,
  type Lot,
} from './model';
import {
  command,
  hasDrafts,
  clearLine,
  deviceId,
  files,
  lineFields,
  queued,
  readPrivate,
  savePrivate,
  scope,
  sendCount,
} from './client';

export function Count({ w, lot, done }: { w: Work; lot?: Lot; done: () => void }) {
  const { user, org, job, data } = w;
  const top = useRef<HTMLDivElement>(null);
  const device = deviceId();
  const active = data.mine.includes(device);
  const prefix = scope(user, org, job.id);
  const draft = prefix + 'draft:' + (lot?.id || 'new');
  const open = job.containers.filter((s) => !job.closed.includes(s));
  const [line, setLine] = useState<Fields>(() =>
    lot ? editLine(lot) : blankLine(open[0] || '', data.bins[0] || '')
  );
  const [pending, setPending] = useState<Awaited<ReturnType<typeof queued>>>([]);
  const [ready, setReady] = useState(false);
  const [notice, setNotice] = useState('');
  const [hold, setHold] = useState('');
  const [failed, setFailed] = useState<{ key: string; conflict: boolean }>();
  const [continuous, setContinuous] = useState(false);
  const duplicate = duplicateSerial(data, line);
  const conflict = conflictingLot(data, line, lot);
  const hits = matches(line, w.catalog, data.lots, data.aliases);
  const selected = w.catalog.find((i) => i.id === line.item);
  const update = (patch: Fields) => {
    const updated = { ...line, ...patch };
    setLine(updated);
    void savePrivate(draft, user, updated).catch(() =>
      setNotice('Draft could not be saved. Keep this tab open and check device storage.')
    );
  };
  const field = useFields(line, update);
  useEffect(() => {
    let disposed = false;
    void Promise.all([readPrivate(draft, user), queued(user, org, job.id)])
      .then(([value, queue]) => {
        if (disposed) return;
        if (value) {
          setLine(lineFields.parse(value));
          setNotice('Restored local draft. Review before counting.');
        }
        setPending(queue);
        setReady(true);
      })
      .catch(() => {
        if (!disposed) setNotice('Cannot unlock local drafts. Reopen this receipt after signing in.');
      });
    return () => {
      disposed = true;
    };
  }, [draft, user, org, job.id]);

  const flush = async () => {
    let message = '';
    setFailed(undefined);
    for (const record of await queued(user, org, job.id)) {
      try {
        await sendCount(user, org, job.id, record.line);
        await clearLine(user, org, record.key, record.line);
      } catch (e) {
        message = record.line.tag + ' · ' + (e instanceof Error ? e.message : 'Sync failed');
        setFailed({
          key: record.key,
          conflict:
            e instanceof Error &&
            /another receipt|lot changed|duplicate key|recount|tag.*exists/i.test(e.message),
        });
        break;
      }
    }
    setPending(await queued(user, org, job.id));
    await w.refresh();
    setHold(message);
    if (!message) toast.success('All counts synced');
  };
  const reset = async () => {
    await del(draft);
    setNotice('');
    if (lot) {
      setLine(editLine(lot));
      return;
    }
    setLine({
      ...blankLine(line.source, line.bin),
      measure: line.measure,
      pack: line.pack,
      tote: line.tote || '',
      supplier: line.supplier || '',
      seal: line.seal || '',
    });
  };
  const add = async () => {
    if (selected && receiptMatch(selected, line).alternate && !receiptMatch(selected, line).mixed)
      throw Error('This is a possible substitute. Keep it separate or choose the matching SKU.');
    const payload = receipt(line);
    if (payload.qty == null) throw Error('Enter a count. For expected lines, use Manifest.');
    if (pending.some((r) => r.line.id === line.id))
      throw Error('This count is already pending. Review the queued line.');
    const value = { ...line, device, request: crypto.randomUUID() };
    await savePrivate(prefix + 'outbox:' + Date.now() + '-' + line.id, user, value);
    setPending(await queued(user, org, job.id));
    await reset();
    top.current?.scrollIntoView?.({ block: 'start' });
    if (w.online) await flush();
    else toast.success('Count saved on this device. Sync before sign-off.');
    if (lot && !(await queued(user, org, job.id)).length) done();
  };
  return (
    <div ref={top} className="scroll-mt-40 space-y-4">
      <section className={panel}>
        <div className={row + ' justify-between'}>
          <strong>
            {active ? 'This device is counting' : open.length ? 'Start a counting session' : 'Counting closed'} · {pending.length} pending
          </strong>
          <div className={row}>
            {pending.length > 0 && (
              <Button disabled={w.busy || !w.online} onClick={() => void w.run(flush)}>
                Sync counts
              </Button>
            )}
            {(active || open.length > 0) && <Button
              variant="outline"
              disabled={w.busy || !ready || !w.online || (active && pending.length > 0)}
              onClick={() =>
                void w.run(async () => {
                  if (active && (await hasDrafts(user, org, job.id)))
                    throw Error('Save or discard all drafts for this job before signing off.');
                  await command(org, job.id, active ? 'finish' : 'start', { device });
                  await w.refresh();
                })
              }
            >
              {active ? 'Finish counting' : 'Start counting'}
            </Button>}
          </div>
        </div>
        {!active && open.length > 0 && (
          <p className="text-sm text-muted-foreground">
            Start while online to reserve this device’s sign-off. Each counter must sync and finish before the
            container can close.
          </p>
        )}
        {notice && (
          <p role="status" className="text-sm">
            {notice}
          </p>
        )}
        {hold && (
          <p role="alert" className="text-sm text-destructive">
            {hold}
          </p>
        )}
        {pending.map((p) => (
          <div className={row} key={p.key}>
            <span>
              {p.line.tag} · {p.line.quantity} × {p.line.pack} {p.line.measure} ·{' '}
              {failed?.key === p.key
                ? failed.conflict
                  ? 'Count conflict'
                  : 'Sync failed · retry sync'
                : 'Waiting to sync'}
            </span>
            {failed?.key === p.key && (
              <Button
                variant="outline"
                size="sm"
                disabled={w.busy || !w.online}
                onClick={() =>
                  void w.run(async () => {
                    if (await readPrivate(draft, user))
                      throw Error('Save or discard the current draft before resolving a conflict.');
                    const latest = data.lots.find((l) => l.id === p.line.id);
                    if (latest?.approved_at)
                      throw Error(data.manager ? 'This lot was already approved. Review it in Lots.'
                        : 'This lot was already approved. Ask a manager to review it.');
                    if (
                      !window.confirm(
                        'Move this pending count to the editor? Compare it with the current lot and enter a recount reason.'
                      )
                    )
                      return;
                    const next: Fields = { ...p.line, version: String(latest?.version ?? 0), reason: '' };
                    if (latest) {
                      next.tag = latest.tag;
                      next.source = latest.container;
                    }
                    await savePrivate(draft, user, next);
                    setLine(next);
                    await del(p.key);
                    setPending(await queued(user, org, job.id));
                    setHold('');
                    setNotice(
                      'Check ' + next.tag + ' against the latest count. Save only after a physical recount.'
                    );
                  })
                }
              >
                {failed.conflict ? 'Resolve conflict' : 'Review failed count'}
              </Button>
            )}
          </div>
        ))}
      </section>
      {!data.bins.length ? (
        <p>{data.manager ? 'Register a bin in Setup first.' : 'Ask a manager to register a bin in Setup first.'}</p>
      ) : !open.length ? (
        <p>All containers are closed.</p>
      ) : (
        <fieldset className={panel} disabled={!ready || w.busy || !active}>
          <div className={row + ' justify-between'}>
            <strong>{lot ? 'Recount or identify' : 'Count a lot'}</strong>
            <Button
              variant="ghost"
              onClick={() =>
                void w.run(async () => {
                  if (window.confirm('Discard this local draft?')) {
                    await clearLine(user, org, draft, line);
                    await reset();
                    if (lot) done();
                  }
                })
              }
            >
              Discard draft
            </Button>
          </div>
          <div className={grid}>
            <Field
              label="Container"
              options={open}
              value={line.source}
              disabled={!!lot}
              onChange={(source) => update({ source, tag: source + '-' + line.id.slice(0, 8).toUpperCase() })}
            />
            {data.manager && field('delivery', 'Delivery reference')}
            {duplicate && <SerialWarning match={duplicate} job={job.id} />}
            {conflict && <ClaimWarning match={conflict} />}
            {field('tote', 'Pallet / tote')}
            <Field
              label="Lot tag"
              value={line.tag}
              maxLength={80}
              disabled={!!lot}
              onChange={(tag) => update({ tag })}
            />
            <Field label="Bin" options={data.bins} value={line.bin} onChange={(bin) => update({ bin })} />
            {field('barcode', 'Scan or type barcode')}
            {field('sku', 'Internal SKU')}
          </div>
          <Scanner
            key={continuous ? line.id : 'once'}
            automatic={continuous && active}
            onScan={(barcode) => update({ barcode })}
          />
          <label className={row + ' text-sm'}>
            <input type="checkbox" checked={continuous} onChange={(e) => setContinuous(e.target.checked)} />{' '}
            Restart camera after each saved lot
          </label>
          {w.data.manager && (
            <>
              {!!hits.length && (
                <div className="rounded-md bg-muted p-3 text-sm">
                  <b>Possible matches · confirm before linking</b>
                  {hits.slice(0, 8).map((i) => (
                    <div key={i.id} className={row + ' mt-2'}>
                      {i.image_url && (
                        <img className="h-12 w-12 rounded object-cover" alt="" src={i.image_url} />
                      )}
                      {receiptMatch(i, line).label} · {i.name} · {i.sku} · {inventoryLocation(i)} ·{' '}
                      {i.quantity_on_hand} on hand
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={!!receiptMatch(i, line).alternate && !receiptMatch(i, line).mixed}
                        onClick={() => update({ item: i.id, sku: line.sku || i.sku || '', name: i.name })}
                      >
                        {receiptMatch(i, line).mixed
                          ? 'Link for review'
                          : receiptMatch(i, line).alternate
                            ? 'Keep separate'
                            : 'Link'}
                      </Button>
                    </div>
                  ))}
                </div>
              )}
              <label className="block text-sm font-medium">
                Catalog link
                <select
                  className={input}
                  value={line.item || ''}
                  onChange={(e) => update({ item: e.target.value })}
                >
                  <option value="">Provisional lot · identify before release</option>
                  {w.catalog.map((i) => (
                    <option
                      value={i.id}
                      key={i.id}
                      disabled={!!receiptMatch(i, line).alternate && !receiptMatch(i, line).mixed}
                    >
                      {i.name} / {i.sku} / {i.location}
                    </option>
                  ))}
                </select>
              </label>
              {selected && (
                <p className="text-sm">
                  Receiving against {selected.name}. Confirm the same stock unit before approval.
                </p>
              )}
            </>
          )}
          <div className={grid}>
            {field('name', 'Part name or description')}
            {field('condition', 'Condition', 'text', conditions)}
            {field('quantity', 'Counted packs / length', 'number')}
            {field('pack', 'Units per pack', 'number')}
            {field('measure', 'Unit of measure', 'text', Object.keys(units))}
            {data.manager && field('expected', 'Expected stock units', 'number')}
          </div>
          <p className="text-sm text-muted-foreground">
            Stock unit · {units[line.measure]?.[0]} ({units[line.measure]?.[1]} per {line.measure}). Use
            separate lots for mixed conditions or serials.
          </p>
          <label className="block text-sm">
            Evidence photos · {files(line.refs).length + files(line.photos).length} attached
            <input
              type="file"
              className={input}
              multiple
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                const images = Array.from(e.target.files ?? []);
                e.target.value = '';
                void w.run(async () => {
                  if (images.some((file) => file.size > 5242880))
                    throw Error('Use JPEG, PNG or WebP photos up to 5 MB each.');
                  const ids = await stageOfflineImages(user, org, images);
                  update({ refs: [...files(line.refs), ...ids].join('|') });
                });
              }}
            />
          </label>
          <details>
            <summary className="cursor-pointer text-sm font-semibold">
              Source, markings and inspection notes
            </summary>
            <div className={grid + ' mt-3'}>
              {[
                'supplier',
                'seal',
                'manufacturer',
                'mpn',
                'oem',
                'aftermarket',
                'casting',
                'alias',
                'serial',
                'dimensions',
                'weight',
                'defects',
                'notes',
              ].map((k) =>
                field(k, k === 'mpn' || k === 'oem' ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1))
              )}
              {field('expiry', 'Expiry', 'date')}
            </div>
          </details>
          {(lot || +line.version > 0) && field('reason', 'Recount reason')}
          <Button
            disabled={
              !active ||
              w.busy ||
              !!duplicate ||
              !!conflict ||
              (!!line.delivery?.trim() && !deliveryRef(line.delivery))
            }
            onClick={() => void w.run(add)}
          >
            Save &amp; next
          </Button>
        </fieldset>
      )}
    </div>
  );
}
