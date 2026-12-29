import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { kinds, uses } from '@/features/equipment/utils/classification';
import { choices } from '@/features/private-evidence/api';
import { fresh } from './api';
import { decimal, type Fields, type FileRecord } from './model';

const control = 'block h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm';
const grid = 'grid min-w-0 gap-4 sm:grid-cols-2';
const card = 'min-w-0 space-y-4 rounded-xl border bg-card p-4 sm:p-5';
const yesNo = { yes: 'Yes', no: 'No' };
const meters = { working: 'Working', broken: 'Inoperative', replaced: 'Replaced or reset', rollover: 'Rolled over',
  mismatch: 'Display mismatch', unavailable: 'No applicable meter' };
const categories = { parts: 'Parts', labor: 'Internal labor', outside: 'Outside work', other: 'Other' };

type Form = { values: Fields; update: (values: Fields) => void; locked: boolean };
type FieldProps = Form & { name: string; label: string; options?: Record<string, string>; type?: 'date' | 'amount' | 'reading';
  hint?: string; required?: boolean; disabled?: boolean };

function Field({ name, label, options, type, hint, required, disabled, values, update, locked }: FieldProps) {
  const id = useId();
  const props = { id, value: values[name] ?? '', required, disabled: locked || disabled,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      const next = { ...values, [name]: e.target.value };
      // An earlier attestation does not cover a changed agreement or intake.
      if (next.checked === 'yes') next.checked = 'no';
      if (name === 'settlement') delete next.settled;
      update(next);
    } };
  const numeric = type === 'amount' || type === 'reading';
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">{label}</label>
      {options ? (
        <select {...props} className={control}>
          <option value="">Choose…</option>
          {Object.entries(options).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
        </select>
      ) : (
        <Input {...props} type={type === 'date' ? 'date' : 'text'} placeholder={hint}
          pattern={numeric ? type === 'reading' ? '[0-9]{1,8}([.][0-9]{1,2})?' : decimal : undefined}
          title={numeric ? 'Enter a non-negative number with up to two decimal places' : undefined}
          inputMode={numeric ? 'decimal' : undefined} maxLength={350} />
      )}
    </div>
  );
}

function Check({ name, text, values, update, locked }: Form & { name: string; text: string }) {
  return <label className="flex items-start gap-2 text-sm">
    <input type="checkbox" className="mt-1" disabled={locked} checked={values[name] === 'yes'}
      onChange={e => update({ ...values, [name]: e.target.checked ? 'yes' : 'no' })} />{text}</label>;
}

function Meter(form: Form) {
  return <>
    <Field {...form} name="meter" label="Meter condition" options={meters} />
    <Field {...form} name="hours" label="Displayed hours" type="reading" hint="Leave unknown hours blank" />
  </>;
}

export function Purchase(form: Form & { existing: boolean }) {
  const { values, existing } = form;
  return <>
    <section className={card}>
      <h2 className="text-lg font-semibold">Machine</h2>
      <p className="text-sm text-muted-foreground">{existing
        ? 'The fleet record supplies the identity and classification. Its operating hours and team stay unchanged.'
        : 'Save the purchase before delivery. Receipt creates the shop-owned equipment record.'}</p>
      <div className={grid}>
        <Field {...form} name="name" label="Equipment name" required disabled={existing} />
        <Field {...form} name="serial" label="Full serial, PIN or VIN" disabled={existing} />
        <Field {...form} name="make" label="Manufacturer" disabled={existing} />
        <Field {...form} name="model" label="Model" disabled={existing} />
        <Field {...form} name="kind" label="Equipment class" options={kinds} disabled={existing} />
        <Field {...form} name="use" label="Intended use at purchase" options={uses} disabled={existing} />
        <Field {...form} name="identifier" label="Identifier type"
          options={{ serial: 'Serial number', pin: 'Product identification number (PIN)', vin: 'Vehicle identification number (VIN)', other: 'Other' }} />
        <Field {...form} name="year" label="Model year" />
        <Field {...form} name="location" label="Receiving location" disabled={existing} />
      </div>
    </section>
    <section className={card}>
      <h2 className="text-lg font-semibold">Seller and purchase</h2>
      <div className={grid}>
        <Field {...form} name="seller" label="Seller’s legal name" />
        <Field {...form} name="source" label="Purchase source" hint="Auction, dealer, private seller…" />
        <Field {...form} name="reference" label="Invoice or lot reference" />
        <Field {...form} name="day" label="Purchase date" type="date" />
        <Field {...form} name="price" label="Purchase price ($)" type="amount" />
        <Field {...form} name="premium" label="Buyer’s premium ($)" type="amount" />
        <Field {...form} name="freight" label="Freight ($)" type="amount" />
        <Field {...form} name="fees" label="Other fees ($)" type="amount" />
        <Field {...form} name="tax" label="Purchase tax paid ($)" type="amount" />
        <Field {...form} name="taxBasis" label="Purchase tax treatment"
          options={{ paid: 'Tax paid', resale: 'Resale certificate', other: 'Other reviewed treatment' }} />
        {values.taxBasis === 'other' && <Field {...form} name="taxNote" label="Tax review reference" />}
      </div>
    </section>
    <section className={card}>
      <h2 className="text-lg font-semibold">Liens and financing</h2>
      <div className={grid}>
        <Field {...form} name="priorLien" label="Prior lender to clear?" options={yesNo} />
        <Field {...form} name="financed" label="Shop financing or floorplan?" options={yesNo} />
        {values.financed === 'yes' && <>
          <Field {...form} name="lender" label="Shop lender" />
          <Field {...form} name="payoffDue" label="Payoff due" type="date" />
          <Field {...form} name="advance" label="Advance ($)" type="amount" />
          <Field {...form} name="balance" label="Payoff balance at intake ($)" type="amount" />
        </>}
      </div>
      {values.financed === 'yes' && <p className="text-sm text-muted-foreground">
        Receiving stock opens a private financing record. Payoff and release evidence stay separate from purchase cost.</p>}
    </section>
    <section className={card}>
      <h2 className="text-lg font-semibold">Physical intake</h2>
      <div className={grid}>
        <Field {...form} name="arrived" label="Arrival date" type="date" />
        <Field {...form} name="notes" label="Inspection or search reference" />
        <Meter {...form} />
      </div>
      <Check {...form} name="checked" text="I matched the plate to the paperwork and checked the seller, liens and equipment history." />
    </section>
  </>;
}

