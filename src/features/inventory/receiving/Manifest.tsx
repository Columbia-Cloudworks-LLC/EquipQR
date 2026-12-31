import {
  SerialWarning,
  serialClaim,
  duplicateSerial,
  ClaimWarning,
  conflictingLot,
  deliveryRef,
} from './claims';
import { useCallback, useMemo, useState } from 'react';
import { useManifestSync, type Draft, type Intake, type SavedSheet } from './useManifestSync';
import { EntryGrid } from './EntryGrid';
import Papa from 'papaparse';
import { parseSheet, reconcileIds } from './manifestCsv';

import { Button } from '@/components/ui/button';
import { runBatch } from './client';
import {
  blankLine,
  editLine,
  receiptMatch,
  receiptIndex,
  normalized,
  receipt,
  type Fields,
  type SourceRow,
  type Work,
} from './model';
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
  'delivery',
];
const header = columns.join(',');
function draftIds(d?: Draft | null) {
  if (!d) return [];
  if (d.rowIds) return d.rowIds;
  const { headers, rows } = parseSheet(d.text);
  const tag = headers.findIndex((h, i) => (d.mapping[i] ?? h.trim().toLowerCase()) === 'tag');
  return rows.map((r, i) => i + 2 + ':' + (r[tag]?.trim().toUpperCase() ?? ''));
}

