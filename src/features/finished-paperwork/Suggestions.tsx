import { useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { lineCents, type Desk, type Paper, type PaperLine } from './contract';
import { Field, Choice, MoneyField } from './Fields';
import { proposeFromNotes } from './importPaper';
import { money, percentageAmount } from './model';
import { packageCount, shopSuggestion, vendorDescription } from './proposal';

interface Props {
  desk: Desk;
  paper: Paper;
  patch: (fields: Partial<Paper>) => void;
}

export function Suggestions({ desk, paper, patch }: Props) {
  const proposal = useMemo(() => proposeFromNotes(paper), [paper]);
  const waiting = paper.lines.filter((l) => l.needsReview);
  const available = waiting.flatMap((line) => {
    const candidate = shopSuggestion(line, desk);
    if (
      !candidate ||
      (candidate.itemId &&
        paper.workOrderId &&
        desk.priorIssues?.some((m) => m.workOrderId === paper.workOrderId && m.itemId === candidate.itemId))
    )
      return [];
    return [candidate];
  });
  const proposed = new Map(available.map((l) => [l.id, l]));
  if (proposal)
    return (
      <section className="space-y-2 rounded-md border bg-muted/40 p-3 text-sm">
        <h3 className="font-semibold">Saved notes include time or parts</h3>
        <p>
          {proposal.lines.length - paper.lines.length} new suggestions · {packageCount(proposal.lines)} materials
          in total. Existing lines and prices stay intact.
        </p>
        <ul className="divide-y">
          {proposal.lines.slice(paper.lines.length).map((l) => (
            <li className="py-1" key={l.id}>
              {l.description} · {l.evidence}
            </li>
          ))}
        </ul>
        <Button size="sm" variant="outline" onClick={() => patch(proposal)}>
          {paper.lines.length ? 'Merge missing suggestions' : 'Propose lines from original notes'}
        </Button>
      </section>
    );
  if (!waiting.length) return null;
  return (
    <section className="space-y-2 rounded-md border bg-muted/40 p-3 text-sm">
      <h3 className="font-semibold">{waiting.length} suggestions to check</h3>
      <p>
        Check the words on the paper against each quantity and price. Confirm any remaining suggestions below.
        These edits only update this draft.
      </p>
      {available.length > 0 && (
        <>
          <ul className="divide-y">
            {available.map((line) => (
              <li key={line.id} className="py-2">
                <p className="break-words text-muted-foreground">“{line.evidence}”</p>
                <strong>
                  {line.quantity} {line.unit} · {line.description}
                </strong>
                {line.itemId && (
                  <p>
                    {desk.items.find((i) => i.id === line.itemId)?.sku} · {line.source} · {line.stockQuantity}{' '}
                    stock units
                  </p>
                )}
                {paper.disposition === 'invoice' && (
                  <p>
                    Shop rate {money(line.priceCents ?? 0)}
                    {line.kind === 'labor' || line.kind === 'travel' ? '/hour' : '/unit'} ·{' '}
                    {money(lineCents(line))}
                  </p>
                )}
              </li>
            ))}
          </ul>
          <Button
            className="h-auto whitespace-normal"
            variant="outline"
            onClick={() => patch({ lines: paper.lines.map((l) => proposed.get(l.id) ?? l) })}
          >
            Confirm {available.length} shop {available.length === 1 ? 'suggestion' : 'suggestions'}
          </Button>
        </>
      )}
    </section>
  );
}

interface LineProps {
  row: PaperLine;
  paper: Paper;
  change: (fields: Partial<PaperLine>) => void;
}

export function PercentFields({ row, paper, change }: LineProps) {
  const result = percentageAmount(paper, row);
  function calculate(fields: Partial<PaperLine>) {
    const charge = percentageAmount(paper, { ...row, ...fields });
    change({ ...fields, quantity: 1, priceSource: 'paper', priceCents: charge?.priceCents ?? null });
  }
  return (
    <div className="space-y-2 rounded-lg border p-3 text-sm">
      <div className="grid gap-2 sm:grid-cols-2">
        <MoneyField
          title="Percentage (%)"
          value={row.percentBps}
          onChange={(v) => calculate({ percentBps: v ?? 0 })}
        />
        <Choice
          title="Percentage applies to"
          value={row.base ?? ''}
          onChange={(e) => calculate({ base: (e.target.value || undefined) as PaperLine['base'] })}
        >
          <option value="">Check the approved base</option>
          <option value="labor">Labor only</option>
          <option value="materials">Parts and supplies</option>
          <option value="subtotal">All charges less credits</option>
        </Choice>
      </div>
      {row.needsReview == null && (
        <Field
          title="Percentage authorization"
          value={row.evidence ?? ''}
          onChange={(e) => change({ evidence: e.target.value })}
          hint="Name the approved base and the supporting record."
        />
      )}
      {result ? (
        <p>
          {(row.percentBps ?? 0) / 100}% × {money(result.cents)} = <strong>{money(result.priceCents)}</strong>
        </p>
      ) : (
        <p>
          Confirm the base and price all included lines first. Waivers, restock requests and other percentages are
          excluded.
        </p>
      )}
      {result && result.priceCents !== row.priceCents && (
        <Button size="sm" variant="outline" onClick={() => calculate({})}>
          Update calculated charge
        </Button>
      )}
    </div>
  );
}

export function LineEvidence({ row, change }: LineProps) {
  if (row.kind === 'credit')
    return (
      <Field
        title="Returned core and receipt"
        value={row.evidence ?? ''}
        hint="Enter the return reference and matching part. This reduces the bill without putting stock back."
        onChange={(e) => change({ evidence: e.target.value })}
      />
    );
  if (!row.evidence && !row.includedPieces) return null;
  const count = /^(\d+)\s*x\s/i.exec(row.includedPieces ?? '')?.[1];
  const multiple = count && Number(count) > 1 && packageCount([row]) === 1;
  const suggested = vendorDescription(row.includedPieces ?? '', row.unit);
  return (
    <div className="space-y-1 rounded-md bg-muted/60 p-3 text-sm">
      <p className="font-medium">{row.needsReview ? 'Compare with paper' : 'Source on paper'}</p>
      <p className="break-words">“{row.evidence}”</p>
      {row.source && (
        <p>
          {row.itemId ? 'Selected location' : 'Source'} · {row.source}
        </p>
      )}
      {row.priorRequired && (
        <p>
          The note reports an earlier stock movement. Match the original. A missing movement needs review by the
          stock lead.
        </p>
      )}
      {row.includedPieces && (
        <>
          <p className="font-medium">Included · {row.includedPieces}</p>
          {row.unit === 'lot' && (
            <p>One vendor amount covers the lot. Confirm this interpretation against the receipt.</p>
          )}
          {row.usage === 'outside' && row.description === 'Vendor lot' && suggested && (
            <Button size="sm" variant="outline" onClick={() => change({ description: suggested })}>
              Use included items as description
            </Button>
          )}
          {multiple && row.usage === 'outside' && (
            <Choice
              title="Vendor cost covers"
              value={row.unit === 'lot' ? 'lot' : 'each'}
              onChange={(e) => {
                const unit = e.target.value;
                change({
                  unit,
                  quantity: unit === 'lot' ? 1 : Number(count),
                  description:
                    row.description === suggested
                      ? vendorDescription(row.includedPieces ?? '', unit)
                      : row.description,
                });
              }}
            >
              <option value="lot">All {count} pieces together</option>
              <option value="each">Each piece separately</option>
            </Choice>
          )}
        </>
      )}
    </div>
  );
}
