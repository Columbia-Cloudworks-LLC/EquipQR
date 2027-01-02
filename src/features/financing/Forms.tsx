import { InlineDocument, type Picked } from '@/features/private-evidence/InlineDocument';
import { useState } from 'react';
import { actionTitles, strings } from './entries';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { caption, documentKinds } from '@/features/private-evidence/model';
import { dollars, evidenceSlots, policy, products, purposes, scopes, type FinanceRecord, type LedgerAction, type Purpose } from './model';

export const surface = 'min-w-0 space-y-4 rounded-xl border bg-card p-4 text-sm shadow-sm sm:p-5';
export const dropdown = 'block h-10 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm';
const grid = 'grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3';
const style = 'grid min-w-0 content-start gap-1.5 font-medium';

type Control = 'date' | 'amount' | Record<string, string>;
function field(name: string, label: string, type?: Control, value?: string, optional = false, locked = false) {
  const props = { name, required: !optional, defaultValue: value ?? '' };
  return <label className={style}>{label}
    {typeof type === 'object' ?
      <select {...props} className={dropdown}>
        <option value="">Choose…</option>
        {Object.entries(type).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
      </select> :
      <Input {...props} type={type === 'date' ? 'date' : 'text'} readOnly={locked}
        className={locked ? 'bg-muted' : ''} inputMode={type === 'amount' ? 'decimal' : undefined}
        pattern={type === 'amount' ? '[0-9]{1,9}([.][0-9]{1,2})?' : undefined} maxLength={350} />}
  </label>;
}

export function TermsForm({ file }: { file?: FinanceRecord }) {
  const t = file?.terms ?? {};
  const [kind, setKind] = useState<string>(t.kind ?? 'loan');
  const [scope, setScope] = useState(t.scope ?? '');
  const loan = kind !== 'lien';
  const locked = file?.mode === 'ledger';
  return <>
    <div className={grid}>
      <label className={style}>Record type
        <select className={dropdown} name="kind" value={kind} onChange={e => setKind(e.target.value)}>
          {Object.entries(products).filter(([key]) => !file || (file.kind === 'lien') === (key === 'lien'))
            .map(([key,title]) => <option value={key} key={key}>{title}</option>)}
        </select>
      </label>
      {field('lender', 'Lender or secured party', undefined, t.lender, false, !!file)}
      {field('debtor', 'Exact legal debtor name', undefined, t.debtor, false, locked)}
      {field('reference', 'Agreement reference', undefined, t.reference, false, locked)}
      {field('opened', 'Opened on', 'date', t.opened, false, !!file)}
      {field('rental', 'Rental conditions', policy, t.rental)}
    </div>
    {loan && <>
      <h3 className="font-semibold">Principal and schedule</h3>
      <div className={grid}>
        {field('advance', 'Original advance ($, optional)', 'amount', t.advance, true, !!file)}
        {field('opening', 'Opening principal ($)', 'amount', t.opening, false, !!file)}
        {field('due', 'Payoff due', 'date', t.due)}
        {field('next', 'Next payment (optional)', 'date', t.next, true)}
      </div>
    </>}
    <h3 className="font-semibold">Collateral and filing</h3>
    <div className={grid}>
      <label className={style}>Claim scope
        <select name="scope" required className={dropdown} value={scope} onChange={e => setScope(e.target.value)}>
          <option value="">Choose…</option>
          {Object.entries(scopes).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      {field('collateral', 'Collateral description', undefined, t.collateral, scope !== 'blanket')}
      {field('filing', 'Filing number', undefined, t.filing, true)}
      {field('jurisdiction', 'Filing jurisdiction', undefined, t.jurisdiction, true)}
      {field('filed', 'Filed on', 'date', t.filed, true)}
      {field('review', 'Filing review date', 'date', t.review, true)}
    </div>
    <p className="text-muted-foreground">Enter the filing number, jurisdiction and date together when known. Set your own review date.
      {scope === 'blanket' && ' This record covers only this machine. Track each affected unit separately and allocate shared principal only once.'}</p>
    {field('notes', 'Office notes (optional)', undefined, t.notes, true)}
    <p className="text-muted-foreground">Use references only. Omit bank details and account numbers. Confirm the debtor and opening amounts before saving.</p>
  </>;
}

function ProofSelect({ org, file, slot, firstDay, lastDay }: {
  org: string; file: FinanceRecord; slot: Purpose; firstDay?: string; lastDay?: string;
}) {
  const category = purposes[slot];
  const [added,setAdded] = useState<Picked[]>([]);
  const [selection,setSelection] = useState('');
  const options = [...added,...file.options].filter(option => option.valid && option.kind === category && option.id !== file.proofs[slot]);
  return <div className="space-y-2"><label className={style}>{caption(documentKinds, category)}
    <select aria-label={caption(documentKinds, category)} name="version" required value={selection} onChange={e => setSelection(e.target.value)} className={dropdown}>
      <option value="">{options.length ? 'Choose verified version' : 'Add a document below'}</option>
      {options.map(option => <option key={option.id} value={option.id}>
        {option.title} · v{option.version}{option.expires && ' · expires ' + option.expires}
        {option.review && ' · review ' + option.review}
      </option>)}
    </select>
  </label>
    <InlineDocument org={org} name={file.name + ' · ' + file.lender} context={{subject:'finance',subjectId:file.id}}
      kinds={[category]} firstDay={firstDay} lastDay={lastDay} use={item => { setAdded([item,...added]); setSelection(item.id); }} />
  </div>;
}

function EvidenceForm({ org, file, replace }: { org: string; file: FinanceRecord; replace: boolean }) {
  const choices = evidenceSlots(file, replace);
  const [slot, setSlot] = useState(choices[0]);
  return <div className={grid}>
    <label className={style}>Document purpose
      <select aria-label="Document purpose" className={dropdown} name="slot" value={slot} onChange={e => setSlot(choices[e.target.selectedIndex])}>
        {choices.map(key => <option key={key} value={key}>{caption(documentKinds,purposes[key])}</option>)}
      </select>
    </label>
    <ProofSelect org={org} file={file} slot={slot} key={slot}
      firstDay={slot === 'quote' ? file.quote.day : slot === 'settlement' ? file.settlement.day :
        slot === 'release' ? file.clearance.day : undefined}
      lastDay={slot === 'quote' ? file.settlement.day || file.quote.until :
        slot === 'release' ? new Date().toISOString().slice(0,10) : undefined} />
  </div>;
}

function Transaction({ org, file, op }: { org: string; file: FinanceRecord; op: 'payment' | 'quote' | 'settle' | 'release' }) {
  const [payment, setPayment] = useState('');
  const [day, setDay] = useState('');
  const [until, setUntil] = useState('');
  return <>
    {op === 'quote' && <p>Record the lender’s written figure. A principal payment retires this quote.</p>}
    {op === 'settle' && <p>Match the letter for <strong>{dollars(Math.round(Number(file.quote.amount) * 100))}</strong> through {file.quote.until}.
      A zero balance still needs a written release.</p>}
    {op === 'release' && <p>Confirm the written release covers this serial, including any blanket claim. The shop retains ownership.</p>}
    {op === 'payment' && <p>Record a partial principal payment. Fees stay separate. Use a payoff letter for the final payment.</p>}
    <div className={grid}>
      <label htmlFor="finance-transaction-day" className={style}>{op === 'quote' ? 'Letter date' : op === 'release' ? 'Release date' : 'Payment date'}
        <Input id="finance-transaction-day" required type="date" name="day" value={day} onChange={event => setDay(event.target.value)} />
      </label>
      {field('reference', op === 'quote' ? 'Letter reference' : op === 'release' ? 'Release reference' : 'Payment reference')}
      {op === 'payment' ? <>
        <label htmlFor="payment-principal" className={style}>Principal applied ($)
          <Input id="payment-principal" required name="principal" inputMode="decimal" value={payment} maxLength={12}
            pattern="[0-9]{1,9}([.][0-9]{1,2})?" onChange={e => setPayment(e.target.value)} />
        </label>
        {field('fees', 'Interest and fees ($, optional)', 'amount', '', true)}
        {field('next', 'Next payment (blank clears date)', 'date', '', true)}
      </> : <>
        {op !== 'release' && field('amount', op === 'quote' ? 'Quoted payoff ($)' : 'Amount paid ($)', 'amount')}
        {op === 'quote' && <label htmlFor="finance-quote-until" className={style}>Good through
          <Input id="finance-quote-until" required type="date" name="until" value={until} onChange={event => setUntil(event.target.value)} />
        </label>}
        <ProofSelect org={org} file={file} slot={op === 'settle' ? 'settlement' : op} firstDay={day}
          lastDay={op === 'quote' ? until : op === 'release' ? new Date().toISOString().slice(0,10) : day} />
      </>}
    </div>
    {payment && Number.isFinite(Number(payment)) && <p>Remaining principal · {dollars(file.balance - Math.round(Number(payment) * 100))}</p>}
    {field('note', op === 'settle' ? 'Explain any difference from principal' : 'Notes (optional)', undefined, '', true)}
  </>;
}

export function ChangeForm({ org, file, op, submit, close, busy, error }: {
  org: string; file: FinanceRecord; op: LedgerAction; submit: (data: Record<string, string>) => void;
  close: () => void; busy: boolean; error: string;
}) {
  const note = ['terms', 'replace', 'reverse', 'void'].includes(op);
  return <form autoComplete="off" className={surface} onSubmit={e => { e.preventDefault(); submit(strings(e.currentTarget)); }}>
    <fieldset className="min-w-0 space-y-4" disabled={busy}>
      <h2 className="text-lg font-semibold">{actionTitles[op]}</h2>
      {op === 'terms' ? <TermsForm file={file} /> : op === 'attach' || op === 'replace' ?
        <EvidenceForm org={org} file={file} replace={op === 'replace'} /> : op === 'reverse' ?
          <p>Restore the last principal payment to the balance. The original event and reversal stay in history.</p> :
          op === 'void' ? <p>Use only for an unused record entered in error. This removes the hold and keeps the history.</p> :
            <Transaction org={org} file={file} op={op} />}
      {note && field('reason','Reason for this change')}
      {op !== 'attach' && <label className="flex items-start gap-2 font-medium">
        <input type="checkbox" required className="mt-0.5 size-4" />I reviewed the details for this machine and lender.
      </label>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={close}>Cancel</Button>
        <Button type="submit">{busy ? 'Saving…' : 'Save entry'}</Button>
      </div>
    </fieldset>
  </form>;
}
