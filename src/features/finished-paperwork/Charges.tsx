import { formatInTimeZone } from 'date-fns-tz';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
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
import { LineEvidence, PercentFields, Suggestions } from './Suggestions';
import { billingDates, paymentTerms } from './dispatch';
import { suggestedPrior } from './proposal';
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
  const previous = suggestedPrior(row, paper, desk);
  const item = desk.items.find((i) => i.id === row.itemId);
  const matches = desk.items.filter((i) =>
    normalize([i.sku, i.name, i.location].join(' ')).includes(normalize(filter)),
  );
  const options = item && !matches.includes(item) ? [item, ...matches] : matches;
  const rules = desk.settings.units.filter((u) => u.itemId === item?.id);
  const unit = rules.find((u) => u.unit === row.unit);
  const history =
    desk.priorIssues?.filter(
      (m) => m.itemId === row.itemId && m.workOrderId === paper.workOrderId && !!paper.workOrderId,
    ) ?? [];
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
      {previous && (
        <div className="space-y-2 rounded-md border p-3 text-sm">
          <p className="font-semibold">Possible earlier issue · {previous.item.sku}</p>
          <p>
            {previous.movement.reference} · {previous.movement.quantity} {previous.rule.countUnit} ·{' '}
            {previous.movement.source}
            {previous.movement.before != null &&
              previous.movement.after != null &&
              ' · ' + previous.movement.before + ' → ' + previous.movement.after}
          </p>
          {previous.movement.sourceVerified ? (
            <>
              <p>Review the original withdrawal. Matching it leaves stock unchanged.</p>
              <Button
                size="sm"
                disabled={locked}
                variant="outline"
                onClick={() =>
                  change({
                    itemId: previous.item.id,
                    unit: previous.rule.unit,
                    stockQuantity: previous.stockQuantity,
                    source: previous.movement.source,
                    priorId: previous.movement.id,
                    priceSource: 'shop',
                    priceCents: previous.rule.priceCents,
                    needsReview: true,
                  })
                }
              >
                Match earlier issue
              </Button>
            </>
          ) : (
            <p>The original bin is unverified. Select the item and issue below, then record the bin proof.</p>
          )}
        </div>
      )}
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
              {row.stockQuantity != null &&
                row.usage === 'stock' &&
                !locked &&
                ' · ' + (item.available - row.stockQuantity) + ' left after this line'}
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
      {!!history.length && (
        <div className="space-y-1 rounded-md border p-3 text-sm">
          <strong>Previous movements on this visit</strong>
          {history.map((m) => (
            <p key={m.id}>
              {m.source} · {m.quantity} already taken{' '}
              {m.before != null && m.after != null ? ' · ' + m.before + ' → ' + m.after : ''}
              {m.eligible === false ? ' · Already linked or returned' : ''}
            </p>
          ))}
        </div>
      )}
      {row.usage === 'prior' && history.some((m) => m.id === row.priorId && m.sourceVerified === false) && (
        <Field
          title="Original bin proof"
          value={row.evidence?.split('Bin proof · ')[1] ?? ''}
          hint="Enter the issue receipt or count record that confirms the original location."
          onChange={(e) =>
            change({ evidence: (row.evidence?.split('Bin proof · ')[0] ?? '') + 'Bin proof · ' + e.target.value })
          }
        />
      )}
      {row.usage === 'prior' && (
        <Choice
          title="Previous stock issue"
          value={row.priorId ?? ''}
          hint="Choose the completed visit above and match its original movement. This won’t deduct again."
          onChange={(e) =>
            change({
              priorId: e.target.value || undefined,
              source: history.find((m) => m.id === e.target.value)?.source ?? item?.location,
            })
          }
        >
          <option value="">Select a movement</option>
          {desk.priorIssues
            ?.filter(
              (m) =>
                m.eligible !== false &&
                m.itemId === row.itemId &&
                m.quantity === row.stockQuantity &&
                m.workOrderId &&
                m.workOrderId === paper.workOrderId,
            )
            .map((m) => (
              <option key={m.id} value={m.id}>
                {m.reference} · {m.quantity} {unit?.countUnit} · {m.source} · {m.id.slice(0, 8)}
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
        {row.kind !== 'credit' && <option value="markup">Cost plus markup</option>}
        {row.kind !== 'credit' && <option value="waived">Waived</option>}
      </Choice>
      {method === 'paper' && (
        <MoneyField
          title={
            row.kind === 'credit'
              ? 'Credit amount ($)'
              : isTime(row.kind)
                ? 'Hourly rate ($)'
                : 'Selling price per unit ($)'
          }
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
  const [editing, setEditing] = useState(false);
  const material = row.kind === 'part' || row.kind === 'supply';
  const link = row.usage === 'stock' || row.usage === 'prior';
  const unit = desk.settings.units.find((u) => u.itemId === row.itemId && u.unit === row.unit);
  const bill = row.usage !== 'restock' && paper.disposition === 'invoice';
  if (
    row.needsReview === false &&
    row.priceSource === 'shop' &&
    row.priceCents === shopPrice(row, desk) &&
    !editing
  ) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
        <div className="min-w-0 flex-1 break-words">
          <p className="font-medium">
            {index + 1}. {row.description} · {row.quantity} {row.unit}
          </p>
          <p className="text-muted-foreground">
            {row.source && row.source + ' · '}Shop rate · {bill ? money(lineCents(row)) : 'No customer charge'}
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
          Edit line {index + 1}
        </Button>
      </div>
    );
  }
  return (
    <fieldset className="min-w-0 space-y-3 rounded-lg border p-3">
      <legend className="px-1 text-sm font-semibold">
        {index + 1}. {kinds[row.kind]}
      </legend>
      <LineEvidence {...props} />
      <div className="grid gap-3 sm:grid-cols-2">
        {material && (
          <Choice
            title="Inventory action"
            disabled={locked || row.priorRequired || row.percentBps != null}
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
          disabled={locked || row.kind === 'credit' || row.percentBps != null}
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
        hint={bill && row.usage === 'outside' ? 'Customers see this on the invoice. Leave out supplier costs and markup.' : undefined}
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
      {bill && row.percentBps != null ? (
        <PercentFields {...props} />
      ) : (
        bill && (!link || !!unit) && <PriceFields {...props} />
      )}
      {bill && row.usage === 'none' && (row.kind === 'supply' || row.kind === 'fee') && (
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            change({
              percentBps: row.percentBps == null ? 0 : undefined,
              base: undefined,
              priceCents: null,
              priceSource: 'paper',
              waived: false,
              quantity: 1,
              markupBps: undefined,
              costCents: undefined,
            })
          }
        >
          {row.percentBps == null ? 'Use a percentage' : 'Use a fixed price'}
        </Button>
      )}
      {row.needsReview && (
        <Button
          variant="outline"
          size="sm"
          disabled={
            row.quantity <= 0 ||
            !row.description.trim() ||
            (link && (!row.itemId || !row.stockQuantity || !unit)) ||
            (row.usage === 'prior' && !row.priorId) ||
            (row.percentBps != null && (!row.base || !row.priceCents))
          }
          onClick={() => {
            change({ needsReview: false });
            setEditing(false);
          }}
        >
          Confirm line {index + 1}
        </Button>
      )}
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
          <Button
            size="sm"
            variant="ghost"
            aria-label={'Remove line ' + (index + 1)}
            disabled={row.priorRequired}
            onClick={remove}
          >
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
  const { timeZone } = useFormatTimestamp();
  const { ownerTerms, terms } = paymentTerms(desk, p);
  function applyTerms() {
    if (!terms) return;
    patch(billingDates(p.invoiceDate || formatInTimeZone(new Date(), timeZone, 'yyyy-MM-dd'), Number(terms)));
  }
  const totals = summarize(p);
  const invoice = p.disposition === 'invoice';
  const referenceNeeded = p.lines.some((l) => l.usage !== 'restock' && (l.priceSource === 'paper' || l.waived));
  return (
    <section id="paperwork-charges" className="scroll-mt-20 space-y-4 rounded-xl border bg-card p-4 sm:p-5">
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
      <Suggestions paper={p} patch={patch} desk={desk} />
      {p.lines.map((row, i) => (
        <ChargeRow
          key={row.id}
          row={row}
          index={i}
          desk={desk}
          paper={p}
          stockRecorded={!!slip.moves?.length}
          locked={!!slip.moves?.some((m) => m.lineId === row.id)}
          change={(fields) =>
            patch({
              lines: p.lines.map((l) =>
                l.id === row.id
                  ? {
                      ...l,
                      ...fields,
                      ...(l.needsReview != null &&
                      fields.needsReview == null &&
                      !slip.moves?.some((m) => m.lineId === l.id)
                        ? { needsReview: true }
                        : {}),
                    }
                  : l,
              ),
            })
          }
          remove={() => patch({ lines: p.lines.filter((l) => l.id !== row.id) })}
        />
      ))}
      <div>
        <h3 className="mb-2 text-sm font-medium">Add a line</h3>
        {p.lines.length >= 250 && (
          <p role="status" className="mb-2 text-sm">This slip holds 250 lines. Remove a line or start another slip to add more.</p>
        )}
        <div className="flex flex-wrap gap-2">
          {(Object.keys(kinds) as ChargeKind[]).map((k) => (
            <Button
              key={k}
              size="sm"
              variant="outline"
              disabled={p.lines.length >= 250}
              onClick={() => {
                const row = addLine(k, desk);
                if (row.kind === 'credit') row.description = 'Core return';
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
            {(!p.invoiceDate || (terms && !p.dueDate)) && (
              <div className="flex flex-wrap gap-2 sm:col-span-2">
                {!p.invoiceDate && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => patch({ invoiceDate: formatInTimeZone(new Date(), timeZone, 'yyyy-MM-dd') })}
                  >
                    Invoice today
                  </Button>
                )}
                {terms && !p.dueDate && (
                  <Button size="sm" variant="outline" onClick={applyTerms}>
                    {p.invoiceDate ? 'Use Net ' : 'Invoice today · Net '}
                    {terms}
                    {ownerTerms ? ' approved by owner' : ' from paper'}
                  </Button>
                )}
              </div>
            )}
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
              title={slip.approval ? 'Separate paper approval before tax ($)' : 'Approved subtotal before tax ($)'}
              value={p.approvedCents}
              onChange={(approvedCents) => patch({ approvedCents })}
            />
            <MoneyField
              title={
                p.ceilingIncludesTax === false ? 'Approval limit before tax ($)' : 'Approval limit with tax ($)'
              }
              value={p.ceilingCents}
              onChange={(ceilingCents) => patch({ ceilingCents })}
            />
            {p.ceilingCents != null && (
              <Choice
                title="Limit applies to"
                value={p.ceilingIncludesTax === false ? 'subtotal' : 'total'}
                onChange={(e) => patch({ ceilingIncludesTax: e.target.value === 'total' })}
              >
                <option value="total">Total including tax</option>
                <option value="subtotal">Subtotal before tax only</option>
              </Choice>
            )}
            <Choice
              title="Customer tax status on paper"
              value={p.taxTreatment ?? ''}
              hint="QuickBooks will check this against its customer record."
              onChange={(e) => patch({ taxTreatment: (e.target.value || undefined) as Paper['taxTreatment'] })}
            >
              <option value="">Check QuickBooks</option>
              <option value="taxable">Taxable</option>
              <option value="exempt">Exempt</option>
            </Choice>
          </>
        )}
        <Field title="Purchase order" value={p.po ?? ''} onChange={(e) => patch({ po: e.target.value })} />
        <Field
          title={p.disposition === 'billed' ? 'Previous invoice number' : 'Related paper number'}
          value={p.related ?? ''}
          onChange={(e) => patch({ related: e.target.value })}
        />
      </div>
      {p.source?.labor_and_billing_notes && (
        <p className="whitespace-pre-wrap rounded-md bg-muted p-3 text-sm">
          Paper · {p.source.labor_and_billing_notes} {p.source.invoice_status_note}
        </p>
      )}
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
