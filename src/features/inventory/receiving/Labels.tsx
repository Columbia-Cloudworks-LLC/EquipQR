import { zipSync } from 'fflate';
import { downloadBlob } from '@/utils/exportUtils';
import { current, usePlacement } from './usePlacement';
import { printBatches, printRanges, allDestinations, groupLabel } from './labelPlan';
import { tagPath, labelFile } from './printing';
import { destinations, prepareLabels, printTags, replacementTags } from './labelPlan';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { qrFullUrl, parseEquipQRTarget } from '@/utils/qr';
import { Field, Check, Scanner, grid, input, panel, row } from './Controls';
import { command, runBatch } from './client';
import { includesLot, type Lot, type Sticker, type Work } from './model';

function ReplaceStickers({ w, lot, sheet }: { w: Work; lot: Lot; sheet: boolean }) {
  const closed = w.job.closed.includes(lot.container);
  const [reason, setReason] = useState('');
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const count = Number(last || first) - Number(first) + 1;
  const replace = async () => {
    // A partially picked lot needs its current quantity on the new sticker.
    // Never infer which specific piece or pack left the warehouse.
    const selected = lot.stickers?.[Number(first) - 1];
    const remaining =
      count === 1 && selected?.purpose === 'SHOP' && selected.mode === 'lot' && selected.needed === 1
        ? lot.positions[selected.bin]
        : undefined;
    const printable =
      remaining && selected
        ? { ...lot, stickers: lot.stickers?.map((s) => (s === selected ? { ...s, qty: remaining } : s)) }
        : lot;
    const tags = replacementTags(w.job.id, printable, Number(first), Number(last || first));
    if (
      !window.confirm(
        'Replace ' + count + ' sticker(s) on ' + lot.tag + '? Only the selected codes will stop working.'
      )
    )
      return;
    const doc = await labelFile(
      tags.map((t) => ({ ...t, url: qrFullUrl(t.url) })),
      sheet
    );
    const bytes = doc.output('arraybuffer');
    await command(w.org, w.job.id, 'label', {
      id: lot.id,
      version: lot.version,
      label: 'replace_range',
      ...(remaining ? { remaining } : {}),
      ...(closed ? { reason: reason.trim() } : {}),
      first: Number(first),
      copies: count,
      nextCopy: lot.copies + 1,
    });
    downloadBlob(new Blob([bytes], { type: 'application/pdf' }), 'replacement-labels.pdf');
    setFirst('');
    setLast('');
    await w.refresh();
  };
  return (
    <details className="max-w-md text-sm">
      <summary className="cursor-pointer font-medium">Replace individual stickers · {lot.tag}</summary>
      <p>Use the positions in the list below. Leave the end blank for one sticker. Up to 1,000 per PDF.</p>
      <div className={row}>
        {closed && (
          <>
            <p>Keep the container closed. Recheck placement after replacing the selected stickers.</p>
            <Field label="Replacement reason" value={reason} onChange={setReason} maxLength={500} />
          </>
        )}
        <Field label="First position" type="number" min={1} value={first} onChange={setFirst} />
        <Field label="Last position" type="number" min={1} value={last} onChange={setLast} />
        <Button
          variant="outline"
          disabled={
            !first ||
            (closed && !reason.trim()) ||
            !w.online ||
            w.busy ||
            count < 1 ||
            count > 1000 ||
            Number(last || first) > (lot.stickers?.length ?? 0)
          }
          onClick={() => void w.run(replace)}
        >
          Replace selected stickers
        </Button>
      </div>
    </details>
  );
}

