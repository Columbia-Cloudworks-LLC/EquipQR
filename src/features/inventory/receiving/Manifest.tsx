import { EntryGrid } from './EntryGrid';
import { receiptMatch } from './model';
import { parseSheet } from './manifestCsv';

import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { runBatch } from './client';
import { blankLine, editLine, receiptIndex, normalized, receipt, type Fields, type Work } from './model';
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
  'casting',
];
const header = columns.join(',');
export function Manifest({ w }: { w: Work }) {
  const [text, setText] = useState('');
  const [mapping, setMapping] = useState<Fields>({});
  const [accepted, setAccepted] = useState<Fields>({});
  const [reasons, setReasons] = useState<Fields>({});
  const [errors, setErrors] = useState<string[]>([]);
  const [progress, setProgress] = useState('');
  const sheet = useMemo(() => parseSheet(text), [text]);
  const change = (value: string) => {
    setText(value);
    setMapping({});
    setReasons({});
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
    const lookup = receiptIndex(w.catalog, w.data.lots, w.data.aliases);
    const seen = new Set<string>();
    const existing = new Map(w.data.lots.map((l) => [l.tag, l]));
    const skus = new Map<string, string[]>();
    const rows = sheet.rows.map((values, index) => {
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
      const sku = normalized(f.sku);
      if (sku) {
        const group = skus.get(sku) ?? [];
        group.push(tag);
        skus.set(sku, group);
      }
      const saved = prior ? editLine(prior) : {};
      // An empty manifest count requests a blind count. A retry must not erase a physical count.
      if (prior && !f.quantity) delete f.quantity;
      const candidates = lookup(f);
      const line: Fields = {
        ...blankLine(source, bin),
        ...saved,
        ...f,
        tag,
        source,
        bin,
        condition: (f.condition ?? saved.condition) || 'untested',
        pack: (f.pack ?? saved.pack) || '1',
        measure: (f.measure ?? saved.measure) || 'each',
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
      else if (prior && prior.container !== source) issue = 'This tag belongs to ' + prior.container;
      else if (candidates.length) status = 'Choose match';
      const changes: string[] = [];
      const key = index + ':' + line.id + ':' + line.version;
      let counted = 'Uncounted';
      try {
        const entry = receipt(line);
        if (entry.qty != null) counted = String(entry.qty) + ' ' + String(entry.unit);
        if (prior && !issue) {
          for (const field of Object.keys(f)) {
            const before = saved[field] || '';
            const after = line[field] || '';
            if (before !== after)
              changes.push(field + ': ' + (before || 'blank') + ' → ' + (after || 'blank'));
          }
          if (prior.qty !== entry.qty || prior.unit !== entry.unit)
            changes.push('stock: ' + (prior.qty ?? 'uncounted') + ' ' + prior.unit + ' → ' + counted);
          status = changes.length ? 'Correction' : 'Already received';
          if (changes.length && prior.approved_at) issue = 'Approved lot · reverse for reinspection first';
          if (
            changes.length &&
            prior.item &&
            ['sku', 'barcode', 'mpn', 'oem', 'alias', 'casting', 'aftermarket'].some(
              (k) => k in f && (saved[k] || '') !== (line[k] || '')
            )
          )
            issue = 'Linked part changed · review its catalog match in Count';
        }
      } catch (e) {
        issue = e instanceof Error ? e.message : 'Invalid count';
      }
      return { line, counted, index, status, issue, candidates, changes, key, sku };
    });
    return rows.map((r) => ({ ...r, similar: skus.get(r.sku) ?? [] }));
  }, [sheet, w.catalog, w.data.aliases, w.data.lots, w.data.bins, w.job, mapping]);
  const pending = lines.filter(
    (l) =>
      !l.issue &&
      l.status !== 'Already received' &&
      accepted[l.index] !== 'skip' &&
      (l.status !== 'Correction' || (accepted[l.key] === 'correct' && reasons[l.key]?.trim())) &&
      (l.status !== 'Choose match' ||
        accepted[l.index] === 'new' ||
        l.candidates.some((c) => c.id === accepted[l.index] && !receiptMatch(c, l.line).alternate))
  );
  const submit = async () => {
    setProgress('Receiving ' + pending.length + ' rows…');
    try {
      const failed = await runBatch(
        w.org,
        w.job.id,
        pending.map((entry) => {
          const choice = accepted[entry.index];
          return {
            tag: entry.line.tag,
            action: 'receive',
            params: receipt(
              entry.status === 'Correction'
                ? { ...entry.line, reason: reasons[entry.key].trim() }
                : { ...entry.line, item: choice === 'new' ? '' : choice }
            ),
          };
        })
      );
      setErrors(failed);
      setProgress(pending.length - failed.length + ' received · ' + failed.length + ' need review');
    } finally {
      await w.refresh();
    }
  };
  return (
    <div className={panel}>
      <EntryGrid w={w} text={text} change={change} />
      <h2 className="font-semibold">Import a manifest</h2>
      <p className="text-sm">
        Paste a spreadsheet with headers or open CSV. Leave quantity blank for a blind count. Expected
        quantities use stock units. Exact repeats are skipped. Review changes before correcting a saved tag.
        Stock is posted only at approval.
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
      <Button
        variant="outline"
        disabled={
          !lines.some(
            (l) =>
              l.status === 'Choose match' &&
              l.candidates.length === 1 &&
              receiptMatch(l.candidates[0], l.line).direct
          )
        }
        onClick={() =>
          setAccepted({
            ...accepted,
            ...Object.fromEntries(
              lines
                .filter(
                  (l) =>
                    !l.issue &&
                    l.status === 'Choose match' &&
                    !accepted[l.index] &&
                    l.candidates.length === 1 &&
                    receiptMatch(l.candidates[0], l.line).direct
                )
                .map((l) => [l.index, l.candidates[0].id])
            ),
          })
        }
      >
        Link unique exact matches
      </Button>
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
                    setReasons({});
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
                {lines.map(({ line, counted, index, status, issue, candidates, changes, key, similar }) => (
                  <div key={index} className={row + ' border-t py-2 text-sm'}>
                    <b>
                      {index + 2} · {line.tag}
                    </b>{' '}
                    {line.sku || line.barcode || line.name} / {line.bin} / {counted}
                    <span className={issue ? 'text-destructive' : ''}>{issue || status}</span>
                    {similar.length > 1 && (
                      <span>
                        Possible same SKU · {similar.slice(0, 4).join(', ')}
                        {similar.length > 4 ? '…' : ''}. Keep each lot separate.
                      </span>
                    )}
                    {!!changes.length && <p className="w-full break-words">{changes.join(' · ')}</p>}
                    {!issue && status === 'Correction' && (
                      <>
                        <select
                          className={input + ' sm:max-w-xs'}
                          aria-label={'Resolve ' + line.tag}
                          value={accepted[key] ?? ''}
                          onChange={(e) => setAccepted({ ...accepted, [key]: e.target.value })}
                        >
                          <option value="">Conflict · choose what to keep</option>
                          <option value="skip">Keep saved lot</option>
                          <option value="correct">Apply correction and replace labels</option>
                        </select>
                        {accepted[key] === 'correct' && (
                          <input
                            className={input}
                            aria-label={'Correction reason ' + line.tag}
                            placeholder="Reason for correcting this lot"
                            value={reasons[key] ?? ''}
                            onChange={(e) => setReasons({ ...reasons, [key]: e.target.value })}
                          />
                        )}
                      </>
                    )}
                    {!issue && status !== 'Correction' && status !== 'Already received' && (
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
                          <option value={c.id} key={c.id} disabled={!!receiptMatch(c, line).alternate}>
                            {receiptMatch(c, line).alternate
                              ? receiptMatch(c, line).label + ' · keep separate'
                              : 'Receive against'}{' '}
                            {c.name} · {c.sku}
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
