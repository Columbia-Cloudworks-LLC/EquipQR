import { tagPath, labelFile } from './printing';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { qrFullUrl, parseEquipQRTarget } from '@/utils/qr';
import { Field, Check, Scanner, grid, panel, row } from './Controls';
import { command } from './client';
import { includesLot, type Lot, type Work } from './model';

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
  const batch = shown.filter((l) => selected.includes(l.id) && canPrint(l));
  const number = Number(copies);
  const perLot = (l: Lot) =>
    mode === 'Per piece'
      ? l.unit === 'ea'
        ? (l.qty ?? 0)
        : 0
      : mode === 'Per pack'
        ? Number(l.data.quantity || 0)
        : number;
  const valid = batch.every((l) => Number.isInteger(perLot(l)) && perLot(l) >= 1 && perLot(l) <= 999);
  const total = batch.reduce((n, l) => n + perLot(l), 0);
  const print = async () => {
    const tags = batch.map((l) => ({
      url: qrFullUrl(tagPath(w.job.id, l.id, l.copies + perLot(l))),
      copies: perLot(l),
      lines: [
        l.tag,
        l.data.sku || l.data.mpn || 'Provisional',
        l.data.name || 'Unknown',
        (l.data.serial || l.data.condition) + ' / ' + (l.approved_at ? 'Review' : 'HOLD'),
        'Lot total ' + (l.qty ?? '?') + ' ' + l.unit,
        l.approved_at ? 'Scan for bins / ' + l.container : 'Intake bin ' + l.bin + ' / ' + l.container,
      ],
    }));
    const pdf = await labelFile(tags, sheet);
    try {
      for (const l of batch)
        await command(w.org, w.job.id, 'label', {
          id: l.id,
          version: l.version,
          label: 'printed',
          copies: perLot(l),
        });
      pdf.save('receipt-labels.pdf');
      setSelected([]);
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
  const placement = (l: Lot) => location === l.bin || Object.hasOwn(l.positions, location);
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
            disabled={!batch.length || !valid || total > 1000 || w.busy || !w.online}
            onClick={() => void w.run(print)}
          >
            Print {batch.length} {batch.length === 1 ? 'lot' : 'lots'} to PDF
          </Button>
        </div>
        {!!selected.length && (
          <p className="text-sm">
            {valid && total <= 1000
              ? total + ' labels for open containers.'
              : 'Choose 1 to 999 copies per lot, up to 1,000 per PDF. Per piece needs an each count and per pack needs whole packs.'}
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
        {focus && params.has('copy') && Number(params.get('copy')) !== focus.copies && (
          <p role="alert">Superseded label. Reprint before picking.</p>
        )}
        <div className={grid}>
          <Field label="Lot QR link" value={proof} onChange={setProof} />
          <Field label="Bin code" value={location} onChange={(s) => scan(s)} />
          <Scanner onScan={scan} />
        </div>
        {proof &&
          location &&
          !shown.some((l) => tag === tagPath(w.job.id, l.id, l.copies) && placement(l)) && (
            <p role="alert">Wrong bin, expired label or lot outside this filter.</p>
          )}
        {shown.map((l) => {
          const good = tag === tagPath(w.job.id, l.id, l.copies) && placement(l);
          const mark = (label: string) =>
            void w.run(async () => {
              await command(w.org, w.job.id, 'label', {
                id: l.id,
                version: l.version,
                label,
                bin: location,
                scan: good ? l.id : '',
                copy: l.copies,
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
                {l.label === 'printed' && (
                  <Button disabled={w.busy || !w.online} onClick={() => mark('applied')}>
                    Applied
                  </Button>
                )}
                {l.label === 'applied' && (
                  <Button disabled={w.busy || !good || !w.online} onClick={() => mark('verified')}>
                    Verify {l.tag}
                  </Button>
                )}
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
