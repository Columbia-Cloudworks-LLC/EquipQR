import { parseSheet } from './manifestCsv';

import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { command } from './client';
import { blankLine, matches, receipt, type Fields, type Work } from './model';
import { grid, input, panel, row } from './Controls';

const columns = [
  'source',
  'tag',
  'bin',
  'tote',
  'sku',
  'barcode',
  'name',
  'expected',
  'quantity',
  'pack',
  'measure',
  'condition',
  'manufacturer',
  'mpn',
  'oem',
  'serial',
  'supplier',
  'seal',
  'aftermarket',
  'alias',
];
const header = columns.join(',');
export function Manifest({ w }: { w: Work }) {
  const [text, setText] = useState('');
  const [mapping, setMapping] = useState<Fields>({});
  const [accepted, setAccepted] = useState<Fields>({});
  const [errors, setErrors] = useState<string[]>([]);
  const [progress, setProgress] = useState('');
  const sheet = useMemo(() => parseSheet(text), [text]);
  const change = (value: string) => {
    setText(value);
    setMapping({});
    setAccepted({});
    setErrors([]);
    setProgress('');
  };
  const dest = (s: string, i: number) =>
    mapping[i] ?? (columns.includes(s.trim().toLowerCase()) ? s.trim().toLowerCase() : '');
  const mapped = sheet.headers.map(dest).filter(Boolean);
  const invalid =
    sheet.error ||
    (['source', 'tag', 'bin'].some((k) => !mapped.includes(k))
      ? 'Map container (source), lot tag and bin.'
      : '') ||
    (mapped.length !== new Set(mapped).size ? 'Map each field once.' : '');
  const lines = useMemo(() => {
    const seen = new Set<string>();
    const existing = new Map(w.data.lots.map((l) => [l.tag, l]));
    return sheet.rows.map((values, index) => {
      const f: Fields = {};
      sheet.headers.forEach((s, i) => {
        const k = mapping[i] ?? s.trim().toLowerCase();
        if (columns.includes(k)) f[k] = (values[i] ?? '').trim();
      });
      const source = f.source?.toUpperCase();
      const bin = f.bin?.toUpperCase();
      const tag = f.tag?.toUpperCase();
      const dup = seen.has(tag);
      seen.add(tag);
      const prior = existing.get(tag);
      const candidates = matches(f, w.catalog, w.data.lots, w.data.aliases);
      const line: Fields = {
        ...blankLine(source, bin),
        ...f,
        tag,
        source,
        bin,
        condition: f.condition || 'untested',
        pack: f.pack || '1',
        measure: f.measure || 'each',
      };
      let status = 'Provisional';
      let issue = '';
      if (
        !tag ||
        dup ||
        !w.job.containers.includes(source) ||
        !w.data.bins.includes(bin) ||
        w.job.closed.includes(source) ||
        values.length !== sheet.headers.length
      )
        issue = 'Check columns, source, duplicate tag or bin';
      else if (prior) {
        if (
          prior.container !== source ||
          (prior.data.sku !== (f.sku || '') && Boolean(prior.data.sku || f.sku)) ||
          prior.bin !== bin ||
          String(prior.expected ?? '') !== (f.expected || '') ||
          (f.quantity && prior.data.quantity !== f.quantity)
        )
          issue = 'Tag conflict · check existing lot';
        else status = 'Already received';
      } else if (candidates.length) status = 'Choose match';
      let counted = 'Uncounted';
      try {
        const entry = receipt(line);
        if (entry.qty != null) counted = String(entry.qty) + ' ' + String(entry.unit);
      } catch (e) {
        issue = e instanceof Error ? e.message : 'Invalid count';
      }
      return { line, counted, index, status, issue, candidates };
    });
  }, [sheet, w.catalog, w.data.aliases, w.data.lots, w.data.bins, w.job, mapping]);
  const pending = lines.filter(
    (l) =>
      !l.issue &&
      l.status !== 'Already received' &&
      accepted[l.index] !== 'skip' &&
      (l.status !== 'Choose match' || accepted[l.index])
  );
  const submit = async () => {
    const failed: string[] = [];
    for (const [i, entry] of pending.entries()) {
      setProgress('Receiving ' + (i + 1) + ' of ' + pending.length);
      const choice = accepted[entry.index];
      try {
        await command(
          w.org,
          w.job.id,
          'receive',
          receipt({ ...entry.line, item: choice === 'new' ? '' : choice })
        );
      } catch (e) {
        failed.push(entry.line.tag + ' · ' + (e instanceof Error ? e.message : 'Check this row'));
        if (!navigator.onLine) break;
      }
    }
    setErrors(failed);
    setProgress('Review the updated preview before retrying any rows.');
    await w.refresh();
  };
  return (
    <div className={panel}>
      <h2 className="font-semibold">Import a manifest</h2>
      <p className="text-sm">
        Paste a spreadsheet with headers or open CSV. Leave quantity blank for a blind count. Expected
        quantities use stock units. Existing tags are skipped. Stock is posted only at approval.
      </p>
      <div className={row}>
        <input
          aria-label="Open CSV"
          type="file"
          accept=".csv,.tsv,text/csv"
          className="max-w-full text-sm"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void w.run(async () => change(await file.text()));
          }}
        />
        <Button variant="outline" onClick={() => change(header + '\n')}>
          Use header template
        </Button>
      </div>
      <textarea
        className={input + ' font-mono'}
        rows={4}
        placeholder={header}
        aria-label="Manifest"
        value={text}
        onChange={(e) => change(e.target.value)}
      />
      {text && (
        <>
          <div className={grid}>
            {sheet.headers.map((s, i) => (
              <label className="truncate text-sm" key={i}>
                {s}
                <select
                  value={dest(s, i)}
                  className={input}
                  onChange={(e) => {
                    setAccepted({});
                    setMapping({ ...mapping, [i]: e.target.value });
                  }}
                >
                  <option value="">Ignore</option>
                  {columns.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {invalid ? (
            <p role="alert">{invalid}</p>
          ) : (
            <>
              <div className="max-h-96 space-y-2 overflow-auto">
                {lines.map(({ line, counted, index, status, issue, candidates }) => (
                  <div key={index} className={row + ' border-t py-2 text-sm'}>
                    <b>
                      {index + 2} · {line.tag}
                    </b>{' '}
                    {line.sku || line.barcode || line.name} / {line.bin} / {counted}
                    <span className={issue ? 'text-destructive' : ''}>{issue || status}</span>
                    {!issue && status !== 'Already received' && (
                      <select
                        className={input + ' sm:max-w-xs'}
                        aria-label={'Match ' + line.tag}
                        value={accepted[index] ?? ''}
                        onChange={(e) => setAccepted({ ...accepted, [index]: e.target.value })}
                      >
                        <option value="">
                          {candidates.length ? 'Review possible duplicate…' : 'Provisional lot'}
                        </option>
                        {candidates.map((c) => (
                          <option value={c.id} key={c.id}>
                            Receive against {c.name} · {c.sku}
                          </option>
                        ))}
                        <option value="new">Keep separate for inspection</option>
                        <option value="skip">Skip</option>
                      </select>
                    )}
                  </div>
                ))}
              </div>
              <Button disabled={w.busy || !w.online || !pending.length} onClick={() => void w.run(submit)}>
                Import {pending.length} ready {pending.length === 1 ? 'row' : 'rows'}
              </Button>
            </>
          )}
        </>
      )}
      <p role="status">{progress}</p>
      {errors.map((e) => (
        <p key={e} role="alert">
          {e}
        </p>
      ))}
    </div>
  );
}
