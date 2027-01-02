import { useState } from 'react';
import { Copy, Mail, MessageSquare, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { WorkOrderCost } from '../types/workOrderCosts';
import { money, quoteLine, lineTotal, type LineDraft } from './pricing';
import type { Estimate } from './api';

const blank = { description: '', quantity: '1', price: '' };

function fromCharges(costs: WorkOrderCost[]) {
  return costs.map(cost => ({
    sourceId: cost.id, description: cost.description, quantity: String(cost.quantity), price: (cost.unit_price_cents / 100).toFixed(2),
  }));
}

export function ShareEstimate({ token, close }: { token: string; close: () => void }) {
  const [copied, setCopied] = useState(false);
  const url = window.location.origin + '/estimate#' + token;
  const message = encodeURIComponent('Please review and sign your repair estimate within 7 days. Keep this link private. ' + url);
  return (
    <Dialog open onOpenChange={close}>
      <DialogContent data-clarity-mask="true">
        <DialogHeader>
          <DialogTitle>Share the estimate</DialogTitle>
          <DialogDescription>Anyone with this link can respond once within 7 days. Send it only to the person authorized to approve this work.</DialogDescription>
        </DialogHeader>
        <Input readOnly value={url} aria-label="Private estimate link" onFocus={event => event.target.select()} />
        <div className="flex flex-wrap gap-2">
          <Button onClick={async () => {
            try { await navigator.clipboard.writeText(url); setCopied(true); }
            catch { document.querySelector<HTMLInputElement>('[aria-label="Private estimate link"]')?.select(); }
          }}><Copy className="size-4" />{copied ? 'Copied' : 'Copy link'}</Button>
          <Button variant="outline" asChild><a href={'mailto:?subject=Repair%20estimate&body=' + message}><Mail className="size-4" />Email</a></Button>
          <Button variant="outline" asChild><a href={'sms:?body=' + message}><MessageSquare className="size-4" />Text</a></Button>
        </div>
        <p className="text-sm text-muted-foreground">Email and Text open your usual app. Copy the link before closing. To replace it later, withdraw this estimate and issue a revision.</p>
        <Button variant="outline" onClick={close}>Done</Button>
      </DialogContent>
    </Dialog>
  );
}

export function EstimateDraft({ costs, previous, busy, onClose, onIssue }: {
  costs: WorkOrderCost[]; previous?: Estimate; busy: boolean; onClose: () => void;
  onIssue: (input: { revision: number; scope: string; lines: NonNullable<ReturnType<typeof quoteLine>>[] }) => void;
}) {
  const [scope, setScope] = useState(previous?.scope ?? '');
  const [rows, setRows] = useState<LineDraft[]>(() => previous?.lines.map(line => ({
    description: line.description, quantity: String(line.quantity), price: (line.cents / 100).toFixed(2),
  })) ?? [blank]);
  const [checked, setChecked] = useState(false);
  const lines = rows.map(quoteLine).filter(line => line !== null);
  const total = lines.reduce((sum, line) => sum + lineTotal(line), 0);
  const valid = scope.trim().length > 0 && lines.length === rows.length && total > 0 && total <= 2147483647;

  function change(next: LineDraft[]) {
    setRows(next);
    setChecked(false);
  }

  function patch(index: number, draft: Partial<LineDraft>) {
    change(rows.map((line, i) => i === index ? { ...line, ...draft, sourceId: undefined } : line));
  }

  return (
    <Dialog open onOpenChange={() => { if (!busy) onClose(); }}>
      <DialogContent size="lg" className="max-h-[92dvh] overflow-y-auto" data-clarity-mask="true">
        <DialogHeader>
          <DialogTitle>{previous ? 'Revise estimate' : 'New repair estimate'}</DialogTitle>
          <DialogDescription>Only the scope and items you review here go to the customer. This does not change stock or record charges.</DialogDescription>
        </DialogHeader>
        <fieldset className="min-w-0 space-y-4" disabled={busy}>
          <label htmlFor="repair-scope" className="grid min-w-0 gap-2 text-sm font-medium">Scope of work
            <Textarea id="repair-scope" placeholder="Describe the unit and the work to authorize" maxLength={1500} value={scope}
              onChange={event => { setScope(event.target.value); setChecked(false); }} />
          </label>
          {rows.map((row, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2 rounded-md border p-3 sm:grid-cols-[minmax(0,1fr)_5rem_7rem_auto]">
              <label htmlFor={'repair-line-' + i} className="col-span-3 grid min-w-0 gap-2 text-xs font-medium sm:col-span-1">Item {i + 1}
                <Input id={'repair-line-' + i} value={row.description} maxLength={300} placeholder="Part or labor"
                  onChange={event => patch(i, { description: event.target.value })} />
              </label>
              <label htmlFor={'repair-quantity-' + i} className="grid min-w-0 gap-2 text-xs font-medium">Qty / hours
                <Input id={'repair-quantity-' + i} inputMode="decimal" value={row.quantity} onChange={event => patch(i, { quantity: event.target.value })} />
              </label>
              <label htmlFor={'repair-price-' + i} className="grid min-w-0 gap-2 text-xs font-medium">Unit price ($)
                <Input id={'repair-price-' + i} inputMode="decimal" placeholder="0.00" value={row.price} onChange={event => patch(i, { price: event.target.value })} />
              </label>
              <Button variant="ghost" size="icon" aria-label={'Remove item ' + (i + 1)} disabled={rows.length === 1}
                onClick={() => change(rows.filter((_, index) => index !== i))}><Trash2 className="size-4" /></Button>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={rows.length >= 60} onClick={() => change([...rows, blank])}><Plus className="size-4" />Add item</Button>
            {costs.length > 0 && (
              <Button variant="outline" disabled={costs.length > 60}
                onClick={() => change(fromCharges(costs))}>Replace with saved charges ({costs.length})</Button>
            )}
          </div>
          <div className="flex justify-between border-t pt-4 font-semibold"><span>Estimate total</span><span>{money(total)}</span></div>
          {!valid && <p className="text-sm text-muted-foreground">Enter a scope, an item name, a positive quantity and a unit price for each row. Use up to two decimals. The total must be positive.</p>}
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-1 shrink-0 accent-primary" checked={checked} disabled={!valid}
              onChange={event => setChecked(event.target.checked)} />
            I reviewed the wording and prices for the customer and removed any internal notes.
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button disabled={!checked || !valid} onClick={() => onIssue({ revision: previous?.revision ?? 0, scope: scope.trim(), lines })}>
              {busy ? 'Creating…' : 'Create approval link'}
            </Button>
          </div>
        </fieldset>
      </DialogContent>
    </Dialog>
  );
}
