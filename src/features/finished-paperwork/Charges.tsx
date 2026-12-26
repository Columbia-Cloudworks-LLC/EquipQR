import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  lineCents,
  type ChargeKind,
  type Desk,
  type Paper,
  type PaperLine,
  type Slip,
  type Use,
} from './contract';
import { StockHistory } from './StockHistory';
import { Choice, Field, Heading, MoneyField } from './Fields';
import { addLine, counted, hasUnknownPrice, isTime, kinds, money, normalize, shopPrice, summarize } from './model';

const uses: Record<Use, string> = {
  stock: 'Take from stock',
  prior: 'Already taken',
  outside: 'Outside purchase',
  none: 'Non-stock',
  restock: 'Restock request only',
};

type RowProps = {
  row: PaperLine;
  desk: Desk;
  paper: Paper;
  locked: boolean;
  stockRecorded: boolean;
  change: (patch: Partial<PaperLine>) => void;
};

function StockFields({ row, desk, paper, locked, change }: RowProps) {
  const [filter, setFilter] = useState('');
  const item = desk.items.find((i) => i.id === row.itemId);
  const matches = desk.items.filter((i) =>
    normalize([i.sku, i.name, i.location].join(' ')).includes(normalize(filter)),
  );
  const options = item && !matches.includes(item) ? [item, ...matches] : matches;
  const rules = desk.settings.units.filter((u) => u.itemId === item?.id);
  const unit = rules.find((u) => u.unit === row.unit);
  function pick(itemId: string, unitName?: string) {
    const selected = desk.items.find((i) => i.id === itemId);
    const allowed = desk.settings.units.filter((r) => r.itemId === itemId);
    const rule = unitName
      ? allowed.find((r) => r.unit === unitName)
      : allowed.length === 1
        ? allowed[0]
        : undefined;
    change({
      itemId: selected?.id,
      description: selected?.name || row.description,
      source: selected?.location || '',
      unit: rule?.unit ?? '',
      stockQuantity: rule && counted(row.quantity, rule.factor),
      priorId: undefined,
      priceSource: rule ? 'shop' : 'paper',
      priceCents: rule?.priceCents ?? null,
      costCents: undefined,
      markupBps: undefined,
      waived: false,
    });
  }
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field
          title="Search by SKU or name"
          value={filter}
          disabled={locked}
          type="search"
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Search stock"
        />
        <Choice
          title="Inventory item and source"
          className="sm:col-span-2"
          value={row.itemId ?? ''}
          disabled={locked}
          onChange={(e) => pick(e.target.value)}
        >
          <option value="">Select the exact item</option>
          {options.map((i) => (
            <option key={i.id} value={i.id}>
              {[i.sku, i.name, i.location].filter(Boolean).join(' · ')} · {i.available} on hand
            </option>
          ))}
        </Choice>
      </div>
      {filter && (
        <p className="text-xs text-muted-foreground">
          {matches.length} matching stock {matches.length === 1 ? 'item' : 'items'}. Check the location and balance
          for the item selected.
        </p>
      )}
      {item && (
        <div className="rounded-md bg-muted/60 p-2 text-sm">
          <p className="break-words font-medium">
            {[item.sku, item.name, item.location].filter(Boolean).join(' · ')}
          </p>
          {unit ? (
            <p>
              {item.available} {unit.countUnit} on hand · {row.quantity} {row.unit} ={' '}
              {row.stockQuantity ?? 'Check count'} {unit.countUnit}
            </p>
          ) : rules.length ? (
            <p>Choose the unit written on the paper. Different units can change the price and stock count.</p>
          ) : (
            <p>Missing approved unit. Set this slip aside for parts review.</p>
          )}
        </div>
      )}
      {item && (
        <Choice
          title="Stock unit on paper"
          value={unit?.unit ?? ''}
          disabled={locked}
          onChange={(e) => pick(item.id, e.target.value)}
        >
          {!unit && <option value="">Check the unit</option>}
          {rules.map((r) => (
            <option key={r.unit} value={r.unit}>
              {r.unit} · {r.factor} {r.countUnit} per {r.unit}
            </option>
          ))}
        </Choice>
      )}
      {row.usage === 'prior' && (
        <Choice
          title="Previous stock issue"
          value={row.priorId ?? ''}
          hint="Choose the completed visit above and match its original movement. This won’t deduct again."
          onChange={(e) => change({ priorId: e.target.value || undefined })}
        >
          <option value="">Select a movement</option>
          {desk.priorIssues
            ?.filter(
              (m) =>
                m.itemId === row.itemId &&
                m.quantity === row.stockQuantity &&
                m.workOrderId &&
                m.workOrderId === paper.workOrderId,
            )
            .map((m) => (
              <option key={m.id} value={m.id}>
                {m.reference} · {m.quantity} {unit?.countUnit} · {m.source}
              </option>
            ))}
        </Choice>
      )}
    </>
  );
}