export function CostSheet({ file, rows, update, locked }: {
  file: FileRecord; rows: Fields[]; update: (rows: Fields[]) => void; locked: boolean;
}) {
  const jobs = Object.fromEntries(file.jobs.map(job => [job.id, job.name + ' · ' + job.id.slice(-6)]));
  return <section className={card}>
    <h2 className="text-lg font-semibold">Reconditioning costs</h2>
    <p className="text-sm text-muted-foreground">Enter actual costs once. Work order references do not import customer prices or move stock.</p>
    {!rows.length && <p className="text-sm">No costs recorded.</p>}
    {rows.map((line, index) => {
      const form = { values: line, locked, update: (next: Fields) => update(rows.map((v, i) => index === i ? next : v)) };
      return <div className="space-y-3 border-t pt-3" key={index}>
        <div className={grid}>
          <Field {...form} name="category" label="Cost type" options={categories} required />
          <Field {...form} name="amount" label="Actual cost ($)" type="amount" required />
          <Field {...form} name="detail" label="Description or receipt" required />
          {(file.jobs.length > 0 || line.job) && <Field {...form} name="job" label="Work order (optional)"
            options={line.job && !jobs[line.job] ? { ...jobs, [line.job]: 'Prior work order · ' + line.job.slice(-6) } : jobs} />}
        </div>
        {!locked && <Button type="button" variant="ghost" size="sm"
          onClick={() => update(rows.filter((_, i) => i !== index))}><Trash2 />Remove cost</Button>}
      </div>;
    })}
    {!locked && <Button type="button" variant="outline" disabled={rows.length >= 100}
      onClick={() => update([...rows, { category: 'parts' }])}><Plus />Add cost</Button>}
  </section>;
}

function Buyer(form: Form & { org: string }) {
  const [term, setTerm] = useState('');
  const [search, setSearch] = useState('');
  const query = useQuery({ ...fresh, queryKey: ['equipment-trade', form.org, 'buyers', search],
    queryFn: () => choices(form.org, 'customer', search), enabled: !form.locked });
  const options = Object.fromEntries((query.data ?? []).map(row => [row.id, row.name]));
  if (form.values.customer && !options[form.values.customer]) options[form.values.customer] = form.values.buyer || 'Selected buyer';
  return <>
    {!form.locked && <div className="flex min-w-0 items-end gap-2">
      <Input aria-label="Find customer for certificate" placeholder="Customer name" value={term}
        onChange={e => setTerm(e.target.value)} maxLength={100} />
      <Button variant="outline" type="button" onClick={() => setSearch(term.trim())}>Find</Button>
    </div>}
    <Field {...form} name="customer" label="Customer for certificate (optional)" options={options} />
    {query.isError && <p role="alert">Could not load customers.</p>}
  </>;
}

export function Sale(form: Form & { org: string; financed: boolean }) {
  return <section className={card}>
    <h2 className="text-lg font-semibold">Sale agreement</h2>
    <p className="text-sm text-muted-foreground">Match the agreement to the machine. Record the amounts and tax decision your shop reviewed.</p>
    <div className={grid}>
      <Field {...form} name="buyer" label="Buyer’s legal name" />
      <Field {...form} name="address" label="Buyer’s address" />
      <Field {...form} name="reference" label="Signed agreement reference" />
      <Field {...form} name="day" label="Sale date" type="date" />
      <Field {...form} name="price" label="Selling price ($)" type="amount" />
      <Field {...form} name="trade" label="Trade-in credit ($)" type="amount" />
      <Field {...form} name="tax" label="Sales tax ($)" type="amount" />
      <Field {...form} name="surcharge" label="Surcharge ($)" type="amount" />
      <Field {...form} name="taxBasis" label="Sale tax treatment"
        options={{ taxed: 'Tax collected', certificate: 'Buyer certificate', other: 'Other reviewed treatment' }} />
      <Field {...form} name="terms" label="Sale terms" options={{ as_is: 'As is / where is', warranty: 'Written warranty' }} />
      {form.values.taxBasis === 'certificate' && <Buyer {...form} />}
      {form.values.taxBasis === 'other' && <Field {...form} name="taxNote" label="Tax review reference" />}
      <Meter {...form} />
      <Field {...form} name="payment" label="Payment reference" />
      <Field {...form} name="notes" label="Handoff details" />
    </div>
    {form.financed && <div className="space-y-3 rounded-lg border p-3">
      <Field {...form} name="settlement" label="Lender settlement reference" />
      <Check {...form} name="settled" text="I confirmed payoff and the lender’s release for this unit." />
    </div>}
    <Check {...form} name="checked" text="I confirmed payment, terms, tax treatment and physical custody. The machine is back from any rental and ready for handoff." />
  </section>;
}
