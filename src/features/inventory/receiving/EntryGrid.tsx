import { useRef, useState } from 'react';
import Papa from 'papaparse';
import { Button } from '@/components/ui/button';
import { matchNumber } from '../utils/inventorySearch';
import { blankLine, conditions, count, units, type Work, type Fields } from './model';
import { Field, grid, input, row } from './Controls';
import { parseSheet } from './manifestCsv';

const columns = [
  'source',
  'tag',
  'bin',
  'tote',
  'sku',
  'barcode',
  'name',
  'quantity',
  'pack',
  'measure',
  'condition',
  'serial',
];
const modes = ['One scan per lot', 'Increment one confirmed lot', 'Enter quantity'];
export function EntryGrid({
  w,
  text,
  change,
  fields,
  rows,
  invalid,
}: {
  w: Work;
  text: string;
  change: (s: string, editedRow: number) => void;
  fields: string[];
  rows: { saved: Fields }[];
  invalid: string;
}) {
  const open = w.job.containers.filter((c) => !w.job.closed.includes(c));
  const [source, setSource] = useState(open[0] || '');
  const [bin, setBin] = useState(w.data.bins[0] || '');
  const [tote, setTote] = useState('');
  const [pack, setPack] = useState('1');
  const [measure, setMeasure] = useState('each');
  const [condition, setCondition] = useState('untested');
  const [mode, setMode] = useState(modes[0]);
  const [lotTag, setLotTag] = useState('');
  const [previous, setPrevious] = useState<{ before: string; after: string; editedRow: number }>();
  const [activeRow, setActiveRow] = useState(0);
  const [message, setMessage] = useState('');
  const scanner = useRef<HTMLInputElement>(null);
  const quantity = useRef<HTMLInputElement>(null);
  const sheet = parseSheet(text);
  if (text && (invalid || sheet.rows.some((r) => r.length !== sheet.headers.length)))
    return <p role="status">Check the column mapping and row lengths below to resume scanning this sheet.</p>;
  // Retain the supplier's original order, ignored columns, and raw cell values.
  // Extend the sheet only to store scanner fields it does not already map.
  const extra = columns.filter((k) => !fields.includes(k));
  const outputFields = [...fields, ...extra];
  // Adding a scanner column must preserve an existing lot's saved value.
  // A blank in a column the supplier actually included is still an edit.
  const lines: Fields[] = sheet.rows.map((values, index) =>
    Object.fromEntries(
      columns.map((k) => {
        const column = fields.indexOf(k);
        return [k, column < 0 ? (rows[index].saved[k] ?? '') : values[column]];
      })
    )
  );
  const cursor = Math.min(activeRow, lines.length - 1);
  const current = lines[cursor];
  const start = Math.max(0, Math.floor(cursor / 25) * 25);
  const save = (list: Fields[], editedRow: number) => {
    const encoded = Papa.unparse([
      [...sheet.headers, ...extra],
      ...list.map((line, index) =>
        outputFields.map((k, i) => (columns.includes(k) ? line[k] : (sheet.rows[index]?.[i] ?? '')))
      ),
    ]);
    setPrevious({ before: text, after: encoded, editedRow });
    change(encoded, editedRow);
  };
  const append = (barcode = '', amount = '1') => {
    const matches = barcode ? w.catalog.filter((i) => matchNumber(i, [barcode]).direct) : [];
    const part = matches.length === 1 ? matches[0] : undefined;
    const increment = !!barcode && mode === modes[1];
    const tag = increment ? lotTag.trim().toUpperCase() : blankLine(source, bin).tag;
    if (!open.includes(source) || !w.data.bins.includes(bin))
      return setMessage('Choose an open container and registered bin.');
    if (increment && (!part || !tag || w.data.lots.some((l) => l.tag === tag))) {
      return setMessage(
        'Increment needs a new lot tag and one exact catalog match. Use one scan per lot for unknown or serialized parts.'
      );
    }
    try {
      if (!count(amount, pack, measure)) throw Error('Enter a positive quantity.');
    } catch {
      return setMessage('Check quantity, pack and units.');
    }
    const next = {
      source,
      tag,
      bin,
      tote,
      sku: part?.sku || '',
      barcode,
      name: part?.name || '',
      quantity: amount,
      pack,
      measure,
      condition,
      serial: '',
    };
    const prior = lines.find((l) => l.tag.trim().toUpperCase() === tag);
    const editedRow = prior ? lines.indexOf(prior) : lines.length;
    setActiveRow(editedRow);
    if (prior) {
      if (
        !increment ||
        prior.serial ||
        columns.some((k) => k !== 'quantity' && prior[k] !== next[k as keyof typeof next])
      ) {
        return setMessage('Different part, lot or counting details. Start a separate tag.');
      }
      prior.quantity = String(Number(prior.quantity) + 1);
      save(lines, editedRow);
    } else save([...lines, next], editedRow);
    setMessage(
      tag + ' · ' + (part?.name || barcode || 'Blank row') + ' · ' + (prior?.quantity || amount) + ' packs'
    );
    if (scanner.current) {
      scanner.current.value = '';
      scanner.current.focus();
    }
    if (quantity.current) quantity.current.value = '';
  };
  return (
    <details className="space-y-3 rounded-lg border p-3" open>
      <summary className="cursor-pointer font-semibold">Scan parts or enter rows</summary>
      <p className="text-sm">
        Scans save as a draft. Check matches and import below. Use a separate tag for each physical lot and
        serial number.
      </p>
      <div className={grid}>
        <Field label="Container default" value={source} options={open} onChange={setSource} />
        <Field label="Bin default" value={bin} options={w.data.bins} onChange={setBin} />
        <Field label="Tote default" value={tote} onChange={setTote} />
        <Field label="Pack size" value={pack} onChange={setPack} type="number" min={1} />
        <Field label="Measure" value={measure} onChange={setMeasure} options={Object.keys(units)} />
        <Field label="Condition default" value={condition} onChange={setCondition} options={conditions} />
        <Field label="Scan mode" value={mode} onChange={setMode} options={modes} />
        {mode === modes[1] && <Field label="Confirmed lot tag" value={lotTag} onChange={setLotTag} />}
        <label className="text-sm font-medium">
          Scan number and press Enter
          <input
            className={input}
            ref={scanner}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && e.currentTarget.value.trim()) {
                e.preventDefault();
                if (mode === modes[2]) quantity.current?.focus();
                else append(e.currentTarget.value.trim());
              }
            }}
          />
        </label>
        {mode === modes[2] && (
          <label className="text-sm font-medium">
            Packs and Enter
            <input
              type="number"
              min={1}
              className={input}
              ref={quantity}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && scanner.current?.value.trim()) {
                  e.preventDefault();
                  append(scanner.current.value.trim(), e.currentTarget.value);
                }
              }}
            />
          </label>
        )}
      </div>
      <div className={row}>
        <Button variant="outline" onClick={() => append()}>
          Add blank row
        </Button>
        <Button
          variant="ghost"
          disabled={!previous || previous.after !== text}
          onClick={() => {
            if (previous?.after === text) change(previous.before, previous.editedRow);
            setPrevious(undefined);
            setMessage('Last entry undone');
            scanner.current?.focus();
          }}
        >
          Undo last entry
        </Button>
        <span className="text-sm" role="status">
          {message}
        </span>
      </div>
      {current && (
        <section className="space-y-2 rounded border p-2 md:hidden">
          <div className={row}>
            <Button size="sm" variant="outline" disabled={!cursor} onClick={() => setActiveRow(cursor - 1)}>
              Previous
            </Button>
            Row {cursor + 1} of {lines.length}
            <Button
              size="sm"
              variant="outline"
              disabled={cursor === lines.length - 1}
              onClick={() => setActiveRow(cursor + 1)}
            >
              Next
            </Button>
          </div>
          <p className="break-words">
            {current.name || current.barcode || 'Unidentified'} · {current.source} · {current.bin}
          </p>
          <p className="text-sm">
            {current.quantity} packs × {current.pack} {current.measure} · {current.condition}
          </p>
          {!current.sku && <p className="font-medium">Check identity before release.</p>}
          <div className="grid grid-cols-2 gap-2">
            {['quantity', 'bin', 'sku', 'name', 'serial', 'pack'].map((k) => (
              <Field
                key={k}
                label={'Current ' + k}
                value={current[k]}
                onChange={(v) => {
                  current[k] = v;
                  save(lines, cursor);
                }}
              />
            ))}
          </div>
        </section>
      )}
      {!!lines.length && (
        <div className="hidden md:block max-h-72 overflow-auto">
          {lines.length > 25 && (
            <div className={row}>
              <Button variant="outline" size="sm" disabled={!start} onClick={() => setActiveRow(start - 25)}>
                Previous 25
              </Button>
              Rows {start + 1}–{Math.min(start + 25, lines.length)} of {lines.length}
              <Button
                variant="outline"
                size="sm"
                disabled={start + 25 >= lines.length}
                onClick={() => setActiveRow(start + 25)}
              >
                Next 25
              </Button>
            </div>
          )}
          <table className="text-sm">
            <thead>
              <tr>
                {columns.map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lines.slice(start, start + 25).map((line, index) => (
                <tr key={start + index}>
                  {columns.map((k) => (
                    <td key={k}>
                      <input
                        aria-label={k + ' row ' + (start + index + 1)}
                        className={input + ' min-w-32'}
                        value={line[k]}
                        onChange={(e) => {
                          line[k] = e.target.value;
                          save(lines, start + index);
                        }}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}