export function Manifest({
  w,
  visible = true,
  onSetup,
  notify,
  onSaved,
}: {
  w: Work;
  visible?: boolean;
  onSetup?: () => void;
  notify?: (state: Intake) => void;
  onSaved?: (s: SavedSheet) => void;
}) {
  const original = w.data.draft;
  const [rowIds, setRowIds] = useState(() => draftIds(original));
  const [sheetId, setSheetId] = useState(original?.sheetId);
  const [text, setText] = useState(original?.text ?? '');
  const [mapping, setMapping] = useState<Fields>(original?.mapping ?? {});
  const [accepted, setAccepted] = useState<Fields>(original?.accepted ?? {});
  const [reasons, setReasons] = useState<Fields>(original?.reasons ?? {});
  const [posted, setPosted] = useState<Fields>(original?.posted ?? {});
  const [errors, setErrors] = useState<string[]>(original?.errors ?? []);
  const [progress, setProgress] = useState('');
  const [onlyOutstanding, setOnlyOutstanding] = useState(false);
  const restore = useCallback((d: Draft) => {
    setProgress('');
    setSheetId(d.sheetId);
    setRowIds(draftIds(d));
    setText(d.text);
    setMapping(d.mapping);
    setAccepted(d.accepted);
    setReasons(d.reasons);
    setErrors(d.errors);
    setPosted(d.posted);
  }, []);
  const draft = useMemo(
    () => ({ sheetId, rowIds, text, mapping, accepted, reasons, errors, posted }),
    [sheetId, rowIds, text, mapping, accepted, reasons, errors, posted]
  );
  const sheet = useMemo(() => parseSheet(text), [text]);
  const change = (value: string, replace = false, gridRow?: number) => {
    if (
      replace &&
      text &&
      value !== text &&
      !window.confirm('Replace this manifest and discard all unposted rows and match decisions?')
    )
      return;
    if (replace && value !== text) setSheetId(crypto.randomUUID());
    const next = parseSheet(value);
    const sameHeaders =
      !replace && (gridRow !== undefined || JSON.stringify(sheet.headers) === JSON.stringify(next.headers));
    // Preserve row decisions when the scanner appends another lot. Edits invalidate only changed rows.
    const unchanged = (fields: Fields) =>
      Object.fromEntries(
        Object.entries(fields).filter(([k]) => {
          const index = Number(k.split(':')[0]);
          return (
            sameHeaders &&
            next.rows[index] &&
            sheet.rows[index] &&
            (gridRow !== undefined
              ? gridRow !== index
              : next.rows[index].length === sheet.rows[index].length &&
                next.rows[index].every((value, i) => value === sheet.rows[index][i]))
          );
        })
      );
    setRowIds(
      gridRow !== undefined
        ? next.rows.map((_, i) => rowIds[i] || crypto.randomUUID())
        : reconcileIds(
            replace ? [] : sheet.rows,
            next.rows,
            rowIds,
            sheet.headers.findIndex((s, i) => dest(s, i) === 'tag')
          )
    );
    setText(value);
    if (!sameHeaders) setMapping({});
    setPosted(unchanged);
    setReasons(unchanged);
    setAccepted(unchanged);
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
    const serials: ReturnType<typeof serialClaim>[] = [];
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
      const saved: Fields = prior
        ? { condition: 'untested', pack: '1', measure: 'each', ...editLine(prior) }
        : {};
      // An empty manifest count requests a blind count. A retry must not erase a physical count.
      if (prior && !f.quantity) delete f.quantity;
      if (accepted[index + ':delivery'] !== undefined) f.delivery = accepted[index + ':delivery'];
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
      const identity = { ...line, item: candidates.find((c) => c.id === accepted[index])?.id || line.item };
      const duplicate = duplicateSerial(w.data, identity, serials);
      if (
        !issue &&
        line.serial &&
        accepted[index] !== 'skip' &&
        accepted[key] !== 'skip' &&
        (!line.quantity?.trim() || Number(line.quantity) !== 0)
      )
        serials.push(serialClaim(identity));
      const conflict = conflictingLot(w.data, { ...line, item: accepted[index] || line.item }, prior);
      if (status !== 'Already received' && !issue) {
        if (duplicate) issue = 'Duplicate serial number';
        else if (conflict) issue = 'Possible repeat receipt';
        else if (line.delivery?.trim() && !deliveryRef(line.delivery)) issue = 'Check delivery reference';
      }
      if (posted[index] === tag && prior) {
        status = 'Already received';
        issue = '';
        changes.length = 0;
      }
      return {
        line,
        saved,
        counted,
        index,
        status,
        issue,
        duplicate,
        conflict,
        candidates,
        changes,
        key,
        sku,
      };
    });
    // Keep intentional scans separate until the counter reconciles them.
    const groups = new Map<string, number[]>();
    for (const r of rows) {
      const v = r.line;
      if (
        !normalized(v.barcode) ||
        v.serial ||
        r.candidates.length ||
        r.issue ||
        r.status === 'Correction' ||
        accepted[r.index] === 'skip' ||
        accepted[r.key] === 'skip'
      )
        continue;
      const k = JSON.stringify([v.source, v.bin, v.tote?.toUpperCase(), normalized(v.barcode)]);
      const group = groups.get(k) ?? [];
      group.push(r.index);
      groups.set(k, group);
    }
    const repeats = new Map<number, number[]>();
    for (const indices of groups.values()) {
      if (indices.length < 2) continue;
      const confirm = JSON.stringify(
        indices.map((i) => [rows[i].line.tag, rows[i].line.barcode, rows[i].line.quantity])
      );
      if (accepted[indices[0] + ':repeat'] === confirm) continue;
      for (const i of indices) if (rows[i].status !== 'Already received') repeats.set(i, indices);
    }
    return rows.map((r) => ({
      ...r,
      similar: skus.get(r.sku) ?? [],
      repeat: repeats.get(r.index),
      issue: repeats.has(r.index) ? 'Repeated unidentified barcode' : r.issue,
    }));
  }, [sheet, w.catalog, w.data, w.job, mapping, posted, accepted]);
  const pending = lines.filter(
    (l) =>
      !l.issue &&
      l.status !== 'Already received' &&
      accepted[l.index] !== 'skip' &&
      (l.status !== 'Correction' || (accepted[l.key] === 'correct' && reasons[l.key]?.trim())) &&
      (l.status !== 'Choose match' ||
        accepted[l.index] === 'new' ||
        l.candidates.some(
          (c) =>
            c.id === accepted[l.index] &&
            (!receiptMatch(c, l.line).alternate || receiptMatch(c, l.line).mixed)
        ))
  );
  const received = lines.filter((l) => !l.issue && l.status === 'Already received').length;
  const outstanding = lines.filter(
    (l) =>
      (l.issue || l.status !== 'Already received') &&
      accepted[l.index] !== 'skip' &&
      accepted[l.key] !== 'skip'
  );
  const skipped = lines.length - received - outstanding.length;
  const unresolved = invalid && text.trim() ? Math.max(1, lines.length) : lines.length - received - skipped;
  const outcomes = useMemo<SourceRow[]>(() => {
    if (invalid && text.trim() && !lines.length)
      return [{ row: 1, source: '', tag: '', state: 'failed', reason: invalid }];
    const failures = new Map(errors.map((e) => [e.split(' · ')[0], e]));
    return lines.map(({ line, index, status, issue, key }) => {
      const row = { rowId: rowIds[index], row: index + 2, source: line.source ?? '', tag: line.tag ?? '' };
      if (invalid) return { ...row, state: 'failed', reason: invalid };
      if (!issue && status === 'Already received') return { ...row, state: 'posted', reason: '' };
      if (accepted[index] === 'skip' || accepted[key] === 'skip')
        return {
          ...row,
          state: 'skipped',
          reason:
            reasons[index + ':skip']?.trim() ||
            issue ||
            (status === 'Correction' ? 'Kept saved count' : 'Skipped by counter · ' + status),
        };
      const failure = failures.get(line.tag);
      return {
        ...row,
        state: failure || issue ? 'failed' : 'pending',
        reason: failure || issue || (status === 'Provisional' ? 'Awaiting receipt' : status),
      };
    });
  }, [invalid, text, lines, accepted, errors, reasons, rowIds]);
  const sync = useManifestSync(w, draft, unresolved, outcomes, restore, notify, onSaved);
  if (!visible) return null;
  if (w.job.containers.every(code => w.job.closed.includes(code))) {
    return (
      <div className={panel}>
        <p className="font-medium">All containers are closed.</p>
        <p>Review the report or reopen a container in Setup to receive more stock.</p>
        {!!unresolved && <p>{unresolved} unposted rows in the saved manifest.</p>}
        {sync.error && <p role="alert">{sync.error}</p>}
        {onSetup && <Button variant="outline" disabled={w.busy} onClick={onSetup}>Open Setup</Button>}
      </div>
    );
  }
  if (!sync.ready) return <p role="status">{sync.error || 'Restoring manifest…'}</p>;
  const confirmSeparate = (indices: number[]) => {
    const signature = JSON.stringify(
      indices.map((i) => [lines[i].line.tag, lines[i].line.barcode, lines[i].line.quantity])
    );
    setAccepted({ ...accepted, [indices[0] + ':repeat']: signature });
  };
  const countTogether = (indices: number[]) => {
    const [first, ...others] = indices;
    const col = sheet.headers.findIndex((s, i) => dest(s, i) === 'quantity');
    const rows = sheet.rows.map((r) => [...r]);
    rows[first][col] = String(indices.reduce((n, i) => n + Number(lines[i].line.quantity), 0));
    change(Papa.unparse([sheet.headers, ...rows]), false, first);
    setAccepted((prior) => ({ ...prior, ...Object.fromEntries(others.map((i) => [i, 'skip'])) }));
    setReasons((prior) => ({
      ...prior,
      ...Object.fromEntries(others.map((i) => [i + ':skip', 'Counted with ' + lines[first].line.tag])),
    }));
  };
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
      const saved = pending.filter((l) => !failed.some((e) => e.startsWith(l.line.tag + ' · ')));
      setPosted((prior) => ({ ...prior, ...Object.fromEntries(saved.map((l) => [l.index, l.line.tag])) }));
      setProgress(saved.length + ' received · ' + (unresolved - saved.length) + ' need review');
    } catch (e) {
      setProgress('Import interrupted. Check the remaining rows before retrying.');
      throw e;
    } finally {
      await w.refresh();
    }
  };
  return (
    <div className={panel}>
      <div className="flex flex-wrap gap-2 text-sm">
        <b>
          {lines.length} rows · {received} received · {skipped} skipped · {unresolved} unposted
        </b>
        <span>
          {pending.length} ready · {Math.max(0, unresolved - pending.length)} need review
        </span>
        <span>{sync.error || (sync.saving ? 'Saving draft…' : text && 'Draft saved')}</span>
        {sync.error && (
          <Button disabled={w.busy || !w.online} onClick={sync.retry}>
            Retry save
          </Button>
        )}
        {sync.error.includes('changed elsewhere') && (
          <Button disabled={w.busy || !w.online} onClick={() => void w.run(sync.loadSaved)}>
            Load saved manifest
          </Button>
        )}
        {text && (
          <Button variant="outline" disabled={w.busy} onClick={() => change('', true)}>
            Discard sheet
          </Button>
        )}
      </div>
      <fieldset disabled={w.busy} className="min-w-0 space-y-3">
        <EntryGrid
          w={w}
          text={text}
          change={(value, index) => change(value, false, index)}
          rows={lines}
          fields={sheet.headers.map(dest)}
          invalid={invalid}
        />
        {lines
          .filter((l) => l.repeat && l.index === l.repeat.find((i) => lines[i].status !== 'Already received'))
          .map((l) => {
            const group = l.repeat ?? [];
            const quantity = sheet.headers.findIndex((s, i) => dest(s, i) === 'quantity');
            const canCombine =
              quantity >= 0 &&
              group.every(
                (i) =>
                  lines[i].status === 'Provisional' &&
                  Number.isSafeInteger(+lines[i].line.quantity) &&
                  +lines[i].line.quantity > 0 &&
                  sheet.rows[i].every((v, n) => {
                    const field = dest(sheet.headers[n], n);
                    if (field === 'tag' || field === 'quantity') return true;
                    if (field === 'serial' || field === 'expected') return !v && !sheet.rows[l.index][n];
                    return v === sheet.rows[l.index][n];
                  })
              );
            return (
              <div role="alert" key={l.index} className="space-y-2 rounded border p-3">
                <p>
                  {l.line.barcode} scanned {group.length} times in {l.line.bin}. Undo an extra scan or confirm
                  the physical count. Keep serialized parts separate.
                </p>
                <div className={row}>
                  <Button variant="outline" onClick={() => confirmSeparate(group)}>
                    Confirm separate lots
                  </Button>
                  {canCombine && (
                    <Button variant="outline" onClick={() => countTogether(group)}>
                      Count together as one nonserialized lot
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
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
              if (file) void w.run(async () => change(await file.text(), true));
            }}
          />
          <Button variant="outline" onClick={() => change(header + '\n', true)}>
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
          onPaste={(e) => {
            const area = e.currentTarget;
            if (text && !area.selectionStart && area.selectionEnd === text.length) {
              e.preventDefault();
              change(e.clipboardData.getData('text/plain'), true);
            }
          }}
          onChange={(e) =>
            change(
              e.target.value,
              !!text && (!e.target.value || e.target.value.split('\n').length < sheet.rows.length)
            )
          }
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
                      setPosted({});
                      setProgress('');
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
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={onlyOutstanding}
                    onChange={(e) => setOnlyOutstanding(e.target.checked)}
                  />
                  Show only unposted rows ({outstanding.length})
                </label>
                <div className="max-h-96 space-y-2 overflow-auto">
                  {(onlyOutstanding ? outstanding : lines).map(
                    ({
                      line,
                      counted,
                      index,
                      status,
                      issue,
                      candidates,
                      changes,
                      key,
                      similar,
                      conflict,
                      duplicate,
                    }) => (
                      <div key={index} className={row + ' border-t py-2 text-sm'}>
                        <b>
                          {index + 2} · {line.tag}
                        </b>{' '}
                        {line.sku || line.barcode || line.name} / {line.bin} / {counted}
                        <span className={issue ? 'text-destructive' : ''}>{issue || status}</span>
                        {status !== 'Already received' && duplicate && (
                          <SerialWarning match={duplicate} job={w.job.id} />
                        )}
                        {status !== 'Already received' &&
                          !duplicate &&
                          (conflict || line.delivery !== undefined) && (
                            <div>
                              {conflict && <ClaimWarning match={conflict} />}
                              <input
                                className={input}
                                aria-label={'Delivery reference ' + line.tag}
                                placeholder="Delivery reference"
                                value={line.delivery ?? ''}
                                onChange={(e) =>
                                  setAccepted({ ...accepted, [index + ':delivery']: e.target.value })
                                }
                              />
                            </div>
                          )}
                        {(accepted[index] === 'skip' || accepted[key] === 'skip') && (
                          <input
                            className={input}
                            aria-label={'Skip reason ' + line.tag}
                            placeholder="Skip reason"
                            value={reasons[index + ':skip'] ?? ''}
                            onChange={(e) => setReasons({ ...reasons, [index + ':skip']: e.target.value })}
                          />
                        )}
                        {issue && (
                          <label>
                            <input
                              type="checkbox"
                              checked={accepted[index] === 'skip'}
                              onChange={(e) =>
                                setAccepted({ ...accepted, [index]: e.target.checked ? 'skip' : '' })
                              }
                            />{' '}
                            Skip this row
                          </label>
                        )}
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
                              <option
                                value={c.id}
                                key={c.id}
                                disabled={!!receiptMatch(c, line).alternate && !receiptMatch(c, line).mixed}
                              >
                                {receiptMatch(c, line).mixed
                                  ? 'Mixed identifiers · link for individual review'
                                  : receiptMatch(c, line).alternate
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
                    )
                  )}
                </div>
                <Button
                  disabled={w.busy || !w.online || sync.saving || !pending.length}
                  onClick={() => void w.run(submit)}
                >
                  Import {pending.length} ready {pending.length === 1 ? 'row' : 'rows'}
                </Button>
              </>
            )}
          </>
        )}
      </fieldset>
      <p role="status">{progress}</p>
      {errors.map((e) => (
        <p key={e} role="alert">
          {e}
        </p>
      ))}
    </div>
  );
}
