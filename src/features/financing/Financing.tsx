import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, Landmark, Plus } from 'lucide-react';
import { isShopAdmin } from '@/components/settings/settingsRoutes';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/hooks/useAuth';
import { useOrganization } from '@/contexts/OrganizationContext';
import { accounts, financeChoices, privateQuery, recordRequest } from './api';
import { TermsForm, dropdown, surface } from './Forms';
import { strings } from './entries';
import { Ledger } from './Ledger';
import { dollars, financePath, financeStages, inGroup, nextReview, outstanding, products, type FinanceRow } from './model';

type Scope = { org: string; user: string; unit?: string };

function NewClaim({ org, user, unit }: Scope) {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const cache = useQueryClient();
  const options = useQuery({ ...privateQuery, queryKey: ['financing',org,user,'machines',unit,search],
    queryFn: () => financeChoices(org,search,unit) });
  const machine = options.data?.find(row => row.id === (unit || selected));

  async function create(terms: Record<string,string>) {
    if (!machine || busy) return;
    setBusy(true);
    try {
      const file = await recordRequest(org, 'create', { id: crypto.randomUUID(), equipment: machine.id, terms });
      for (const prefix of ['financing','equipment-trade','rentals','transport']) {
        void cache.invalidateQueries({ queryKey: [prefix,org], refetchType: 'none' });
      }
      navigate(financePath + '?id=' + file.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Check the details and try again.');
      setBusy(false);
    }
  }

  return <fieldset className={surface} disabled={busy}>
    <h2 className="text-lg font-semibold">New loan or lien</h2>
    <p>For a financed purchase, receive it into stock first. That creates its financing record.
      Use this form for a separate agreement or claim on a shop machine.</p>
    {!unit && <Input type="search" autoComplete="off" aria-label="Find a machine" placeholder="Name or serial"
      value={search} onChange={e => { setSearch(e.target.value); setSelected(''); }} />}
    {options.isError ? <p role="alert">Unable to check equipment.</p> : !options.data ? <p>Checking shop machines…</p> :
      !options.data.length ? <p>No eligible equipment. Check ownership, class, serial and pending acquisitions.</p> :
        unit ? <strong>{machine?.name} · {machine?.serial}</strong> :
          <select className={dropdown} value={selected} aria-label="Shop equipment" onChange={e => setSelected(e.target.value)}>
            <option value="">Choose a machine</option>
            {options.data.map(row => <option key={row.id} value={row.id}>{row.name} · {row.serial}</option>)}
          </select>}
    {machine && <form key={machine.id} className="space-y-4" autoComplete="off" onSubmit={e => {
      e.preventDefault(); void create(strings(e.currentTarget));
    }}>
      <TermsForm />
      <label className="flex items-start gap-2 font-medium"><input className="mt-0.5 size-4" type="checkbox" required />
        I checked for duplicate claims and understand this will hold resale and require a rental review.</label>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <Button type="submit">{busy ? 'Saving…' : 'Create record'}</Button>
    </form>}
  </fieldset>;
}

const tabs = { active: 'Active', review: 'Needs review', late: 'Overdue', soon: 'Next 30 days', ...financeStages, all: 'All' };

function Register({ rows, ...scope }: Scope & { rows: FinanceRow[] }) {
  const [group, setGroup] = useState(scope.unit ? 'all' : 'active');
  const [term, setTerm] = useState('');
  const [creating, setCreating] = useState(false);
  const today = new Date().toISOString().slice(0,10);
  const active = rows.filter(outstanding);
  const filtered = rows.filter(row => [row.name,row.serial,row.lender,row.reference,row.filing].join(' ')
    .toLowerCase().includes(term.toLowerCase().trim()));
  const show = (key: string) => filtered.filter(row => inGroup(row,key,today));
  const visible = show(group);

  return <>
    {scope.unit && <nav className="flex flex-wrap gap-4 text-sm font-medium text-primary">
      <Link to={'/dashboard/equipment/' + scope.unit}>← Equipment</Link>
      <Link to={financePath}>All financing →</Link>
    </nav>}
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <Landmark className="size-6 text-primary" />Financing &amp; liens</h1>
        <p className="mt-1 text-sm text-muted-foreground">{scope.unit ? rows[0]?.name ?? 'Equipment financing' :
          'Private register for active owners and admins'}</p>
      </div>
      <Button variant={creating ? 'outline' : 'default'} aria-expanded={creating} onClick={() => setCreating(!creating)}>
        {creating ? 'Dismiss' : <><Plus />New loan or lien</>}</Button>
    </header>
    {creating && <NewClaim {...scope} />}
    <section aria-label="Financing overview" className="grid grid-cols-2 gap-4 rounded-xl border bg-card p-4 sm:grid-cols-4">
      <div><p className="text-sm text-muted-foreground">Outstanding principal</p>
        <strong className="text-xl tabular-nums">{dollars(active.reduce((sum,row) => sum + row.balance,0))}</strong></div>
      {(['late','soon','paid'] as const).map(key => <button key={key} className="text-left hover:text-primary"
        onClick={() => { setTerm(''); setGroup(key); }}>
        <p className="text-sm text-muted-foreground">{tabs[key]}</p>
        <strong className="text-xl">{rows.filter(row => inGroup(row,key,today)).length}</strong>
      </button>)}
    </section>
    <Input autoComplete="off" type="search" value={term} aria-label="Search financing" onChange={e => setTerm(e.target.value)}
      placeholder="Machine, serial or lender" />
    <div className="flex flex-wrap gap-2">
      {Object.entries(tabs).map(([key,label]) => <Button key={key} size="sm" variant={group === key ? 'default' : 'outline'}
        aria-pressed={group === key} onClick={() => setGroup(key)}>{label} {show(key).length}</Button>)}
    </div>
    <section aria-label="Financing records" className="divide-y rounded-xl border bg-card text-sm">
      {!visible.length && <p className="p-6 text-center">No matching loans or liens. Check the filters or open a purchase record.</p>}
      {visible.map(row => {
        const when = nextReview(row);
        return <Link key={row.id} to={financePath + '?id=' + row.id}
          className="grid items-center gap-2 p-4 hover:bg-muted/50 md:grid-cols-[1.2fr_1fr_1fr_1fr_auto]">
          <div><strong>{row.name}</strong><p className="text-muted-foreground">{row.serial} · {products[row.kind]}</p></div>
          <div><strong>{row.lender}</strong><p>{row.reference}</p></div>
          <div><p>{financeStages[row.stage]}</p>
            {row.kind !== 'lien' && row.stage !== 'void' && <strong className="tabular-nums">{dollars(row.balance)}</strong>}</div>
          <div>
            {when?.date && <p className={when.date < today ? 'text-destructive' : 'font-medium'}>{when.label} · {when.date}</p>}
            {row.alerts.length > 0 && <p className="text-muted-foreground">{row.alerts[0]}</p>}
          </div>
          <ChevronRight className="hidden size-4 md:block" />
        </Link>;
      })}
    </section>
  </>;
}

function Office({ org,user }: Scope) {
  const [params] = useSearchParams();
  const cache = useQueryClient();
  const id = params.get('id');
  const unit = params.get('equipment') || undefined;
  const key = ['financing',org,user];
  const list = useQuery({ ...privateQuery, queryKey: [...key,'list',unit], enabled: !id,
    queryFn: () => accounts(org,unit), refetchInterval: 60000 });
  const itemKey = [...key,'file',id];
  const file = useQuery({ ...privateQuery, queryKey: itemKey, enabled: !!id, queryFn: () => recordRequest(org,'open',{ id }),
    refetchOnWindowFocus: false, refetchOnReconnect: false });
  const query = id ? file : list;

  return <main data-clarity-mask="true" className="mx-auto w-full min-w-0 max-w-6xl space-y-4 p-4 [overflow-wrap:anywhere] sm:p-6">
    {query.isError ? <div role="alert">Check your connection and access to financing.
      <Button variant="link" onClick={() => void query.refetch()}>Retry</Button><Link to={financePath}>All financing</Link></div> :
      id && file.data ? <Ledger key={id + '/' + file.data.revision} file={file.data} org={org}
        saved={value => cache.setQueryData(itemKey,value)} refresh={() => void file.refetch()} /> :
        list.data ? <Register key={unit} rows={list.data} org={org} user={user} unit={unit} /> :
          <p role="status">Loading financing…</p>}
  </main>;
}

export default function Financing() {
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  if (!user || !currentOrganization || !isShopAdmin(currentOrganization)) {
    return <p className="p-6">Financing requires active owner or administrator access.</p>;
  }
  return <Office key={currentOrganization.id + user.id} org={currentOrganization.id} user={user.id} />;
}
