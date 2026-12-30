import { FinanceLink } from '@/features/financing/FinanceLink';
import { TransportLink } from '@/features/transport/TransportLink';
import { RentalLink } from '@/features/rentals/RentalLink';
import { useState } from 'react';
import { ArrowLeft, CheckCircle2, CircleAlert, LockKeyhole } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { equipment } from '@/lib/queryKeys';
import { uses } from '@/features/equipment/utils/classification';
import { caption } from '@/features/private-evidence/model';
import { changeTrade } from './api';
import { canSell, path, stages, startDraft, type Action, type FileRecord, type Machine, type Operation } from './model';
import { CostSheet, Purchase, Sale } from './Forms';
import { Activity, Evidence, Totals } from './Review';

const confirmations = {
  receive: ['Receive into stock', 'Confirm receipt and link the selected purchase evidence. The intake and purchase amounts will become read-only.'],
  offer: ['Start sale', 'Open a sale checklist. The shop keeps ownership until you complete the sale.'],
  close: ['Complete sale', 'Transfer ownership to customer-owned, clear the shop use and freeze these amounts. Team, billing, service status and tag access stay unchanged. This creates no invoice.'],
  stop_sale: ['Cancel sale', 'Keep the machine and reconditioning costs in stock. This sale draft stays in the activity history.'],
  cancel: ['Cancel purchase', 'Retire this draft and keep its documents and history. Any existing fleet record stays unchanged.'],
  correct: ['Update linked evidence', 'Record why you are correcting these links. Previous versions and earlier links remain in the history.'],
};

