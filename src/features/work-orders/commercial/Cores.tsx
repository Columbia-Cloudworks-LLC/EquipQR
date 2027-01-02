import { formatDate } from '@/utils/dateFormatter';
import { defaultUserSettings } from '@/types/settings';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { Change, Core } from './api';
import { calendarDate, hundredths, money } from './pricing';

const stages = ['On machine', 'Pulled', 'Returned to vendor', 'Credit received'];
const next = ['Mark pulled', 'Mark returned', 'Record credit'];

export function CoreRows({ cores, busy, advance, showOrder = false }: {
  cores: Core[]; busy: boolean; advance: (change: Change) => void; showOrder?: boolean;
}) {
  const today = calendarDate(new Date());
  return (
    <ul className="divide-y">
      {cores.map(core => {
        const overdue = core.due < today && core.stage < 3;
        const step = (stage: number) => advance({
          action: 'core', ticket: core.ticket, params: { id: core.id, changedAt: core.changedAt, stage },
        });
        return (
          <li key={core.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
            <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
              <p className="font-medium">{core.part} · {money(core.cents)}</p>
              <p className="text-muted-foreground">{core.vendor} · {stages[core.stage]}</p>
              {core.stage < 3 && (
                <p className={overdue ? 'font-medium text-destructive' : 'text-muted-foreground'}>
                  {overdue ? 'Overdue · ' : ''}{core.stage === 2 ? 'Credit' : 'Return'} due {formatDate(core.due + 'T12:00:00Z', { ...defaultUserSettings, timezone: 'UTC' })}
                </p>
              )}
              {showOrder && <Link to={'/dashboard/work-orders/' + core.ticket} className="block underline underline-offset-2">{core.title}</Link>}
            </div>
            <div className="flex flex-wrap gap-2">
              {core.stage > 0 && (
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => step(core.stage - 1)}
                  aria-label={'Move ' + core.part + ' back to ' + stages[core.stage - 1]} title={'Back to ' + stages[core.stage - 1]}>
                  <Undo2 className="size-4" />Back
                </Button>
              )}
              {core.stage < 3 && (
                <Button variant="outline" size="sm" disabled={busy} onClick={() => step(core.stage + 1)}>
                  {next[core.stage]}<ArrowRight className="size-4" />
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function AddCore({ title, parts, busy, onSave, onClose }: {
  title?: string;
  parts: string[]; busy: boolean; onSave: (change: Change) => void; onClose: () => void;
}) {
  const [part, setPart] = useState('');
  const [vendor, setVendor] = useState('');
  const [charge, setCharge] = useState('');
  const [due, setDue] = useState('');
  const cents = hundredths(charge);
  return (
    <Dialog open onOpenChange={() => { if (!busy) onClose(); }}>
      <DialogContent data-clarity-mask="true" className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Track a core charge</DialogTitle>
          <DialogDescription>
            {title && <strong className="mb-1 block break-words text-foreground">{title}</strong>}
            Track a vendor credit without adding a customer charge.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={event => {
          event.preventDefault();
          onSave({ action: 'core', params: { part: part.trim(), vendor: vendor.trim(), cents, due } });
        }}>
          <label htmlFor="repair-part" className="grid gap-2 text-sm font-medium">Part or assembly
            <Input id="repair-part" list="core-parts" maxLength={160} value={part} onChange={event => setPart(event.target.value)} required />
          </label>
          <datalist id="core-parts">{parts.map((entry, index) => <option key={index} value={entry} />)}</datalist>
          <label htmlFor="repair-vendor" className="grid gap-2 text-sm font-medium">Vendor
            <Input id="repair-vendor" value={vendor} maxLength={120} onChange={event => setVendor(event.target.value)} required />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label htmlFor="repair-amount" className="grid gap-2 text-sm font-medium">Core charge ($)
              <Input id="repair-amount" inputMode="decimal" value={charge} placeholder="0.00" onChange={event => setCharge(event.target.value)} required />
            </label>
            <label htmlFor="repair-due" className="min-w-0 grid gap-2 text-sm font-medium">Due date
              <Input id="repair-due" type="date" className="min-w-0" value={due} onChange={event => setDue(event.target.value)} required />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy || !part.trim() || !vendor.trim() || cents < 1 || cents > 2147483647 || !due}>Save core</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
