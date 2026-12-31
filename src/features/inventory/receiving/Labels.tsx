import { tagPath, labelFile } from './printing';
import { destinations, prepareLabels, printTags } from './labelPlan';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { qrFullUrl, parseEquipQRTarget } from '@/utils/qr';
import { Field, Check, Scanner, grid, panel, row } from './Controls';
import { command } from './client';
import { includesLot, type Lot, type Sticker, type Work } from './model';

export function Labels({ w, focus }: { w: Work; focus?: Lot }) {
  const [params] = useSearchParams();
  const [filter, setFilter] = useState(focus?.tag ?? '');
  const [sheet, setSheet] = useState(true);
  const [copies, setCopies] = useState('1');
  const [mode, setMode] = useState('Per lot');
  const [selected, setSelected] = useState<string[]>(focus ? [focus.id] : []);
  const [proof, setProof] = useState('');
  const [location, setLocation] = useState('');
  const [bin, setBin] = useState('');
  const shown = w.data.lots.filter((l) => includesLot(l, filter));
  const canPrint = (l: Lot) => !w.job.closed.includes(l.container) && (!l.approved_at || w.data.manager);
  const unit = mode === 'Per pack' ? 'pack' : mode === 'Per piece' ? 'piece' : 'lot';
  const repeats = unit === 'lot' ? Number(copies) : 1;
  const plans = shown
    .filter((l) => selected.includes(l.id))
    .map((l) => ({ l, plan: prepareLabels(l, unit, repeats) }));
  const batch = plans.filter(({ l, plan }) => canPrint(l) && !plan.issue);
  const total = batch.reduce((n, { plan }) => n + plan.count, 0);
  const print = async () => {
    const tags = batch.flatMap(({ l, plan }) =>
      printTags(w.job.id, l, unit, plan).map((t) => ({ ...t, url: qrFullUrl(t.url) }))
    );
    const pdf = await labelFile(tags, sheet);
    try {
      for (const { l, plan } of batch)
        await command(w.org, w.job.id, 'label', {
          id: l.id,
          version: l.version,
          label: 'printed',
          copies: plan.count,
          mode: unit,
          repeats,
          groups: destinations(l),
        });
      pdf.save('receipt-labels.pdf');
      setSelected(plans.filter(({ plan }) => plan.issue).map(({ l }) => l.id));
    } finally {
      await w.refresh();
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
  const current = (l: Lot): Sticker[] =>
    l.stickers ??
    (l.copies ? [{ copy: l.copies, bin: l.bin, qty: l.qty, purpose: 'HOLD', state: l.label }] : []);
  const placement = (l: Lot, s: Sticker) => tag === tagPath(w.job.id, l.id, s.copy) && s.bin === location;
  const parsed = parseEquipQRTarget(proof);
  const tag = parsed.ok && parsed.kind === 'receiving' ? parsed.path : '';
  return (
    <div className="space-y-4">
      <section className={panel}>
        <h2 className="font-semibold">Print queue</h2>
        <p className="text-sm text-muted-foreground">
          4 × 2 inch labels · print at actual size. Generating a replacement PDF supersedes earlier copies.
          Apply and verify each new tag.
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
          <Field label="Filter by container, tote, bin or lot" value={filter} onChange={setFilter} />
        </div>
        <div className={row}>
          <Button variant="outline" onClick={() => setSelected(shown.filter(canPrint).map((l) => l.id))}>
            Select {shown.length} {shown.length === 1 ? 'match' : 'matches'}
          </Button>
          <Button variant="ghost" onClick={() => setSelected([])}>
            Clear
          </Button>
          <Button
            disabled={!batch.length || total > 1000 || w.busy || !w.online}
            onClick={() => void w.run(print)}
          >
            Print {batch.length} {batch.length === 1 ? 'lot' : 'lots'} to PDF
          </Button>
        </div>
        {!!selected.length && (
          <p className="text-sm">
            {total > 0 && total <= 1000
              ? total + ' labels for open containers.'
              : 'Choose eligible lots, up to 1,000 labels per PDF.'}
            {plans.map(
              ({ l, plan }) =>
                (plan.issue || !canPrint(l)) && (
                  <span className="block text-destructive" key={l.id}>
                    {l.tag} excluded · {plan.issue || 'Reopen the container or ask a manager'}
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
          Mark the sticker applied, scan its QR and the destination bin, then confirm the matching row.
        </p>
        {focus &&
          params.has('copy') &&
          !current(focus).some((s) => s.copy === Number(params.get('copy'))) && (
            <p role="alert">Superseded label. Reprint before picking.</p>
          )}
        <div className={grid}>
          <Field label="Lot QR link" value={proof} onChange={setProof} />
          <Field label="Bin code" value={location} onChange={(s) => scan(s)} />
          <Scanner onScan={scan} />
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
                  <p role="status">Replace old labels before picking or closing.</p>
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
              <div className={row}>
                {stickers.map((s, i) => (
                  <div key={s.copy} className="flex flex-col gap-1 text-sm">
                    <span>
                      {i + 1} of {stickers.length} · {s.purpose} · {s.bin} · {s.qty ?? '?'} {l.unit}
                    </span>
                    {s.state === 'verified' ? (
                      'Verified'
                    ) : s.state === 'printed' ? (
                      <Button
                        disabled={!canPrint(l) || w.busy || !w.online}
                        onClick={() => mark('applied', s)}
                      >
                        Applied{stickers.length > 1 ? ' ' + (i + 1) : ''}
                      </Button>
                    ) : (
                      <Button
                        disabled={!canPrint(l) || w.busy || !placement(l, s) || !w.online}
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
