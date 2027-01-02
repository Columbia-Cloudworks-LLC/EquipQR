import { FinanceLink } from '@/features/financing/FinanceLink';
import { TransportLink } from '@/features/transport/TransportLink';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, CircleAlert, LockKeyhole } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { kinds, uses } from '@/features/equipment/utils/classification';
import { caption } from '@/features/private-evidence/model';
import { equipment, equipmentWorkingHours, workOrders } from '@/lib/queryKeys';
import { manage } from './api';
import { rentalActions, allowed, path, stages, update, type Action, type Edit, type Rental, type Sheets } from './model';
import { Inspections, panel, Settlement, Terms } from './Forms';
import { Evidence } from './Evidence';

const prompts = {
  dispute: ['Open dispute', 'Hold the deposit decision and re-rental until each is reviewed. Receipt and billing cutoff stay unchanged.', 'What is disputed?'],
  clear_deposit: ['Clear deposit hold', 'Allow the deposit decision to be recorded. This creates no charge or refund.', 'Deposit review reason'],
  clear_rerental: ['Clear re-rental hold', 'Allow readiness review. All other return checks still apply.', 'Re-rental review reason'],
  dispatch: ['Dispatch equipment', 'Record handoff now and lock this inspection, agreement and evidence. The shop keeps ownership and the QR tag.', ''],
  cancel: ['Cancel reservation', 'Release this machine and keep the cancelled draft and document history.', 'Reason for cancellation'],
  call: ['Record call-off', 'Set the billing cutoff now. The unit stays out until it reaches the yard.', 'Caller, pickup location and access instructions'],
  pickup: ['Record pickup', 'Record the pickup now. If there was no call-off, billing stops here. The machine stays in transit.', 'Driver and pickup details'],
  return: ['Receive at yard', 'Record physical receipt now, even if paperwork or damage is disputed. This sets the cutoff if none exists. Inspection follows.', 'Receiver and drop-off details'],
  repair: ['Create work order', 'Send only the scope below to the crew. This creates one submitted work order without a charge or payer assignment.', 'Crew-visible scope · omit renter and financial details'],
  close: ['Complete return', 'Lock the return evidence and settlement, update reliable hours and release the rental hold. This creates no invoice or refund.', ''],
};

