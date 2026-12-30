import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { choices } from '@/features/private-evidence/api';
import { fresh } from './api';
import type { Edit, Rental, Sheets } from './model';

export const panel = 'min-w-0 space-y-4 rounded-xl border bg-card p-4 text-sm';
export const control = 'h-10 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm disabled:opacity-80';
const grid = 'grid min-w-0 gap-3 sm:grid-cols-2';
const yesNo = { yes: 'Yes', no: 'No' };
type Values = Record<string, string>;

function fields(values: Values, set: (key: string, value: string) => void) {
  return (key: string, label: string, type: 'text' | 'decimal' | 'date' | 'notes' | Values = 'text', hint?: string, locked = false) => {
    const props = { value: values[key] ?? '', disabled: locked,
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => set(key, event.target.value) };
    return <label className="grid min-w-0 content-start gap-1.5 text-sm">
      <span className="font-medium">{label}</span>
      {typeof type === 'object' ? <select {...props} aria-label={label} className={control}>
        <option value="">Choose…</option>
        {Object.entries(type).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
      </select> : type === 'notes' ? <Textarea {...props} aria-label={label} maxLength={350} placeholder={hint} /> :
        <Input {...props} maxLength={350} placeholder={hint} autoComplete="off" type={type === 'date' ? 'date' : 'text'}
          inputMode={type === 'decimal' ? 'decimal' : undefined} />}
    </label>;
  };
}

function Customer({ org, value, select, locked }: { org: string; value?: string; select: (id: string) => void; locked: boolean }) {
  const [search, setSearch] = useState('');
  const query = useQuery({ ...fresh, queryKey: ['rentals', org, 'customers', search],
    queryFn: () => choices(org, 'customer', search), enabled: !locked || !!value });
  if (locked && !value) return null;
  return <details open={!!value} className="space-y-3">
    <summary className="cursor-pointer font-medium">Use an existing customer’s insurance</summary>
    <p className="text-xs text-muted-foreground">Optional. Save the customer to see their verified policies. The equipment owner and team stay the same.</p>
    {!locked && <Input type="search" aria-label="Find customer" placeholder="Find customer" value={search} onChange={e => setSearch(e.target.value)} />}
    <select className={control} value={value ?? ''} aria-label="Insurance customer" onChange={e => select(e.target.value)}>
      <option value="">Rental documents only</option>
      {value && !query.data?.some(item => item.id === value) && <option value={value}>Linked customer · {value.slice(-8)}</option>}
      {query.data?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select>
    {query.isError && <p role="alert">Could not load customers.</p>}
  </details>;
}

export function Terms({ org, draft, edit, locked }: { org: string; draft: Sheets; edit: Edit; locked: boolean }) {
  const set = (key: string, value: string) => edit('terms', key, value);
  const input = fields(draft.terms, set);
  return <fieldset className={panel} disabled={locked}>
    <h2 className="text-base font-semibold">Renter &amp; agreement</h2>
    <div className={grid}>
      {input('renter', 'Legal renter')}
      {input('contact', 'Authorized contact and phone')}
      {input('site', 'Jobsite and pickup address', 'notes')}
      {input('operator', 'Approved operators and limits', 'notes')}
      {input('reference', 'Agreement number')}
      {input('due', 'Expected return', 'date')}
      {input('rate', 'Agreed rate and period', 'text', 'e.g. $425 per day')}
      {input('allowance', 'Included hours', 'decimal')}
      {input('deposit', 'Deposit held ($)', 'decimal')}
      {input('coverage', 'Damage protection', { policy: 'Equipment insurance', waiver: 'Signed waiver' })}
      {draft.terms.coverage === 'waiver' && input('waiverFee', 'Waiver fee ($)', 'decimal')}
    </div>
    {input('instructions', 'Handoff and call-off instructions', 'notes', 'Pickup access, cutoff terms, special handling')}
    <Customer org={org} value={draft.terms.customer} locked={locked} select={id => set('customer', id)} />
    <label className="flex items-start gap-2">
      <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={draft.terms.checked === 'yes'}
        onChange={e => set('checked', e.target.checked ? 'yes' : 'no')} />
      I checked signing authority, operator qualifications, the site and coverage for this use.
    </label>
  </fieldset>;
}

function Inspection({ group, draft, edit, file }: {
  group: 'inbound' | 'outbound'; draft: Sheets; edit: Edit; file: Rental;
}) {
  const incoming = group === 'inbound';
  const title = incoming ? 'Return' : 'Dispatch';
  const input = fields(draft[group], (key, value) => edit(group, key, value));
  return <fieldset aria-label={title + ' inspection'} className="min-w-0 space-y-3"
    disabled={file.stage !== (incoming ? 'returned' : 'draft')}>
    <h3 className="font-semibold">{title}</h3>
    {input('by', incoming ? 'Received by' : 'Released to')}
    {input('meter', 'Hour meter', { working: 'Working', unavailable: 'Unavailable', broken: 'Broken', replaced: 'Replaced',
      rollover: 'Rolled over', mismatch: 'Mismatch' })}
    {draft[group].meter === 'working' && input('hours', 'Meter hours', 'decimal')}
    {input('fuel', 'Fuel (%)', 'decimal', '0–100')}
    {input('kit', 'Attachment IDs', 'notes', 'Separate serials with commas')}
    {input('condition', 'Condition and defects', 'notes')}
    {incoming && <>
      {input('damage', 'New damage or defect', yesNo, undefined, !!file.job)}
      {input('ack', 'Return acknowledgment', { signed: 'Signed', declined: 'Declined', absent: 'Renter absent' })}
    </>}
  </fieldset>;
}

export function Inspections({ draft, file, edit }: { draft: Sheets; file: Rental; edit: Edit }) {
  const { hours, fuel, over, missing, unexpected } = file.delta;
  return <section className={panel}>
    <h2 className="text-base font-semibold">Condition report</h2>
    <p className="text-muted-foreground">Fleet hours · {file.currentHours ?? 'Unknown'}. Describe unreliable readings in the condition notes.</p>
    <div className={file.returned ? grid : ''}>
      <Inspection group="outbound" draft={draft} edit={edit} file={file} />
      {file.returned && <Inspection group="inbound" draft={draft} edit={edit} file={file} />}
    </div>
    {file.returned && <div className="space-y-1 rounded-lg bg-muted p-3 [overflow-wrap:anywhere]">
      <h3 className="font-medium">Last saved comparison</h3>
      <p>{hours === null ? 'No comparable readings' : hours < 0 ? 'Check lower meter reading' : hours + ' hours used'}
        {over !== null && ' · ' + over + ' over allowance'}</p>
      {fuel !== null && <p>{Math.abs(fuel)} percentage points {fuel < 0 ? 'more' : 'less'} fuel</p>}
      {!!missing.length && <p>Missing · {missing.join(', ')}</p>}
      {!!unexpected.length && <p>Unexpected · {unexpected.join(', ')}</p>}
      {!missing.length && !unexpected.length && !!file.inbound.by && <p>Attachment IDs match</p>}
    </div>}
  </section>;
}

export function Settlement({ file, draft, edit }: { file: Rental; draft: Sheets; edit: Edit }) {
  const input = fields(draft.settlement, (key, value) => edit('settlement', key, value));
  return <fieldset className={panel} disabled={file.stage !== 'returned'}>
    <h2 className="text-base font-semibold">Settlement &amp; turnaround</h2>
    <p className="text-muted-foreground">Enter the reviewed amounts. Deposits stay separate. EquipQR creates no charge, invoice or refund.</p>
    <div className={grid}>
      {input('rent', 'Final rent ($)', 'decimal')}
      {input('extra', 'Other agreed charges ($)', 'decimal', 'Include any waiver fee')}
      {input('tax', 'Tax recorded ($)', 'decimal')}
      {input('receipt', 'Settlement reference')}
      {draft.inbound.damage === 'yes' && input('payer', 'Damage responsibility',
        { shop: 'Shop', renter: 'Renter', waiver: 'Waiver', split: 'Shared' })}
    </div>
    {file.depositHold && <p className="font-semibold">Deposit on hold until reviewed.</p>}
    {Number(draft.terms.deposit) > 0 && <fieldset disabled={file.depositHold}>{input('depositNote', 'Deposit decision · $' + draft.terms.deposit + ' held', 'notes')}</fieldset>}
    {file.rerentalHold && <p className="font-semibold">Re-rental on hold until reviewed.</p>}
    {input('resolution', 'Exception review and resolution', 'notes', 'Damage, attachments, disputed readings, unsigned return or coverage issues')}
    <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary"
      disabled={file.rerentalHold} checked={draft.settlement.ready === 'yes'} onChange={e => edit('settlement', 'ready', e.target.checked ? 'yes' : 'no')} />
      I confirmed cleaning, inspection and readiness for the next use.
    </label>
  </fieldset>;
}
