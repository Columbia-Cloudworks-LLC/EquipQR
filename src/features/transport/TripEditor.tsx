import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowLeft, ClipboardCheck, FileDown } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { kinds, uses } from '@/features/equipment/utils/classification';
import { caption, documentKinds } from '@/features/private-evidence/model';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { equipment, equipmentWorkingHours } from '@/lib/queryKeys';
import { tripRequest } from './api';
import { downloadSheet } from './driverSheet';
import { eventNames, legs, sourceUrl, transportPath, tripChange, tripStages,
  type ChangeField, type Trip, type TripAction, type TripEdits } from './model';
import { box, LoadPlan, Receipt, TripEvidence } from './TripFields';

const buttons = { depart: 'Release load', arrive: 'Record arrival', close: 'Close trip', cancel: 'Cancel trip', report: 'Report exception' };
const contexts = { purchase: 'purchase', sale: 'sale', delivery: 'rental', pickup: 'rental', move: 'equipment' };

function promptText(action: TripAction, leg: Trip['leg']) {
  if (action === 'report') return 'Record a delay, refused load, damage or other problem. Attach an exception report and resolve it before closing.';
  if (action === 'cancel') return 'Release this booking and retain its private documents and history. The source record stays open.';
  if (action === 'close') return 'Lock the receipt, freight details and selected evidence. Complete the related paperwork separately.';
  if (action === 'arrive') return leg === 'pickup' ?
    'Receive this machine at the yard now and open the rental return inspection. The billing cutoff stays unchanged.' :
    'Record the physical arrival now. Ownership stays unchanged. Review condition, signatures and charges next.';
  const effect = leg === 'delivery' ? 'This also dispatches the rental and locks its agreement and inspection.' :
    leg === 'pickup' ? 'This records rental pickup and stops billing unless a call-off already stopped it.' :
      'Ownership and the QR tag stay unchanged.';
  return 'Start the trip now and lock the loadout evidence. ' + effect;
}

function History({ trip }: { trip: Trip }) {
  const { formatDateTime } = useFormatTimestamp();
  return <section className={box}>
    <h2 className="text-base font-semibold">Trip history</h2>
    <ol className="divide-y">
      {trip.events.map(event => <li className="py-2" key={event.revision}>
        <strong>{caption(eventNames, event.action)}</strong> · {event.actor}
        <p className="text-xs text-muted-foreground">{formatDateTime(event.at)} · revision {event.revision}</p>
        {event.note && <p className="mt-1 whitespace-pre-wrap">{event.note}</p>}
      </li>)}
    </ol>
  </section>;
}

function checklist(item: string) {
  return item.startsWith('Evidence · ') ? 'Verify and select · ' + caption(documentKinds, item.slice('Evidence · '.length)) : item;
}

type EditorProps = { org: string; trip: Trip; saved: (next: Trip) => void; refresh: () => void };