function Confirm({ action, busy, close, confirm, error }: {
  action: Action; busy: boolean; close: () => void; confirm: (note: string, disputed: boolean) => void; error: string;
}) {
  const [disputed, setDisputed] = useState(false);
  const [note, setNote] = useState('');
  const [title, description, label] = prompts[action];
  return <Dialog open onOpenChange={open => { if (!open && !busy) close(); }}>
    <DialogContent data-clarity-mask="true">
      <DialogHeader><DialogTitle>{title}?</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
      {action === 'return' && <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={disputed} onChange={e => setDisputed(e.target.checked)} />
        Disputed return · hold the deposit and re-rental. Include the dispute in the receipt note.
      </label>}
      {label && <label className="grid gap-2 text-sm font-medium">{label}
        <Textarea value={note} autoComplete="off" maxLength={350} onChange={e => setNote(e.target.value)} />
      </label>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" disabled={busy} onClick={close}>Go back</Button>
        <Button disabled={busy || (!!label && note.trim().length < 3)} onClick={() => confirm(note.trim(), disputed)}>{title}</Button>
      </div>
    </DialogContent>
  </Dialog>;
}

function Timeline({ file }: { file: Rental }) {
  const { formatDateTime: stamp } = useFormatTimestamp();
  return <section className={panel}>
    <h2 className="text-base font-semibold">Custody &amp; billing</h2>
    <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {Object.entries({ Dispatched: file.out, 'Billing cutoff': file.off, Pickup: file.pickup, 'At yard': file.returned })
        .map(([label, time]) => <div key={label}>
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="mt-1 font-medium tabular-nums">{time ? stamp(time) : label === 'Pickup' && file.returned ? 'Direct return' : '—'}</dd>
        </div>)}
    </dl>
    {file.confirmation && <p className="font-medium">Cutoff confirmation · {file.confirmation}</p>}
    {file.stage === 'out' && <p>Record a call-off to stop the rental period before pickup. A direct return needs no separate pickup.</p>}
    {file.stage === 'called' && <p>Billing stopped. Arrange pickup or receive the machine at the yard.</p>}
    {file.stage === 'returned' && <p>Hold for inspection. Save the return findings to compare readings, review exceptions or open a repair.</p>}
  </section>;
}

function Activity({ file }: { file: Rental }) {
  const { formatDateTime: stamp } = useFormatTimestamp();
  return <section className={panel}>
    <h2 className="text-base font-semibold">Activity</h2>
    <ol className="space-y-3 [overflow-wrap:anywhere]">{file.history.map(event =>
      <li key={event.revision}>
        <p className="font-medium">{caption(rentalActions, event.action)} · {event.actor}</p>
        <p className="text-xs text-muted-foreground">{stamp(event.at)} · v{event.revision}</p>
        {event.note && <p className="mt-1 whitespace-pre-wrap">{event.note}</p>}
      </li>)}</ol>
  </section>;
}

export function Editor({ org, file, saved, refresh }: {
  org: string; file: Rental; saved: (file: Rental) => void; refresh: () => void;
}) {
  const cache = useQueryClient();
  const { terms, outbound, inbound, settlement, proofs, machine } = file;
  const [draft, setDraft] = useState<Sheets>({ terms, outbound, inbound, settlement, proofs });
  const [ask, setAsk] = useState<Action>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dirty = draft.terms !== terms || draft.outbound !== outbound || draft.inbound !== inbound ||
    draft.settlement !== settlement || draft.proofs !== proofs;
  const preparing = file.stage === 'draft';
  const editable = preparing || file.stage === 'returned';
  const edit: Edit = (group, key, value) => setDraft(prev => update(prev, group, key, value));
  const guard: React.MouseEventHandler = event => {
    if (busy || (dirty && !window.confirm('Leave without saving these changes?'))) event.preventDefault();
  };

  async function perform(action: Action | 'save', note?: string, disputed = false) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const record = await manage(org, action, { id: file.id, revision: file.revision,
        ...(action === 'save' ? draft : { note: note || undefined, confirmed: 'yes', disputed: disputed ? 'yes' : undefined }) });
      for (const key of ['rentals', 'equipment-trade', 'transport']) {
        void cache.invalidateQueries({ queryKey: [key, org], refetchType: 'none' });
      }
      for (const queryKey of [['transport-status', org], ['rental-status', org], ['private-evidence', org], ['service-tag'], equipment.list(org),
        equipmentWorkingHours.current(file.equipment), equipmentWorkingHours.historyRoot(file.equipment), workOrders.list(org)]) {
        void cache.invalidateQueries({ queryKey });
      }
      saved(record);
      toast.success(rentalActions[action]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not confirm the change. Refresh and review the rental.');
    } finally { setBusy(false); }
  }

  return <article className="space-y-4 [overflow-wrap:anywhere]">
    <Link to={path} onClick={guard} className="inline-flex items-center gap-1 text-sm hover:underline">
      <ArrowLeft className="size-4" />Rentals &amp; returns</Link>
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{machine.name} · {stages[file.stage]}</h1>
        <p className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
          <LockKeyhole className="size-4" />{[machine.make, machine.model, machine.serial, caption(kinds, machine.kind),
            caption(uses, machine.use), machine.financed && 'Financed'].filter(Boolean).join(' · ')}
        </p>
        {file.renter && <p className="text-sm font-medium">{[file.renter, file.reference, file.due && 'Due ' + file.due].filter(Boolean).join(' · ')}</p>}
      </div>
      <nav className="flex flex-wrap gap-3 text-sm font-medium text-primary">
        <Link onClick={guard} to={'/dashboard/equipment/' + file.equipment}>Equipment</Link>
        <Link onClick={guard} to={path + '?equipment=' + file.equipment}>Rental history</Link>
        {machine.trade && <Link onClick={guard} to={'/dashboard/acquisitions?id=' + machine.trade}>Acquisition &amp; resale</Link>}
      </nav>
    </header>
    <FinanceLink equipment={file.equipment} rows={file.financing} guard={guard} />
    <TransportLink scope="rental" id={file.id} trips={file.trips} guard={guard}
      label={preparing ? 'Book or review delivery' : file.stage === 'out' || file.stage === 'called'
        ? 'Delivery proof and pickup' : 'Trips and receipts'} />
    {file.trips?.some(t => t.leg === 'pickup' && t.stage === 'planned') &&
      <p className="text-sm">Release the booked pickup from its trip. For a direct drop-off, receive at the yard to cancel the unused pickup.</p>}
    {file.out && <Timeline file={file} />}
    <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <aside className="min-w-0 space-y-4 lg:col-start-2 lg:row-start-1">
        <section className={panel}>
          <div className="flex items-center justify-between gap-1">
            <h2 className="text-base font-semibold">{editable ? preparing ? 'Dispatch checklist' : 'Return checklist' : stages[file.stage]}</h2>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => {
              if (dirty && !window.confirm('Discard unsaved changes and refresh?')) return;
              setError('');
              setDraft({ terms, outbound, inbound, settlement, proofs });
              refresh();
            }}>Refresh</Button>
          </div>
          {!!file.warnings.length && <ul className="space-y-1 font-medium text-destructive">
            {file.warnings.map(item => <li key={item}>{item}</li>)}</ul>}
          {file.job && <Link className="block font-medium text-primary hover:underline" onClick={guard}
            to={'/dashboard/work-orders/' + file.job}>Return work order · {file.jobStatus} →</Link>}
          {dirty && <p role="status">Save changes to refresh the checklist and evidence options.</p>}
          {editable && !dirty && (file.holds.length ?
            <ul className="space-y-2">{file.holds.map(item => <li className="flex items-start gap-2" key={item}>
              <CircleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" />{item}</li>)}</ul> :
            <p className="flex items-center gap-1"><CheckCircle2 className="size-4 text-green-600" />Ready for confirmation</p>)}
          {error && !ask && <p role="alert" className="text-destructive">{error}</p>}
          <div className="grid gap-2">
            {editable && <Button disabled={!dirty || busy} onClick={() => void perform('save')}>Save changes</Button>}
            {allowed(file).map(action => <Button key={action} variant={['cancel', 'pickup', 'repair', 'dispute', 'clear_deposit', 'clear_rerental'].includes(action) ? 'outline' : 'default'}
              disabled={busy || dirty || (action === 'close' && (file.depositHold || file.rerentalHold)) || (['dispatch', 'close'].includes(action) && !!file.holds.length)}
              onClick={() => { setError(''); setAsk(action); }}>{prompts[action][0]}</Button>)}
          </div>
        </section>
        <Activity file={file} />
      </aside>
      <fieldset disabled={busy} className="min-w-0 space-y-4 lg:col-start-1 lg:row-start-1">
        {preparing ? <Terms org={org} draft={draft} edit={edit} locked={false} /> :
          <details className={panel}>
            <summary className="cursor-pointer font-medium">Agreement · {file.terms.contact ?? 'View details'} · {file.terms.site}</summary>
            <Terms org={org} draft={draft} edit={edit} locked />
          </details>}
        <Inspections file={file} draft={draft} edit={edit} />
        <Evidence org={org} file={file} draft={draft} edit={edit} guard={guard} />
        {file.returned && <Settlement file={file} draft={draft} edit={edit} />}
        {editable && dirty && <div className="sticky bottom-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3 shadow-sm">
          <p className="text-sm">{error || 'Unsaved rental changes'}</p>
          <Button onClick={() => void perform('save')}>Save and review</Button>
        </div>}
      </fieldset>
    </div>
    {ask && <Confirm action={ask} busy={busy} close={() => setAsk(undefined)} error={error} confirm={(note, disputed) => void perform(ask, note, disputed)} />}
  </article>;
}