function PriceFields({ row, desk, change }: RowProps) {
  const price = shopPrice(row, desk);
  const manual = row.priceSource !== 'shop' && !row.waived;
  const method = row.waived
    ? 'waived'
    : !manual
      ? 'shop'
      : row.costCents !== undefined || row.markupBps !== undefined
        ? 'markup'
        : 'paper';
  function updateMarkup(costCents?: number, markupBps?: number) {
    change({
      costCents,
      markupBps,
      priceCents:
        costCents != null && markupBps != null ? costCents + Math.round((costCents * markupBps) / 10000) : null,
    });
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Choice
        title="Price source"
        value={method}
        onChange={(e) => {
          const option = e.target.value;
          change({
            priceSource: option === 'markup' ? 'paper' : option,
            waived: option === 'waived',
            priceCents: option === 'shop' ? (price ?? null) : option === 'waived' ? 0 : null,
            costCents: undefined,
            markupBps: option === 'markup' ? 0 : undefined,
          });
        }}
      >
        {price != null && <option value="shop">Shop rate · {money(price)}</option>}
        {price == null && method === 'shop' && (
          <option value="shop" disabled>
            Rate unavailable
          </option>
        )}
        <option value="paper">Approved on paper</option>
        <option value="markup">Cost plus markup</option>
        <option value="waived">Waived</option>
      </Choice>
      {method === 'paper' && (
        <MoneyField
          title={isTime(row.kind) ? 'Hourly rate ($)' : 'Selling price per unit ($)'}
          value={row.priceCents}
          onChange={(priceCents) => change({ priceSource: 'paper', priceCents: priceCents ?? null })}
        />
      )}
      {method === 'markup' && (
        <>
          <MoneyField
            title="Supplier cost per unit ($)"
            value={row.costCents}
            onChange={(v) => updateMarkup(v, row.markupBps)}
          />
          <MoneyField
            title="This job’s markup (%)"
            value={row.markupBps}
            onChange={(v) => updateMarkup(row.costCents, v)}
          />
        </>
      )}
      {method !== 'paper' && (
        <p className="self-end py-2 text-sm">
          {row.priceCents != null ? money(row.priceCents) : 'Price needed'}{' '}
          {isTime(row.kind) ? 'per hour' : 'per unit'}
        </p>
      )}
    </div>
  );
}

function ChargeRow(props: RowProps & { index: number; remove: () => void }) {
  const { row, desk, locked, change, index, remove, paper } = props;
  const material = row.kind === 'part' || row.kind === 'supply';
  const link = row.usage === 'stock' || row.usage === 'prior';
  const unit = desk.settings.units.find((u) => u.itemId === row.itemId && u.unit === row.unit);
  const bill = row.usage !== 'restock' && paper.disposition === 'invoice';
  return (
    <fieldset className="min-w-0 space-y-3 rounded-lg border p-3">
      <legend className="px-1 text-sm font-semibold">
        {index + 1}. {kinds[row.kind]}
      </legend>
      <div className="grid gap-3 sm:grid-cols-2">
        {material && (
          <Choice
            title="Inventory action"
            disabled={locked}
            value={row.usage}
            onChange={(e) => {
              const usage = e.target.value as Use;
              change({
                usage,
                itemId: undefined,
                source: '',
                priorId: undefined,
                stockQuantity: undefined,
                unit: 'each',
                priceCents: null,
                waived: false,
                priceSource: usage === 'restock' ? '' : 'paper',
                costCents: undefined,
                markupBps: undefined,
              });
            }}
          >
            {Object.entries(uses).map(([key, label]) => (
              <option key={key} value={key} disabled={key === 'stock' && props.stockRecorded && !locked}>
                {label}
              </option>
            ))}
          </Choice>
        )}
        <Field
          title={isTime(row.kind) ? 'Minutes' : row.kind === 'mileage' ? 'Miles' : 'Quantity'}
          disabled={locked}
          type="number"
          inputMode={isTime(row.kind) ? 'numeric' : 'decimal'}
          min={0}
          step={isTime(row.kind) ? 1 : 'any'}
          value={row.quantity || ''}
          onChange={(e) => {
            const quantity = Number(e.target.value);
            change({
              quantity,
              stockQuantity: link && unit ? counted(quantity, unit.factor) : undefined,
              priorId: undefined,
            });
          }}
        />
      </div>
      {link && <StockFields {...props} />}
      <Field
        title="Description"
        value={row.description}
        onChange={(e) => change({ description: e.target.value })}
      />
      {material && !link && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field title="Unit" value={row.unit} onChange={(e) => change({ unit: e.target.value })} />
          <Field
            title="Source or vendor"
            value={row.source ?? ''}
            onChange={(e) => change({ source: e.target.value })}
          />
        </div>
      )}
      {bill && (!link || !!unit) && <PriceFields {...props} />}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
        <span className="text-sm font-medium tabular-nums">
          {row.usage === 'restock'
            ? 'Request only · No charge or stock change'
            : bill
              ? hasUnknownPrice(row)
                ? 'Price needed'
                : 'Line total ' + money(lineCents(row))
              : 'No new customer charge'}
        </span>
        {locked ? (
          <span className="text-xs">Stock recorded</span>
        ) : (
          <Button size="sm" variant="ghost" aria-label={'Remove line ' + (index + 1)} onClick={remove}>
            <Trash2 /> Remove
          </Button>
        )}
      </div>
    </fieldset>
  );
}

