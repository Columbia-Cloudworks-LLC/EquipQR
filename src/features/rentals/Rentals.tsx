import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, KeyRound, LockKeyhole, Plus } from 'lucide-react';
import { isShopAdmin } from '@/components/settings/settingsRoutes';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useAuth } from '@/hooks/useAuth';
import { caption } from '@/features/private-evidence/model';
import { uses } from '@/features/equipment/utils/classification';
import { available, fresh, manage, rentalKeys, rentals } from './api';
import { matches, path, stages, type Row } from './model';
import { Editor } from './Editor';

function Reserve({ org, user, equipment }: { org: string; user: string; equipment?: string }) {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const cache = useQueryClient();
  const navigate = useNavigate();
  const query = useQuery({ ...fresh, queryKey: [...rentalKeys(org, user), 'units', equipment, search],
    queryFn: () => available(org, search, equipment) });
  const unit = query.data?.find(item => item.id === (equipment || selected));
  async function reserve() {
    if (!unit || busy) return;
    setBusy(true);
    try {
      const file = await manage(org, 'create', { equipment: unit.id, id: crypto.randomUUID() });
      void cache.invalidateQueries({ queryKey: ['rental-status', org] });
      void cache.invalidateQueries({ queryKey: ['equipment-trade', org], refetchType: 'none' });
      navigate(path + '?id=' + file.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Check availability.');
      setBusy(false);
    }
  }
  return <fieldset disabled={busy} className="min-w-0 space-y-3 rounded-xl border bg-card p-4 text-sm">
    <h2 className="text-base font-semibold">Reserve equipment</h2>
    <p>Choose an active, shop-owned machine classified for rental. A draft holds the machine against another rental or sale.</p>
    {!equipment && <Input aria-label="Find rental equipment" type="search" placeholder="Find by machine or serial"
      value={search} onChange={e => { setSearch(e.target.value); setSelected(''); }} />}
    {query.isError ? <p role="alert">Could not check availability.</p> : !query.data ? <p>Checking availability…</p> :
      !query.data.length ? <p>No matching equipment available. Check classification, open rentals and transfers.</p> :
      <div className="flex flex-wrap items-center gap-3">
        {equipment ? <strong>{unit?.name} · {unit?.serial}</strong> :
          <select aria-label="Available equipment" className="h-11 w-full min-w-0 sm:flex-1 rounded-md border bg-background px-2"
            value={selected} onChange={e => setSelected(e.target.value)}>
            <option value="">Select a machine</option>
            {query.data.map(item => <option key={item.id} value={item.id}>
              {item.name} · {item.serial} · {caption(uses, item.use)}
            </option>)}
          </select>}
        <Button disabled={!unit} onClick={() => void reserve()}>Reserve and start draft</Button>
      </div>}
    {error && <p role="alert">{error}</p>}
  </fieldset>;
}

function Register({ org, user, equipment, rows }: { org: string; user: string; equipment?: string; rows: Row[] }) {
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState(equipment ? 'all' : 'active');
  const [adding, setAdding] = useState(false);
  const { formatDateTime: stamp } = useFormatTimestamp();
  const today = new Date().toISOString().slice(0, 10);
  const items = rows.filter(r => [r.machine.name, r.machine.serial, r.renter, r.reference, r.confirmation]
    .join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  const view = (value: string) => items.filter(r => matches(r, value, today));
  const visible = view(group);
  const gross = rows.filter(r => r.stage === 'closed').reduce((sum, r) => sum + Math.round(Number(r.rent) * 100), 0);
  return <>
    {equipment && <div className="flex flex-wrap gap-4 text-sm text-primary">
      <Link to={path}>← All rentals</Link><Link to={'/dashboard/equipment/' + equipment}>Equipment record →</Link>
    </div>}
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight"><KeyRound className="size-6 text-primary" />
          Rentals &amp; returns</h1>
        {equipment && rows.length > 0 && <p className="font-medium">{rows[0].machine.name} · {rows[0].machine.serial}</p>}
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><LockKeyhole className="size-4" />Private to active owners and admins</p>
      </div>
      <Button variant={adding ? 'outline' : 'default'} onClick={() => setAdding(!adding)} aria-expanded={adding}>{adding ? 'Dismiss' : <><Plus />New rental</>}</Button>
    </header>
    {adding && <Reserve org={org} user={user} equipment={equipment} />}
    <section aria-label="Rental overview" className="grid grid-cols-2 gap-4 rounded-xl border bg-card p-4 md:grid-cols-4">
      {Object.entries({ overdue: 'Past due', called: 'Pickup queue', returned: 'Turnaround' }).map(([key, name]) =>
        <button key={key} onClick={() => { setSearch(''); setGroup(key); }} className="text-left hover:text-primary">
          <span className="text-xs text-muted-foreground">{name}</span>
          <strong className="block text-xl tabular-nums">{rows.filter(r => matches(r, key, today)).length}</strong>
        </button>)}
      <div className="min-w-0 break-words"><span className="text-xs text-muted-foreground">Rent on closed files</span>
        <strong className="block text-xl tabular-nums">{(gross / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })}</strong>
      </div>
    </section>
    <Input aria-label="Search rentals" type="search" autoComplete="off" placeholder="Machine, serial or renter"
      value={search} onChange={e => setSearch(e.target.value)} />
    <div className="flex flex-wrap gap-2">
      {Object.entries({ active: 'Active', overdue: 'Past due', ...stages, all: 'All' }).map(([key, name]) =>
        <Button key={key} size="sm" aria-pressed={group === key} variant={group === key ? 'default' : 'outline'}
          onClick={() => setGroup(key)}>{name} {view(key).length}</Button>)}
    </div>
    <section aria-label="Rental register" className="divide-y rounded-xl border bg-card text-sm">
      {!visible.length && <div className="space-y-2 p-8 text-center"><h2 className="font-semibold">No matching rentals</h2>
        <p>Start a rental here or check ownership and intended use on the <Link className="underline" to="/dashboard/equipment">equipment page</Link>.</p></div>}
      {visible.map(row => <Link key={row.id} to={path + '?id=' + row.id}
        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4 hover:bg-muted/50 md:grid-cols-[1.2fr_1fr_1fr_auto]">
        <div className="min-w-0 [overflow-wrap:anywhere]"><strong>{row.machine.name}</strong>
          <p className="text-muted-foreground">{row.machine.serial}</p></div>
        <div className="min-w-0 [overflow-wrap:anywhere]">{row.renter ?? 'Renter pending'}
          <p className="text-muted-foreground">{row.reference}</p></div>
        <div className="space-y-1"><strong className={matches(row, 'overdue', today) ? 'text-destructive' : ''}>
          {matches(row, 'overdue', today) ? 'Past due' : stages[row.stage]}</strong>
          {row.depositHold && <span className="font-medium">Deposit on hold</span>}
          {row.rerentalHold && <span className="font-medium">Re-rental on hold</span>}
          <p className="text-xs text-muted-foreground">{row.off ? 'Off ' + stamp(row.off) : row.due && 'Due ' + row.due}</p>
          {row.confirmation && <p className="font-mono text-xs">{row.confirmation}</p>}
        </div>
        <span className="ml-auto"><span className="sr-only">Open rental</span><ArrowRight aria-hidden className="size-4" /></span>
      </Link>)}
    </section>
  </>;
}

function RentalDesk({ org, user }: { org: string; user: string }) {
  const [params] = useSearchParams();
  const cache = useQueryClient();
  const id = params.get('id');
  const equipment = params.get('equipment') || undefined;
  const key = rentalKeys(org, user);
  const list = useQuery({ ...fresh, queryKey: [...key, 'register', equipment], enabled: !id, queryFn: () => rentals(org, equipment) });
  const record = useQuery({ ...fresh, queryKey: [...key, 'file', id], enabled: !!id, refetchOnWindowFocus: false,
    refetchOnReconnect: false, queryFn: () => manage(org, 'open', { id }) });
  const query = id ? record : list;
  return <main data-clarity-mask="true" className="mx-auto w-full min-w-0 max-w-6xl space-y-5 p-4 sm:p-6">
    {query.isError ? <div role="alert">Cannot load this record. Check your connection and access.
      <Button variant="link" onClick={() => void query.refetch()}>Retry</Button><Link to={path}>All rentals</Link></div> :
      id && record.data ? <Editor key={id + '/' + record.data.revision} file={record.data} org={org}
        refresh={() => void record.refetch()} saved={file => cache.setQueryData([...key, 'file', id], file)} /> :
        !id && list.data ? <Register key={equipment ?? 'all'} rows={list.data} equipment={equipment} org={org} user={user} /> :
          <p role="status">Loading rentals…</p>}
  </main>;
}

export default function Rentals() {
  const { user } = useAuth();
  const { currentOrganization } = useOrganization();
  if (!user || !currentOrganization || !isShopAdmin(currentOrganization))
    return <p className="p-6">Rentals and returns require active owner or administrator access.</p>;
  return <RentalDesk key={currentOrganization.id + user.id} org={currentOrganization.id} user={user.id} />;
}