function Confirm({ action, busy, confirm, close }: {
  action: Action; busy: boolean; confirm: (reason: string) => void; close: () => void;
}) {
  const [reason, setReason] = useState('');
  const explain = ['stop_sale', 'cancel', 'correct'].includes(action);
  const [title, message] = confirmations[action];
  return <Dialog open onOpenChange={val => { if (!val && !busy) close(); }}>
    <DialogContent data-clarity-mask="true">
      <DialogHeader><DialogTitle>{title}?</DialogTitle><DialogDescription>{message}</DialogDescription></DialogHeader>
      {explain && <div className="space-y-2">
        <label htmlFor="trade-reason" className="text-sm font-medium">Reason for this change</label>
        <Textarea id="trade-reason" maxLength={350} value={reason} onChange={e => setReason(e.target.value)} />
      </div>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" disabled={busy} onClick={close}>Go back</Button>
        <Button disabled={busy || (explain && reason.trim().length < 3)} onClick={() => confirm(reason.trim())}>
          {busy ? 'Saving…' : title}
        </Button>
      </div>
    </DialogContent>
  </Dialog>;
}

interface Props {
  org: string; file?: FileRecord; unit?: string; start?: Machine; saved: (value: FileRecord) => void;
}

export function Editor({ org, file, unit, start, saved }: Props) {
  const cache = useQueryClient();
  const navigate = useNavigate();
  const [requestId] = useState(() => crypto.randomUUID());
  const initial = startDraft(file, start);
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ask, setAsk] = useState<Action>();
  const [correcting, setCorrecting] = useState(false);
  const dirty = JSON.stringify(initial) !== JSON.stringify(draft);
  const state = file?.stage ?? 'draft';
  const incoming = state === 'draft';
  const selling = state === 'selling';
  const sold = state === 'sold' || state === 'released';
  const locked = !!file?.scheduled || state === 'released' || state === 'cancelled';
  const machine = file?.machine ?? start;
  const machineUrl = '/dashboard/equipment/' + (file?.equipment ?? unit);
  const title = file?.name ?? start?.name ?? 'New purchase';
  const guarded = (event: React.MouseEvent) => {
    if (busy || (dirty && !window.confirm('Leave without saving these changes?'))) event.preventDefault();
  };

  async function perform(op: Operation, reason?: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const record = await changeTrade(org, op, {
        id: file?.id ?? requestId, revision: file?.revision, equipment: unit, reason,
        ...(op === 'save' || op === 'create' ? draft : op === 'correct' ? { proofs: draft.proofs } : { confirmed: 'yes' }),
      });
      // The write returns the entire saved revision. Refetching it could overwrite the next edit.
      void cache.invalidateQueries({ queryKey: ['equipment-trade', org], refetchType: 'none' });
      void cache.invalidateQueries({ queryKey: ['private-evidence', org] });
      void cache.invalidateQueries({ queryKey: ['service-tag'] });
      void cache.invalidateQueries({ queryKey: ['financing', org], refetchType: 'none' });
      void cache.invalidateQueries({ queryKey: ['transport', org], refetchType: 'none' });
      void cache.invalidateQueries({ queryKey: ['transport-status', org] });
      void cache.invalidateQueries({ queryKey: ['rental-status', org] });
      if (op === 'receive' || op === 'close') {
        void cache.invalidateQueries({ queryKey: equipment.list(org) });
        for (const key of ['equipment-classification', 'equipment-status-counts', 'team-based-equipment',
          'team-based-dashboard-stats', 'first-job', 'equipment-manufacturers-models']) {
          void cache.invalidateQueries({ queryKey: [key, org] });
        }
      }
      if (file) saved(record);
      else navigate(path + '?id=' + record.id, { replace: true });
      toast.success(op === 'close' ? 'Sale recorded. Service history stays private.' :
        op === 'receive' ? 'Equipment received' : 'Record saved');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not confirm this change.');
    } finally { setBusy(false); setAsk(undefined); }
  }

  const action = (type: Action, secondary = false, disabled = false) => (
    <Button key={type} type="button" variant={secondary ? 'outline' : 'default'}
      disabled={busy || disabled || (dirty && !correcting)} onClick={() => setAsk(type)}>
      {confirmations[type][0]}
    </Button>
  );
  const canTransfer = !!file && !file.holds.length;
  return <article className="min-w-0 space-y-5">
    <Link to={path} onClick={guarded} className="inline-flex items-center gap-1 text-sm font-medium hover:underline">
      <ArrowLeft className="size-4" />Acquisitions &amp; sales</Link>
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <h1 className="break-words text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <LockKeyhole className="size-4" />{file ? stages[state] : 'Private intake'}
          {machine?.use && <> · {caption(uses, machine.use)}</>}
          {file?.serial && <> · {file.serial}</>}
        </p>
      </div>
      {(file?.equipment || unit) && <Link className="text-sm font-medium text-primary hover:underline" onClick={guarded}
        to={machineUrl}>{sold ? 'View equipment and Service Passport' : 'Open equipment'} →</Link>}
    </header>

    {file?.equipment && <FinanceLink equipment={file.equipment} rows={file.financing} guard={guarded} />}
    {file && <TransportLink scope="trade" id={file.id} trips={file.trips} guard={guarded}
      label={incoming ? 'Inbound pickup and freight' : selling ? 'Buyer delivery and receipt' : 'Transport history'} />}
    {file?.equipment && <RentalLink org={org} equipment={file.equipment} onClick={guarded} />}

    {start && (start.owner !== 'shop' || !start.kind || !start.use) ?
      <p className="rounded-xl border bg-card p-5">Start from shop-owned equipment with a confirmed class and intended use. Check ownership on the equipment page first.</p> :
      <form className="space-y-5 pb-24 [&_input]:scroll-my-32 [&_select]:scroll-my-32 [&_textarea]:scroll-my-32 md:pb-0"
        onFocusCapture={event => {
          const field = event.target;
          if (!field.matches('input,select,textarea')) return;
          requestAnimationFrame(() => {
            if (document.activeElement !== field) return;
            const rect = field.getBoundingClientRect();
            const height = window.visualViewport?.height ?? window.innerHeight;
            if (rect.bottom > height - 128 || rect.top < 96) {
              field.scrollIntoView({ block: 'center', behavior: 'instant' });
            }
          });
        }} autoComplete="off" onSubmit={event => {
        event.preventDefault();
        if (!locked && !sold && !correcting) void perform(file ? 'save' : 'create');
      }}>
        {sold && <div className="rounded-xl border bg-card p-4 text-sm">
          <strong>{state === 'released' ? 'Service Passport released.' : file?.scheduled ? 'Release scheduled.' : 'Ownership transferred.'}</strong>
          {' '}{state === 'released' ? 'The buyer sees only the published service history.' :
            'Open equipment to review and manage the tag. The shop retains the private sale file.'}
        </div>}
        <fieldset disabled={busy} className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
          <div className="min-w-0 space-y-4">
            {incoming || state === 'cancelled' ?
              <Purchase values={draft.intake} existing={file?.existing ?? !!unit} locked={locked || correcting}
                update={intake => setDraft({ ...draft, intake })} /> :
              <>
                <details className="min-w-0 space-y-4 rounded-xl border bg-card p-4">
                  <summary className="cursor-pointer break-words font-medium">Purchase · {draft.intake.seller} · {draft.intake.day}</summary>
                  <Purchase values={draft.intake} locked existing update={() => undefined} />
                </details>
                {file && <CostSheet file={file} rows={draft.costs} locked={locked || sold || correcting}
                  update={costs => setDraft({ ...draft, costs })} />}
                {(selling || sold) && <Sale org={org} financed={draft.intake.financed === 'yes'}
                  values={draft.sale} locked={locked || sold || correcting} update={sale => {
                    const proofs = { ...draft.proofs };
                    if (sale.customer !== draft.sale.customer) delete proofs.buyerCert;
                    setDraft({ ...draft, sale, proofs });
                  }} />}
              </>}
          </div>
          <div className="min-w-0 space-y-4">
            <Totals draft={draft} sale={selling || sold} />
            {file && <Evidence org={org} file={file} selected={draft.proofs} update={proofs => setDraft({ ...draft, proofs })}
              correcting={correcting} dirty={dirty} />}
            {!file && <p className="rounded-lg border p-4 text-sm text-muted-foreground">
              Save a draft with a machine name to start collecting documents. You can finish the intake later.</p>}
            {file && !locked && <section aria-label="Review checklist" className="space-y-3 rounded-xl border bg-card p-4 text-sm">
              <h2 className="flex items-center gap-2 font-semibold">{canTransfer ? <CheckCircle2 className="size-4" /> :
                <CircleAlert className="size-4 text-primary" />}Review checklist</h2>
              {dirty ? <p>Save to refresh the checklist and document options.</p> :
                canTransfer ? <p>Saved checks complete.</p> :
                  <ul className="list-disc space-y-2 pl-4">{file.holds.map(item => <li key={item}>{item}</li>)}</ul>}
              {state === 'stock' && !canSell(machine) && <p>Review the intended use on the equipment page. Only resale inventory and rental-and-resale units can start a sale.</p>}
              {file.openJobs > 0 && <p>Open work orders · {file.openJobs}</p>}
              {state === 'draft' && !file.existing && <p>Receipt will add one machine to the fleet.</p>}
            </section>}
            {file && <Activity file={file} />}
          </div>
        </fieldset>
        {!locked && <div className="space-y-2 rounded-xl border bg-card p-3 shadow-lg md:sticky md:bottom-3 md:z-10">
          {error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}
          {correcting && <p className="text-sm">Choose replacement versions for the confirmed documents and record a reason.</p>}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {correcting ? <>
              <Button type="button" variant="outline" onClick={() => { setCorrecting(false); setDraft(initial); }}>Cancel correction</Button>
              {action('correct')}
            </> : <>
              {file && incoming && action('cancel', true)}
              {selling && action('stop_sale', true)}
              {file && !incoming && <Button type="button" variant="ghost" disabled={dirty || busy}
                onClick={() => setCorrecting(true)}>Correct linked evidence</Button>}
              {!sold && <Button type="submit" disabled={busy || (!!file && !dirty && state !== 'draft' && !(selling && file.sale.use !== machine?.use))}
                variant={dirty || !file ? 'default' : 'outline'}>{busy ? 'Saving…' : !file ? 'Save purchase draft' : 'Save changes'}</Button>}
              {file && incoming && action('receive', false, !canTransfer)}
              {state === 'stock' && action('offer', false, !canTransfer || !canSell(machine))}
              {selling && action('close', false, !canTransfer)}
            </>}
          </div>
        </div>}
        {ask && <Confirm action={ask} busy={busy} close={() => setAsk(undefined)}
          confirm={reason => void perform(ask, reason)} />}
      </form>}
  </article>;
}