export function Charges({
  desk,
  slip,
  patch,
}: {
  desk: Desk;
  slip: Slip;
  patch: (fields: Partial<Paper>) => void;
}) {
  const p = slip.paper;
  const totals = summarize(p);
  const invoice = p.disposition === 'invoice';
  const referenceNeeded = p.lines.some((l) => l.usage !== 'restock' && (l.priceSource === 'paper' || l.waived));
  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
      <Heading step="3">Labor, parts and billing</Heading>
      <StockHistory slip={slip} desk={desk} />
      {!!slip.moves?.length && (
        <div className="rounded-md border border-success/40 bg-success/5 p-3 text-sm">
          <strong>Stock already recorded</strong>
          <p>Usage is locked. You can still complete billing without taking these parts again.</p>
          {slip.moves.map((m) => {
            const item = desk.items.find((i) => i.id === m.itemId);
            return (
              <p key={m.lineId}>
                {item?.sku || item?.name || 'Stock'} · {m.before} → {m.after}
              </p>
            );
          })}
        </div>
      )}
      <Choice
        title="Customer billing"
        value={p.disposition}
        onChange={(e) => patch({ disposition: e.target.value as Paper['disposition'] })}
      >
        <option value="invoice">Needs a new invoice</option>
        <option value="internal">Internal or warranty · No customer charge</option>
        <option value="billed">Already billed</option>
      </Choice>
      {p.lines.map((row, i) => (
        <ChargeRow
          key={row.id}
          row={row}
          index={i}
          desk={desk}
          paper={p}
          stockRecorded={!!slip.moves?.length}
          locked={!!slip.moves?.some((m) => m.lineId === row.id)}
          change={(fields) => patch({ lines: p.lines.map((l) => (l.id === row.id ? { ...l, ...fields } : l)) })}
          remove={() => patch({ lines: p.lines.filter((l) => l.id !== row.id) })}
        />
      ))}
      <div>
        <h3 className="mb-2 text-sm font-medium">Add a line</h3>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(kinds) as ChargeKind[]).map((k) => (
            <Button
              key={k}
              size="sm"
              variant="outline"
              onClick={() => {
                const row = addLine(k, desk);
                if (row.usage === 'stock' && slip.moves?.length) row.usage = 'none';
                patch({ lines: [...p.lines, row] });
              }}
            >
              <Plus aria-hidden="true" />
              {kinds[k]}
            </Button>
          ))}
        </div>
      </div>
      {invoice && (
        <div className="rounded-lg bg-muted/60 p-3 text-sm">
          <div className="flex items-center justify-between gap-3">
            <span>{totals.missing ? 'Priced lines only' : 'Subtotal before tax'}</span>
            <strong className="text-xl tabular-nums">{money(totals.cents)}</strong>
          </div>
          {totals.missing > 0 && <p>{totals.missing} missing prices</p>}
          {totals.difference !== null && (
            <p className={totals.difference ? 'text-destructive' : ''} role="status">
              {totals.difference
                ? money(Math.abs(totals.difference)) +
                  (totals.difference < 0 ? ' below' : ' above') +
                  ' the approved amount.'
                : 'Matches the approved amount.'}
            </p>
          )}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {invoice && (
          <>
            <Field
              title="Invoice date"
              type="date"
              value={p.invoiceDate ?? ''}
              onChange={(e) => patch({ invoiceDate: e.target.value })}
            />
            <Field
              title="Due date"
              type="date"
              value={p.dueDate ?? ''}
              onChange={(e) => patch({ dueDate: e.target.value })}
            />
            <MoneyField
              title="Approved subtotal before tax ($)"
              value={p.approvedCents}
              onChange={(approvedCents) => patch({ approvedCents })}
            />
            <MoneyField
              title="Approval limit with tax ($)"
              value={p.ceilingCents}
              onChange={(ceilingCents) => patch({ ceilingCents })}
            />
          </>
        )}
        <Field title="Purchase order" value={p.po ?? ''} onChange={(e) => patch({ po: e.target.value })} />
        <Field
          title={p.disposition === 'billed' ? 'Previous invoice number' : 'Related paper number'}
          value={p.related ?? ''}
          onChange={(e) => patch({ related: e.target.value })}
        />
      </div>
      <Field
        title="Approval or review evidence"
        hint={
          referenceNeeded && invoice
            ? 'Required for manual prices, markups and waivers.'
            : 'Include the reason for any cleared hold.'
        }
        value={p.reviewNote ?? ''}
        onChange={(e) => patch({ reviewNote: e.target.value })}
      />
    </section>
  );
}
