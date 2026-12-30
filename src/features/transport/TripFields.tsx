import { useState } from 'react';
import { InlineDocument, type Picked } from '@/features/private-evidence/InlineDocument';
import { Link } from 'react-router-dom';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { caption, documentKinds, pathFor } from '@/features/private-evidence/model';
import { billing, compareKit, localInput, methods, type ChangeField, type Trip, type TripEdits } from './model';

export const box = 'min-w-0 space-y-3 rounded-xl border bg-card p-4 text-sm shadow-sm';
export const selectStyle = 'h-10 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm';
const grid = 'grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3';
const yesNo = { yes: 'Yes', no: 'No' };
type Props = { trip: Trip; draft: TripEdits; edit: ChangeField };
type Kind = 'datetime-local' | 'decimal' | 'memo' | Record<string, string>;

function controls({ draft, edit }: Props, group: 'plan' | 'receipt') {
  return (key: string, title: string, kind?: Kind) => {
    const value = draft[group][key] ?? '';
    const change = (val: string) => edit(group, key, kind === 'datetime-local' && val ? new Date(val).toISOString() : val);
    return <label key={key} className="grid min-w-0 content-start gap-1.5 font-medium">{title}
      {typeof kind === 'object' ?
        <select value={value} onChange={e => change(e.target.value)} className={selectStyle}>
          <option value="">Choose…</option>
          {Object.entries(kind).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
        </select> : kind === 'memo' ?
          <Textarea autoComplete="off" rows={3} value={value} maxLength={350} onChange={e => change(e.target.value)} /> :
          <Input autoComplete="off" maxLength={350} type={kind === 'datetime-local' ? kind : 'text'}
            inputMode={kind === 'decimal' ? kind : undefined} value={kind === 'datetime-local' ? localInput(value) : value}
            onChange={e => change(e.target.value)} />}
    </label>;
  };
}

function Signoff({ draft, edit, trip }: Props) {
  const arrival = trip.stage === 'arrived' || trip.stage === 'closed';
  const group = arrival ? 'receipt' : 'plan';
  const key = arrival ? 'reviewed' : 'checked';
  return <label className="flex items-start gap-2 rounded-lg bg-muted p-3 font-medium">
    <input className="mt-0.5 size-4 shrink-0" type="checkbox" checked={draft[group][key] === 'yes'}
      onChange={e => edit(group, key, e.target.checked ? 'yes' : 'no')} />
    {arrival ? 'I reviewed receipt, exceptions and freight costs.' : 'I checked the driver, vehicle, route, access and load securement.'}
  </label>;
}

export function LoadPlan(props: Props) {
  const { trip, draft: { plan } } = props;
  const field = controls(props, 'plan');
  const rental = trip.leg === 'delivery' || trip.leg === 'pickup';
  const rates = Object.fromEntries(Object.entries(billing).filter(([key]) => key !== 'rebill' || rental || trip.leg === 'sale'));
  return <fieldset className={box} disabled={trip.stage !== 'planned'}>
    <h2 className="text-base font-semibold">Route &amp; handoff</h2>
    <div className={grid}>
      {field('origin', 'Pickup address')}{field('originCity', 'Pickup city')}{field('originState', 'Pickup state')}
      {field('destination', 'Delivery address')}{field('city', 'Delivery city')}{field('state', 'Delivery state')}
      {field('start', 'Scheduled pickup', 'datetime-local')}{field('due', 'Deliver by', 'datetime-local')}
      {field('contact', 'Site contact and phone')}
    </div>
    <p className="text-muted-foreground">Times use this device’s time zone. Keep address, condition and contact details suitable for the driver sheet.</p>
    <h2 className="text-base font-semibold">Hauler &amp; load</h2>
    <div className={grid}>
      {field('method', 'Hauling method', methods)}
      {plan.method === 'carrier' && <>{field('carrier', 'Carrier name')}{field('authority', 'Carrier authority reference')}</>}
      {field('driver', 'Driver')}{field('phone', 'Driver phone')}{field('truck', 'Truck or plate')}
      {field('trailer', 'Trailer (optional)')}{field('reference', 'Bill of lading or ticket number')}
      {field('gate', 'Gate pass required?', yesNo)}
      {field('permit', 'Route review', { standard: 'Reviewed · no permit needed', required: 'Permit required', private: 'Private site only' })}
      {plan.permit !== 'private' && <>
        {field('weight', 'Gross weight (lb)', 'decimal')}{field('width', 'Loaded width (in)', 'decimal')}
        {field('height', 'Loaded height (in)', 'decimal')}{field('length', 'Loaded length (in)', 'decimal')}
      </>}
      {field('route', 'Route and access instructions', 'memo')}
      {rental ? <p>Rental attachments<br /><strong>{trip.manifest.kit || 'None recorded'}</strong></p> :
        field('kit', 'Attachment IDs (comma separated)', 'memo')}
      {field('condition', 'Loadout condition', 'memo')}
    </div>
    <p className="text-muted-foreground">Check route and permit requirements for this load. EquipQR records your decision.</p>
    <div className={grid}>
      {field('billing', 'Freight arrangement', rates)}{field('estimate', 'Estimated cost ($, optional)', 'decimal')}
    </div>
    {(trip.stage === 'planned' || trip.stage === 'cancelled') && <Signoff {...props} />}
  </fieldset>;
}

export function Receipt(props: Props) {
  const { trip, draft: { receipt, plan } } = props;
  const field = controls(props, 'receipt');
  const { missing, extra } = compareKit(trip.manifest.kit || plan.kit || '', receipt.kit || '');
  const rebill = plan.billing === 'rebill';
  const expense = rebill || plan.billing === 'shop';
  const delta = Number(receipt.cost) - Number(plan.estimate);
  return <fieldset className={box} disabled={trip.stage !== 'arrived'}>
    <h2 className="text-base font-semibold">Delivery receipt</h2>
    <div className={grid}>
      {field('receiver', 'Received by or attempted contact')}{field('serial', 'Serial or PIN received')}
      {field('ack', 'Acknowledgment', { signed: 'Signed', declined: 'Signature declined', absent: 'Receiver absent' })}
      {field('kit', 'Attachments received (comma separated)', 'memo')}{field('condition', 'Arrival condition', 'memo')}
      {field('damage', 'Damage found?', yesNo)}
    </div>
    {missing.length > 0 && <p className="font-medium">Missing · {missing.join(', ')}</p>}
    {extra.length > 0 && <p className="font-medium">Unexpected · {extra.join(', ')}</p>}
    {field('resolution', 'How were discrepancies, damage or exceptions resolved?', 'memo')}
    {expense && <>
      <div className={grid}>
        {field('cost', 'Actual freight ($)', 'decimal')}{field('invoice', 'Freight invoice reference')}
        {rebill && field('charge', 'Agreed customer charge ($)', 'decimal')}
      </div>
      {receipt.cost && plan.estimate && Number.isFinite(delta) && <p>Cost variance · {delta < 0 ? '−$' : '+$'}{Math.abs(delta).toFixed(2)}</p>}
      <p className="text-muted-foreground">{trip.leg === 'purchase' ? 'Match freight on the purchase before receiving stock. ' :
        rebill && trip.leg !== 'sale' ? 'Include the agreed charges for both legs once in rental extras. ' :
          rebill ? 'Reconcile the delivery charge separately with the buyer. ' : ''}
        Saving these amounts creates no invoice or payment.</p>
    </>}
    <Signoff {...props} />
  </fieldset>;
}

export function TripEvidence({ org, trip, draft, edit, guard }: Props & { org: string; guard: React.MouseEventHandler }) {
  const [added,setAdded] = useState<Picked[]>([]);
  const url = pathFor({ subject: 'transport', subjectId: trip.id });
  return <section className={box}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-base font-semibold">Trip evidence</h2>
      <Link className="font-medium text-primary hover:underline" onClick={guard} to={url}>Open private documents →</Link>
    </div>
    <p className="text-muted-foreground">Save changes first. Select a verified copy or add one here.
      Photos require JPEG or PNG. Check carrier coverage and permits through delivery.</p>
    <div className={grid}>
      {trip.requirements.map(row => {
        const id = draft.proofs[row.kind] ?? '';
        const options = [...added.filter(item => item.kind === row.kind),...row.options];
        const selected = options.find(option => option.id === id);
        const editable = (row.incoming ? 'arrived' : 'planned') === trip.stage;
        if (!editable && !id) return null;
        const name = caption(documentKinds, row.kind);
        return <div className="min-w-0 space-y-1.5" key={row.kind}>
          <p className="font-medium">{name}{row.required && ' *'}</p>
          {editable && <select className={selectStyle} aria-label={name} value={id} onChange={e => edit('proofs', row.kind, e.target.value)}>
            <option value="">{options.length ? 'Select version' : 'No verified version'}</option>
            {options.map(option => <option key={option.id} value={option.id} disabled={!option.valid}>
              {option.title} · v{option.version}{option.expires && ' · expires ' + option.expires}{!option.valid && ' · unavailable'}
            </option>)}
          </select>}
          {editable && <InlineDocument org={org} context={{subject:'transport',subjectId:trip.id}} name={trip.manifest.name}
            kinds={[row.kind]} imageOnly={['load_photo','delivery_photo'].includes(row.kind)}
            lastDay={['carrier_cover','haul_permit'].includes(row.kind) ? trip.due?.slice(0,10) : undefined}
            use={item => { setAdded([item,...added]); edit('proofs',row.kind,item.id); }} />}
          {selected && <Link to={url + '&document=' + selected.document} className="block text-primary hover:underline" onClick={guard}>
            {selected.title} · v{selected.version}{selected.pinned && ' · linked'} →
          </Link>}
          {id && (!selected?.valid || (!editable && !selected.pinned)) && <p className="text-destructive">Review this version</p>}
        </div>;
      })}
    </div>
    <p className="text-xs text-muted-foreground">* Required for the last saved details. Save again to check changes.</p>
  </section>;
}
