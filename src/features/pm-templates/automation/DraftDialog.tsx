import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { WORK_ORDER_TITLE_LIMIT } from '@/features/work-orders/schemas/workOrderSchema';
import { type Schedule, useDraftChange } from './pmDrafts';

export type Mode = 'save' | 'submit' | 'remove' | 'pause' | 'resume';
const labels = {
  save: 'Enable automatic drafts', submit: 'Submit work order', pause: 'Pause drafts',
  resume: 'Resume drafts', remove: 'Remove automation',
};
const guidance = {
  pause: 'This removes the pending draft. The next check after you resume will recreate it if service is still due.',
  resume: 'Check the current schedule now and generate a draft if service is due.',
  remove: 'Remove the automatic draft settings and any pending draft. Your PM interval and submitted work orders will stay in place.',
  submit: 'Review the work below. Submitting creates one unassigned work order with a fresh copy of this checklist.',
};

export function DraftDialog({ org, rule: initialRule, mode, close }: {
  org: string; rule: Schedule; mode: Mode; close: () => void;
}) {
  // A background refresh must never substitute a different draft while this one is open.
  const [rule] = useState(initialRule);
  const [date, setDate] = useState(rule.lastDate);
  const [meter, setMeter] = useState(String(rule.lastHours ?? ''));
  const [extra, setExtra] = useState(String(rule.extraValue ?? ''));
  // Only shorten generated titles from older drafts. Preserve manual edits for correction.
  const [title, setTitle] = useState(() => Array.from(rule.title ?? '').slice(0, WORK_ORDER_TITLE_LIMIT).join(''));
  const titleLength = Array.from(title).length;
  const tooLong = titleLength > WORK_ORDER_TITLE_LIMIT;
  const [scope, setScope] = useState(rule.description ?? '');
  const invalidDraft = mode === 'submit' && (tooLong || !title.trim() || !scope.trim());
  const change = useDraftChange(org, rule.equipmentId, close);
  const other = rule.intervalType === 'days' ? 'hours' : 'days';
  const label = mode === 'save' && rule.configured ? 'Save and enable' : labels[mode];
  return (
    <Dialog open onOpenChange={open => { if (!open && !change.isPending) close(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <form className="space-y-4 text-sm" onSubmit={event => {
          event.preventDefault();
          if (change.isPending || invalidDraft) return;
          if (mode === 'save') {
            change.mutate({ action: mode, params: {
              lastPmId: rule.lastPmId, templateId: rule.templateId, intervalType: rule.intervalType, intervalValue: rule.intervalValue,
              baselineDate: date, baselineHours: meter ? Number(meter) : null, extraValue: extra ? Number(extra) : null,
            } });
          } else if (mode === 'submit') {
            change.mutate({ action: mode, params: { draftId: rule.draftId, title, description: scope } });
          } else change.mutate({ action: mode });
        }}>
          <DialogHeader>
            <DialogTitle>{mode === 'submit' ? 'Review PM draft' : mode === 'save' ? 'Automatic PM drafts' : label}</DialogTitle>
            <DialogDescription>{rule.equipmentName} · {rule.template}</DialogDescription>
          </DialogHeader>
          {mode === 'save' ? (
            <>
              <p>Every <strong>{rule.intervalValue} {rule.intervalType}</strong> under the current PM schedule. You can add a second limit. The first one reached creates a single draft for review in Work Orders.</p>
              <label htmlFor="pm-auto-other" className="block font-medium">Also due after ({other}, optional)
                <Input id="pm-auto-other" className="mt-1" type="number" inputMode="numeric" min={1} max={100000} step={1}
                  placeholder={other === 'days' ? 'e.g. 90' : 'e.g. 250'} value={extra} onChange={e => setExtra(e.target.value)} />
              </label>
              <fieldset className="space-y-3">
                <legend className="font-medium">{rule.fromHistory ? 'Last completed service' : 'Starting point for the first draft'}</legend>
                <p className="text-muted-foreground">{rule.fromHistory
                  ? rule.meterFromHistory ? 'These values come from the latest completed PM using this template.'
                    : 'The last PM has no meter reading. Enter the hours at service to use an hour limit.'
                  : 'No completed PM for this template. Confirm when service was last performed and the meter reading then.'}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label htmlFor="pm-auto-date">Service date (UTC)
                    <Input id="pm-auto-date" className="mt-1" required type="date" value={date} readOnly={rule.fromHistory}
                      min="1900-01-01" max={new Date().toISOString().slice(0, 10)} onChange={e => setDate(e.target.value)} />
                  </label>
                  <label htmlFor="pm-auto-meter">Meter at service (h)
                    <Input id="pm-auto-meter" className="mt-1" type="number" min={0} max={rule.meter ?? undefined} step="any"
                      required={rule.intervalType === 'hours' || !!extra} inputMode="decimal" readOnly={rule.meterFromHistory}
                      value={meter} onChange={e => setMeter(e.target.value)} />
                  </label>
                </div>
              </fieldset>
              <p className="text-xs text-muted-foreground">Checked every 15 minutes and when you open the queue. Only an administrator or owner can submit a draft.</p>
            </>
          ) : <p>{guidance[mode]}</p>}
          {mode === 'submit' && (
            <>
              <label htmlFor="pm-auto-title" className="block font-medium">Work order title
                <Input id="pm-auto-title" className="mt-1" required value={title} onChange={e => setTitle(e.target.value)}
                  aria-invalid={tooLong} aria-describedby="pm-auto-title-count" />
              </label>
              <p id="pm-auto-title-count" className={tooLong ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}
                aria-live="polite">
                {tooLong ? 'Shorten the title. ' : ''}{titleLength} of {WORK_ORDER_TITLE_LIMIT} characters
              </p>
              <label htmlFor="pm-auto-scope" className="block font-medium">Scope
                <Textarea id="pm-auto-scope" className="mt-1" required rows={4} maxLength={2000} value={scope} onChange={e => setScope(e.target.value)} />
              </label>
            </>
          )}
          {change.isError && <p role="alert" className="text-destructive">
            Could not save. Check your connection, the service readings and whether this draft is still current.
          </p>}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={change.isPending} onClick={close}>Cancel</Button>
            <Button type="submit" variant={mode === 'remove' ? 'destructive' : 'default'}
              disabled={change.isPending || invalidDraft}>
              {change.isPending ? 'Saving…' : label}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
