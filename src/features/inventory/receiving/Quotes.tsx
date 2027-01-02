import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, grid, input, panel } from './Controls';
import { dollars, type Lot, type Work } from './model';
import { parseSheet } from './manifestCsv';
import { quotePlan } from './economics';

export function Quotes({ w, lots }: { w: Work; lots: Lot[] }) {
  const [text, setText] = useState('');
  const [source, setSource] = useState('');
  const [asof, setDate] = useState('');
  const sheet = parseSheet(text);
  const header = sheet.headers.map((k) => k.trim().toLowerCase()).join(',');
  const valid = !sheet.error && ['sku,price', 'tag,price'].includes(header);
  const { prices, versions, amount, errors, overwrites } = quotePlan(lots, sheet.rows, header.split(',')[0]);
  const count = Object.keys(prices).length;
  return (
    <details className={panel}>
      <summary className="cursor-pointer font-semibold">Import replacement quotes</summary>
      <p>
        Use tag,price or sku,price with the quoted price per stock unit. One SKU covers all matching approved
        shop lots in the report filter. Catalog cost is unchanged.
      </p>
      <div className={grid}>
        <Field label="Quote source" value={source} onChange={setSource} />
        <Field label="Quote date" type="date" value={asof} onChange={setDate} />
        <input
          type="file"
          aria-label="Open quotes"
          accept=".csv,.tsv"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void file.text().then(setText);
          }}
        />
      </div>
      <textarea
        className={input}
        rows={4}
        aria-label="Replacement quotes"
        value={text}
        placeholder="sku,price"
        onChange={(e) => setText(e.target.value)}
      />
      {text &&
        (!valid ? (
          <p role="alert">Check the quote header and columns.</p>
        ) : (
          <>
            {errors.slice(0, 4).map((error) => (
              <p role="alert" key={error}>
                {error}
              </p>
            ))}
            <p>
              {count} lots · {overwrites} existing prices to replace · {dollars(amount)} quoted replacement
              value
            </p>
          </>
        ))}
      <Button
        disabled={!valid || !count || !!errors.length || !source.trim() || !asof || w.busy || !w.online}
        onClick={() => {
          if (!overwrites || window.confirm('Replace ' + overwrites + ' existing prices?'))
            void w.send('quotes', { prices, versions, source, asof });
        }}
      >
        Apply quotes to {count} lots
      </Button>
    </details>
  );
}
