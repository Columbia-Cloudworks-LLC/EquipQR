import { useState } from 'react';
import { CircleDollarSign, Plus, Trash2, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { CoreRows } from './Cores';
import { useRepairs } from './api';
import { calendarDate, hundredths, money, parseTiers, sellingPrice, type PriceDraft, type Tier } from './pricing';

function TierEditor({ existing, busy, onClose, onSave }: {
  existing: Tier[]; busy: boolean; onClose: () => void; onSave: (tiers: Tier[]) => void;
}) {
  const [rows, setRows] = useState<PriceDraft[]>(() => existing.map(row => ({
    cost: (row.from / 100).toFixed(2), markup: String(row.bps / 100),
  })));
  const [sample, setSample] = useState('100.00');
  const tiers = parseTiers(rows);
  const unit = hundredths(sample);
  const preview = tiers && unit >= 0 && unit <= 99999999 ? sellingPrice(unit, tiers) : null;
  function patch(index: number, draft: Partial<PriceDraft>) {
    setRows(rows.map((row, i) => i === index ? { ...row, ...draft } : row));
  }

  return (
    <Dialog open onOpenChange={() => { if (!busy) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto" data-clarity-mask="true">
        <DialogHeader>
          <DialogTitle>Parts pricing</DialogTitle>
          <DialogDescription>
            Set a markup for each unit cost range. A range starts at the amount shown and ends where the next one starts.
            Only new inventory charges change. Saved charges and signed estimates stay the same.
          </DialogDescription>
        </DialogHeader>
        {rows.length === 0 && <p className="text-sm">No tiers. New parts use their inventory cost.</p>}
        {rows.map((row, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
            <label htmlFor={'repair-floor-' + i} className="min-w-0 space-y-1 text-sm font-medium">From ($)
              <Input id={'repair-floor-' + i} inputMode="decimal" value={row.cost} readOnly={i === 0} onChange={event => patch(i, { cost: event.target.value })} />
            </label>
            <label htmlFor={'repair-bps-' + i} className="min-w-0 space-y-1 text-sm font-medium">Markup (%)
              <Input id={'repair-bps-' + i} inputMode="decimal" value={row.markup} onChange={event => patch(i, { markup: event.target.value })} />
            </label>
            <Button size="icon" variant="ghost" aria-label={'Remove tier ' + (i + 1)} disabled={i === 0 && rows.length > 1}
              onClick={() => setRows(rows.filter((_, index) => i !== index))}><Trash2 className="size-4" /></Button>
          </div>
        ))}
        <Button variant="outline" disabled={rows.length >= 12}
          onClick={() => setRows([...rows, { cost: rows.length ? '' : '0.00', markup: '' }])}>
          <Plus className="size-4" />Add tier
        </Button>
        {!tiers && <p role="alert" className="text-sm text-destructive">Enter increasing costs and markups from 0 to 1,000%. Use up to two decimals.</p>}
        <div className="flex items-end justify-between gap-3 rounded-lg bg-muted p-3">
          <label htmlFor="repair-example" className="min-w-0 flex-1 space-y-1 text-sm font-medium">Test cost ($)
            <Input id="repair-example" inputMode="decimal" className="bg-background" value={sample} onChange={event => setSample(event.target.value)} />
          </label>
          <div aria-live="polite" className="shrink-0 text-right text-sm">
            <p>{preview ? preview.bps / 100 + '% markup' : 'Charge'}</p>
            <p className="text-lg font-semibold tabular-nums">{preview ? money(preview.cents) : '—'}</p>
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button disabled={!tiers || busy} onClick={() => { if (tiers) onSave(tiers); }}>
            {existing.length && !rows.length ? 'Disable markup' : 'Save pricing'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function PartsDesk({ org }: { org: string }) {
  const { query, mutation } = useRepairs(org);
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [lateOnly, setLateOnly] = useState(false);
  if (!query.data) {
    return query.isError ? <Button variant="outline" onClick={() => void query.refetch()}>Retry core charges and pricing</Button> : null;
  }
  const { cores, tiers } = query.data;
  const today = calendarDate(new Date());
  const overdue = cores.filter(core => core.due < today);
  const outstanding = cores.reduce((sum, c) => sum + c.cents, 0);
  const busy = mutation.isPending;

  return (
    <section aria-label="Parts and core returns" className="min-w-0" data-clarity-mask="true">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" className="h-auto flex-wrap px-2" aria-haspopup="dialog" onClick={() => setExpanded(true)}>
          <CircleDollarSign className="size-4" />
          Core returns{cores.length > 0 && ' (' + cores.length + ')'}
          {overdue.length > 0 && <span className="text-destructive">{overdue.length} overdue</span>}
        </Button>
        <Button variant="outline" onClick={() => setEditing(true)}>
          <SlidersHorizontal className="size-4" />Parts pricing
        </Button>
      </div>
      <Dialog open={expanded} onOpenChange={setExpanded}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl" data-clarity-mask="true">
          <DialogHeader>
            <DialogTitle>Core returns</DialogTitle>
            <DialogDescription>{money(outstanding)} open · {overdue.length} overdue</DialogDescription>
          </DialogHeader>
          {cores.length ? (
            <>
              <label className="flex items-center gap-2 py-2 text-sm">
                <input type="checkbox" className="size-4 accent-primary" checked={lateOnly} onChange={event => setLateOnly(event.target.checked)} />
                Overdue only ({overdue.length})
              </label>
              {lateOnly && !overdue.length && <p className="py-2 text-sm text-muted-foreground">No overdue cores.</p>}
              <CoreRows cores={lateOnly ? overdue : cores} showOrder busy={busy}
                advance={change => mutation.mutate(change, {
                  onSuccess: () => toast.success('Core updated'),
                  onError: () => toast.error('Could not update the core. Check the current status and try again.'),
                })} />
            </>
          ) : <p className="py-2 text-sm text-muted-foreground">No outstanding credits. Choose Track core under Itemized Costs on a work order.</p>}
        </DialogContent>
      </Dialog>
      {editing && <TierEditor existing={tiers} busy={busy} onClose={() => setEditing(false)}
        onSave={rows => mutation.mutate({ action: 'save_pricing', params: { tiers: rows } }, {
          onSuccess: () => { setEditing(false); toast.success('Parts pricing saved'); },
          onError: () => toast.error('Could not save pricing. Check your connection and try again.'),
        })} />}
    </section>
  );
}