export function Labels({ w, focus }: { w: Work; focus?: Lot }) {
  const [params] = useSearchParams();
  const [filter, setFilter] = useState(focus?.tag ?? '');
  const [sheet, setSheet] = useState(true);
  const [copies, setCopies] = useState('1');
  const [mode, setMode] = useState('Per lot');
  const [scope, setScope] = useState('All');
  const [selected, setSelected] = useState<string[]>(focus ? [focus.id] : []);
  const [proof, setProof] = useState('');
  const [location, setLocation] = useState('');
  const [bin, setBin] = useState('');
  const shown = w.data.lots.filter((l) =>
    focus && filter === focus.tag ? l.id === focus.id : includesLot(l, filter)
  );
  const canPrint = (l: Lot) => !w.job.closed.includes(l.container) && (!l.approved_at || w.data.manager);
  const unit = mode === 'Per pack' ? 'pack' : mode === 'Per piece' ? 'piece' : 'lot';
  const repeats = unit === 'lot' ? Number(copies) : 1;
  const plans = shown
    .filter((l) => selected.includes(l.id))
    .map((l) => ({ l, plan: prepareLabels(l, unit, repeats, scope) }));
  const canMaintain = (l: Lot) => canPrint(l) || (w.data.manager && w.job.closed.includes(l.container));
  const batch = plans.filter(({ l, plan }) => canPrint(l) && !plan.issue);
  const ranges = batch.flatMap(printRanges);
  const total = ranges.reduce((n, { plan }) => n + plan.count, 0);
  const batches = printBatches(ranges);
  const later = batch.reduce((n, { plan }) => n + plan.count, 0) - total;
  const pending = shown.filter((l) => canPrint(l) && l.label === 'pending');
  const holds = pending.filter((l) => destinations(l, 'Hold').length);
  const final = pending.filter((l) => destinations(l, 'Final').length);
  const choose = (value: string, lots: Lot[]) => {
    setScope(value);
    setSelected(lots.map((l) => l.id));
  };
  const reprints = batch.filter(({ l }) => l.label !== 'pending').length;
  const print = async () => {
    if (
      reprints &&
      !window.confirm(
        'Replace current stickers on ' + reprints + ' lots? Their previous codes will stop working.'
      )
    )
      return;
    const files: Record<string, Uint8Array> = {};
    try {
      for (const [i, batch] of batches.entries()) {
        const tags = batch.flatMap(({ l, plan }) =>
          printTags(w.job.id, l, unit, plan).map((t) => ({ ...t, url: qrFullUrl(t.url) }))
        );
        const pdf = await labelFile(tags, sheet);
        const bytes = new Uint8Array(pdf.output('arraybuffer'));
        await runBatch(
          w.org,
          w.job.id,
          batch.map(({ l, plan }) => ({
            action: 'label',
            tag: l.tag,
            params: {
              id: l.id,
              version: l.version,
              label: 'printed',
              copies: plan.count,
              mode: unit,
              repeats,
              groups: plan.groups.map((g) => g.destination),
              nextCopy: l.copies + 1,
              replace: String(l.label !== 'pending' && !plan.groups.some((g) => g.offset > 0)),
            },
          })),
          true
        );

        files['receipt-labels-' + (i + 1) + '.pdf'] = bytes;
        const printed = new Set(batch.filter((r) => r.last).map(({ l }) => l.id));
        setSelected((previous) => previous.filter((id) => !printed.has(id)));
      }
    } finally {
      // Deliver every committed page even if a later batch is stale.
      const pages = Object.values(files);
      try {
        if (pages.length === 1)
          downloadBlob(
            new Blob([new Uint8Array(pages[0])], { type: 'application/pdf' }),
            'receipt-labels.pdf'
          );
        if (pages.length > 1)
          downloadBlob(
            new Blob([new Uint8Array(zipSync(files, { level: 0 }))], { type: 'application/zip' }),
            'receipt-labels.zip'
          );
      } finally {
        await w.refresh();
      }
    }
  };
  const printBins = async () => {
    const tags = w.data.bins
      .filter((b) => !bin || bin === b)
      .map((code) => ({
        copies: 1,
        url: qrFullUrl(
          '/dashboard/inventory/receiving?job=' + w.job.id + '&view=Lots&bin=' + encodeURIComponent(code)
        ),
        lines: ['WAREHOUSE BIN', code],
      }));
    (await labelFile(tags, sheet)).save('warehouse-bins.pdf');
  };
  const scan = (code: string) => {
    const value = parseEquipQRTarget(code);
    if (value.ok && value.kind === 'receiving') {
      const query = new URL(value.path, window.location.origin).searchParams;
      if (query.get('job') !== w.job.id) {
        setLocation('');
        setProof('');
        return;
      }
      if (query.get('bin')) setLocation(query.get('bin') || '');
      else setProof(value.path);
    } else setLocation(code.toUpperCase().trim());
  };
  const placement = (l: Lot, s: Sticker) => tag === tagPath(w.job.id, l.id, s.copy) && s.bin === location;
  const { place, pending: waiting, feedback, rejected, dismiss, verified } = usePlacement(w, location, scan);
  const parsed = parseEquipQRTarget(proof);
  const tag = parsed.ok && parsed.kind === 'receiving' ? parsed.path : '';
  return (
    <div className="space-y-4">
      <section className={panel}>
        <h2 className="font-semibold">Print queue</h2>
        <p className="text-sm text-muted-foreground">
          4 × 2 inch labels · print at actual size. Generating a replacement PDF supersedes earlier copies.
          Only changed destinations need new stickers after a move. Large jobs split into PDFs of up to 250
          lots and 1,000 labels, downloaded together.
        </p>
        <div className={grid}>
          <Field
            label="Layout"
            options={['Letter · 10 per sheet', 'Thermal roll']}
            value={sheet ? 'Letter · 10 per sheet' : 'Thermal roll'}
            onChange={(v) => setSheet(v.startsWith('Letter'))}
          />
          <Field
            label="Label quantity"
            value={mode}
            options={['Per lot', 'Per piece', 'Per pack']}
            onChange={setMode}
          />
          {mode === 'Per lot' && (
            <Field label="Copies per lot" type="number" min={1} value={copies} onChange={setCopies} />
          )}
          <Field
            label="Label destinations"
            value={scope}
            onChange={setScope}
            options={[
              'All',
              'Final',
              'Hold',
              ...new Set(shown.flatMap((l) => allDestinations(l).map(groupLabel))),
            ]}
          />
          <Field label="Filter by container, tote, bin or lot" value={filter} onChange={setFilter} />
        </div>
        <div className={row}>
          <Button variant="outline" disabled={!final.length} onClick={() => choose('Final', final)}>
            Select final labels ({final.length})
          </Button>
          <Button variant="outline" disabled={!holds.length} onClick={() => choose('Hold', holds)}>
            Select hold labels ({holds.length})
          </Button>
          <Button variant="outline" onClick={() => choose('All', shown.filter(canPrint))}>
            Select {shown.length} {shown.length === 1 ? 'match' : 'matches'}
          </Button>
          <Button variant="ghost" onClick={() => choose('All', [])}>
            Clear
          </Button>
          <Button disabled={!batch.length || w.busy || !w.online} onClick={() => void w.run(print)}>
            Print {batch.length} {batch.length === 1 ? 'lot' : 'lots'} to PDF
            {batches.length > 1 ? 's (' + batches.length + ' files)' : ''}
          </Button>
        </div>
        {!!selected.length && (
          <p className="text-sm">
            {reprints > 0 && <strong>Reprinting {reprints} lots. </strong>}
            {total > 0
              ? total + (total === 1 ? ' label for open containers.' : ' labels for open containers.')
              : 'Choose eligible lots, up to 1,000 labels per PDF.'}
            {!!later && (
              <p>{later} more labels. Continue after this download with the same label quantity.</p>
            )}
            {ranges
              .filter((r) => r.plan.groups.some((g) => g.needed > 1000))
              .map((r) => (
                <p key={r.l.id + r.l.copies}>
                  {r.l.tag} · copies {r.l.copies + 1}–{r.l.copies + r.plan.count}
                </p>
              ))}
            {plans.map(
              ({ l, plan }) =>
                (plan.issue || !canPrint(l)) && (
                  <span className="block text-destructive" key={l.id}>
                    {l.tag} excluded ·{' '}
                    {w.job.closed.includes(l.container) && w.data.manager
                      ? 'Closed · use Replace individual stickers below'
                      : plan.issue || 'Ask a manager'}
                  </span>
                )
            )}
          </p>
        )}
        <div className={row}>
          <Field
            label="Bin tags · leave empty for all"
            value={bin}
            options={['', ...w.data.bins]}
            onChange={setBin}
          />
          <Button
            variant="outline"
            disabled={w.busy || !w.data.bins.length}
            onClick={() => void w.run(printBins)}
          >
            Download bin labels
          </Button>
        </div>
      </section>
      <section className={panel}>
        <h2 className="font-semibold">Verify placement</h2>
        <p className="text-sm">
          Scan a bin once, then scan each sticker after placing it. Enter confirms one physical placement. You
          can also record application and verification separately below.
        </p>
        <label className="grid gap-1 text-sm font-medium">
          Scan bin or placed sticker
          <input
            className={input}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              place(e.currentTarget.value);
              e.currentTarget.value = '';
            }}
          />
        </label>
        <p role="status">{feedback}</p>
        {location && (
          <p>
            {verified} stickers verified in {location} · {waiting} queued
          </p>
        )}
        {Object.entries(rejected).map(([path, message]) => (
          <div role="alert" key={path}>
            {message}
            <Button size="sm" variant="ghost" onClick={() => dismiss(path)}>
              Dismiss
            </Button>
          </div>
        ))}
        {focus &&
          params.has('copy') &&
          !current(focus).some((s) => s.copy === Number(params.get('copy'))) && (
            <p role="alert">Superseded label. Reprint before picking.</p>
          )}
        <div className={grid}>
          <Field label="Lot QR link" value={proof} onChange={setProof} />
          <Field label="Bin code" value={location} onChange={(s) => scan(s)} />
          <Scanner onScan={place} />
        </div>
        {proof && location && !shown.some((l) => current(l).some((s) => placement(l, s))) && (
          <p role="alert">Wrong bin, expired label or lot outside this filter.</p>
        )}
        {shown.map((l) => {
          const stickers = current(l);
          const mark = (label: string, sticker?: Sticker) =>
            void w.run(async () => {
              await command(w.org, w.job.id, 'label', {
                id: l.id,
                version: l.version,
                label,
                bin: location,
                scan: sticker && placement(l, sticker) ? l.id : '',
                copy: sticker?.copy ?? l.copies,
              });
              if (label === 'verified') {
                setLocation('');
                setProof('');
              }
              await w.refresh();
            });
          return (
            <div key={l.id} className={row + ' justify-between border-t py-3'}>
              <div>
                <Check
                  label={l.tag + ' · ' + (l.data.name || 'Unidentified') + ' · ' + l.bin}
                  checked={selected.includes(l.id)}
                  onChange={(v) => setSelected(v ? [...selected, l.id] : selected.filter((s) => s !== l.id))}
                />
                <p className="text-sm">
                  {l.label} · {l.copies} {l.copies === 1 ? 'copy' : 'copies'} issued · {l.data.condition} ·{' '}
                  {l.qty ?? '?'} {l.unit}
                </p>
                {l.label === 'pending' && l.copies > 0 && (
                  <p role="status">Replace labels for changed destinations before picking or closing.</p>
                )}
                {canMaintain(l) && !!l.stickers?.length && (
                  <ReplaceStickers key={l.version} w={w} lot={l} sheet={sheet} />
                )}
                {stickers.length > 0 && (
                  <p>
                    {stickers.filter((s) => s.state === 'verified').length} of {stickers.length} current
                    labels verified
                  </p>
                )}
                {!!Object.keys(l.positions).length && (
                  <p className="text-sm font-medium">
                    Live shop bins ·{' '}
                    {Object.entries(l.positions)
                      .map(([k, n]) => k + ' × ' + n)
                      .join(' / ')}
                  </p>
                )}
              </div>
              <div className={row + ' max-h-80 overflow-auto'}>
                {stickers.map((s, i) => (
                  <div key={s.copy} className="flex flex-col gap-1 text-sm">
                    <span>
                      {i + 1} of {stickers.length} · {s.purpose} · {s.bin} · {s.qty ?? '?'} {l.unit}
                    </span>
                    {s.state === 'verified' ? (
                      'Verified'
                    ) : s.state === 'printed' ? (
                      <Button
                        disabled={!canMaintain(l) || w.busy || !w.online}
                        onClick={() => mark('applied', s)}
                      >
                        Applied{stickers.length > 1 ? ' ' + (i + 1) : ''}
                      </Button>
                    ) : (
                      <Button
                        disabled={!canMaintain(l) || w.busy || !placement(l, s) || !w.online}
                        onClick={() => mark('verified', s)}
                      >
                        Verify {l.tag}
                        {stickers.length > 1 ? ' ' + (i + 1) : ''}
                      </Button>
                    )}
                  </div>
                ))}
                {canPrint(l) && l.label !== 'void' && l.copies > 0 && (
                  <Button variant="outline" disabled={w.busy || !w.online} onClick={() => mark('void')}>
                    Void
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </section>
    </div>
  );
}