export function TripEditor({ org, trip, saved, refresh }: EditorProps) {
  const cache = useQueryClient();
  const { formatDateTime } = useFormatTimestamp();
  const { id, revision, sourceRevision, plan, receipt, proofs, stage, manifest, leg } = trip;
  const [draft, setDraft] = useState<TripEdits>({ plan, receipt, proofs });
  const [pending, setPending] = useState<TripAction>();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const edit: ChangeField = (group, key, value) => setDraft(last => tripChange(last, group, key, value));
  const dirty = plan !== draft.plan || receipt !== draft.receipt || proofs !== draft.proofs;
  const canLeave = () => !busy && (!dirty || window.confirm('Discard unsaved trip changes?'));
  const guard: React.MouseEventHandler = event => { if (!canLeave()) event.preventDefault(); };
  const editable = stage === 'planned' || stage === 'arrived';
  const primary = stage === 'planned' ? 'depart' : stage === 'moving' ? 'arrive' : stage === 'arrived' ? 'close' : null;
  const ask = (action: TripAction) => { setNote(''); setProblem(''); setPending(action); };
  async function submit(action: TripAction | 'save') {
    if (busy) return;
    setBusy(true);
    setProblem('');
    try {
      const next = await tripRequest(org, action, { id, revision,
        ...(action === 'save' ? draft : { sourceRevision, confirmed: 'yes', note: note.trim() || undefined }) });
      for (const prefix of ['transport', 'equipment-trade', 'rentals']) {
        void cache.invalidateQueries({ queryKey: [prefix, org], refetchType: 'none' });
      }
      const unit = next.equipment;
      for (const queryKey of [['transport-status', org], ['rental-status', org], ['private-evidence', org], ['service-tag'],
        equipment.list(org), ...(unit ? [equipmentWorkingHours.current(unit), equipmentWorkingHours.historyRoot(unit)] : [])]) {
        void cache.invalidateQueries({ queryKey });
      }
      saved(next);
      toast.success(eventNames[action]);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Refresh this trip and check the handoff.');
    } finally { setBusy(false); }
  }

  const fields = { trip, draft, edit };
  const receiptStage = stage === 'arrived' || stage === 'closed';
  return <article className="space-y-4">
    <nav className="flex flex-wrap items-center gap-4 text-sm font-medium text-primary">
      <Link onClick={guard} to={transportPath} className="flex items-center gap-1"><ArrowLeft className="size-4" />All trips</Link>
      <Link onClick={guard} to={sourceUrl(leg, trip.source)}>Open {contexts[leg]} →</Link>
      {trip.equipment && leg !== 'move' && <Link onClick={guard} to={'/dashboard/equipment/' + trip.equipment}>Equipment →</Link>}
    </nav>
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <p className="text-sm font-semibold text-primary">{legs[leg]} · {id.slice(-8)}</p>
        <h1 className="text-2xl font-semibold tracking-tight">{manifest.name} · {tripStages[stage]}</h1>
        <p className="text-sm">{[manifest.make, manifest.model, manifest.serial, manifest.kind && caption(kinds, manifest.kind),
          manifest.use && caption(uses, manifest.use), manifest.party, manifest.reference]
          .filter(Boolean).join(' · ')}</p>
        {trip.departed && <p className="text-sm text-muted-foreground">Departed {formatDateTime(trip.departed)}
          {trip.arrived && ' · Arrived ' + formatDateTime(trip.arrived)}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {trip.departed && <Button variant="outline" onClick={() => void downloadSheet(trip).catch(() => setProblem('Driver sheet unavailable.'))}>
          <FileDown />Driver sheet</Button>}
        <Button variant="outline" disabled={busy} onClick={() => {
          if (canLeave()) { setDraft({ plan, receipt, proofs }); setProblem(''); refresh(); }
        }}>Refresh</Button>
      </div>
    </header>
    {trip.exception && <p className="rounded-lg border p-3 text-sm font-medium">Exception recorded · see trip history</p>}
    {trip.warnings.length > 0 && <p role="alert" className="text-sm text-destructive">Review withdrawn or outdated evidence · {
      trip.warnings.map(kind => caption(documentKinds, kind)).join(', ')}</p>}
    {stage === 'closed' && <p className="text-sm font-medium">Receipt reviewed. {leg === 'move' ?
      'Check the equipment location and update it if needed.' : 'Return to the ' + contexts[leg] + ' to review remaining steps.'}</p>}
    <fieldset disabled={busy} className="min-w-0 space-y-4">
      {stage === 'planned' ? <LoadPlan {...fields} /> :
        <details className={box} open={stage === 'moving'}>
          <summary className="cursor-pointer font-semibold">{plan.origin || 'Pickup'} → {plan.destination || 'Destination'} · {plan.reference}</summary>
          <LoadPlan {...fields} />
        </details>}
      {receiptStage && <Receipt {...fields} />}
      <TripEvidence org={org} {...fields} guard={guard} />
    </fieldset>
    {editable && <section className={box}>
      <h2 className="flex items-center gap-2 text-base font-semibold"><ClipboardCheck className="size-5" />
        {stage === 'planned' ? 'Release checklist' : 'Receipt checklist'}</h2>
      {dirty ? <p>Save your changes to check the handoff.</p> : trip.holds.length ?
        <ul className="list-disc space-y-1 pl-5">{trip.holds.map(item => <li key={item}>{checklist(item)}</li>)}</ul> :
        <p>Ready for confirmation. The server will check the record again.</p>}
    </section>}
    <History trip={trip} />
    {primary && <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-2 rounded-t-xl border bg-background p-3 shadow-lg">
      {stage === 'planned' ?
        <Button variant="outline" disabled={busy || dirty} onClick={() => ask('cancel')}>Cancel trip</Button> :
        <Button variant="outline" disabled={busy || dirty} onClick={() => ask('report')}>Report exception</Button>}
      {editable && <Button variant={dirty ? 'default' : 'outline'} disabled={!dirty || busy} onClick={() => void submit('save')}>
        {busy && !pending ? 'Saving…' : 'Save changes'}</Button>}
      <Button disabled={dirty || busy || (editable && !!trip.holds.length)} onClick={() => ask(primary)}>{buttons[primary]}</Button>
      {problem && !pending && <p className="w-full text-sm text-destructive" role="alert">{problem}</p>}
    </div>}
    {pending && <Dialog open onOpenChange={open => { if (!busy && !open) setPending(undefined); }}>
      <DialogContent data-clarity-mask="true">
        <DialogHeader>
          <DialogTitle>{buttons[pending]}?</DialogTitle>
          <DialogDescription>{promptText(pending, leg)}</DialogDescription>
        </DialogHeader>
        {pending !== 'close' && <label className="space-y-2 text-sm font-medium">
          {pending === 'cancel' || pending === 'report' ? 'Reason and details' : 'Who handled the equipment and where?'}
          <Textarea maxLength={350} value={note} onChange={e => setNote(e.target.value)} autoComplete="off" />
        </label>}
        {problem && <p className="text-destructive" role="alert">{problem}</p>}
        <div className="flex justify-end gap-2">
          <Button disabled={busy} variant="outline" onClick={() => setPending(undefined)}>Go back</Button>
          <Button disabled={busy || (pending !== 'close' && note.trim().length < 3)}
            onClick={() => void submit(pending)}>{buttons[pending]}</Button>
        </div>
      </DialogContent>
    </Dialog>}
    {!primary && problem && <p role="alert">{problem}</p>}
  </article>;
}
