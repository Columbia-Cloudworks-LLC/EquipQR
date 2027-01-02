import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronRight, LockKeyhole, Plus, Truck } from 'lucide-react';
import { isShopAdmin } from '@/components/settings/settingsRoutes';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/hooks/useAuth';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { useOrganization } from '@/contexts/OrganizationContext';
import { loadBoard, transportQuery, tripOptions, tripRequest } from './api';
import { legs, tripMatches, tripStages, transportPath, type Filter, type TripRow } from './model';
import { TripEditor } from './TripEditor';
import { box, selectStyle } from './TripFields';

type BoardProps = { org: string; user: string; filter: Filter };

function Booking({ org, user, filter }: BoardProps) {
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [leg, setLeg] = useState('');
  const [search, setSearch] = useState('');
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const options = useQuery({
    ...transportQuery, queryKey: ['transport', org, user, 'sources', filter, leg, search],
    queryFn: () => tripOptions(org, filter, leg, search),
  });
  const item = options.data?.find(option => option.leg + option.source === choice);
  const missing = item && (!item.manifest.name || !item.manifest.serial || !item.manifest.kind || !item.manifest.party ||
    (item.leg !== 'move' && (!item.manifest.site || !item.manifest.reference)));
  async function book() {
    if (busy || !item) return;
    setBusy(true);
    try {
      const trip = await tripRequest(org, 'create', {
        id: crypto.randomUUID(), leg: item.leg, source: item.source, sourceRevision: item.revision,
      });
      for (const key of ['equipment-trade', 'rentals', 'transport-status']) {
        void cache.invalidateQueries({ queryKey: [key, org], refetchType: 'none' });
      }
      navigate(transportPath + '?id=' + trip.id);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Check the source and try again.');
      setBusy(false);
    }
  }

  return <fieldset disabled={busy} className={box}>
    <h2 className="font-semibold">Book a trip</h2>
    <p className="text-muted-foreground">Choose a saved purchase, sale, rental or available shop machine.
      Booking reserves the trip and holds the related handoff until review. Save just one trip for each leg.</p>
    <div className="grid min-w-0 gap-3 sm:grid-cols-[13rem_minmax(0,1fr)]">
      <select aria-label="Trip type" className={selectStyle} value={leg} onChange={e => { setLeg(e.target.value); setChoice(''); }}>
        <option value="">All trip types</option>
        {Object.entries(legs).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </select>
      <Input aria-label="Find a load" placeholder="Machine, serial, party or reference" autoComplete="off" value={search}
        type="search" onChange={e => { setSearch(e.target.value); setChoice(''); }} />
    </div>
    {options.isError ? <p role="alert">Could not load available trips.</p> : !options.data ? <p>Checking availability…</p> :
      !options.data.length ? <p>No available loads. Check the source stage and existing trips. For returns, record the call-off on the rental when applicable.</p> :
      <>
        <select aria-label="Available load" className={selectStyle} value={choice} onChange={e => setChoice(e.target.value)}>
          <option value="">Select a load</option>
          {options.data.map(option => <option key={option.leg + option.source} value={option.leg + option.source}>
            {[legs[option.leg], option.manifest.name, option.manifest.serial, option.manifest.party, option.manifest.reference].filter(Boolean).join(' · ')}
          </option>)}
        </select>
        {missing && <p>Save the machine serial, class, party, reference and address on the source first.</p>}
        <Button onClick={() => void book()} disabled={!item || !!missing}>{busy ? 'Booking…' : 'Book trip'}</Button>
      </>}
    {problem && <p role="alert">{problem}</p>}
  </fieldset>;
}

function Board({ rows, ...props }: BoardProps & { rows: TripRow[] }) {
  const { filter } = props;
  const { formatDateTime } = useFormatTimestamp();
  const back = filter.rental ? '/dashboard/rentals?id=' + filter.rental : filter.trade ?
    '/dashboard/acquisitions?id=' + filter.trade : filter.equipment ? '/dashboard/equipment/' + filter.equipment : '';
  const [adding, setAdding] = useState(!!back && rows.length === 0);
  const [group, setGroup] = useState(back ? 'all' : 'active');
  const [search, setSearch] = useState('');
  const now = Date.now();
  const items = rows.filter(row => [row.manifest.name, row.manifest.serial, row.ticket, row.driver, row.origin, row.destination, row.manifest.party]
    .join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  const visible = (key: string) => items.filter(row => tripMatches(row, key, now));
  const matches = visible(group);

  return <>
    {back && <div className="flex flex-wrap gap-4 text-sm font-medium text-primary">
      <Link to={back}>← Back to {filter.rental ? 'rental' : filter.trade ? 'purchase or sale' : 'equipment'}</Link>
      <Link to={transportPath}>All trips →</Link>
    </div>}
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight"><Truck className="size-6 text-primary" />
          Delivery &amp; transport</h1>
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><LockKeyhole className="size-4" />
          {back ? 'Trips for this record' : 'Private to active owners and admins'}</p>
      </div>
      <Button variant={adding ? 'outline' : 'default'} aria-expanded={adding} onClick={() => setAdding(!adding)}>{adding ? 'Dismiss' : <><Plus />New trip</>}</Button>
    </header>
    {adding && <Booking {...props} />}
    <div className="grid grid-cols-2 gap-3 rounded-xl border bg-card p-4 sm:grid-cols-4">
      {Object.entries({ planned: 'Loadout queue', moving: 'On the road', late: 'Past scheduled time', arrived: 'Awaiting proof' })
        .map(([key, label]) => <button key={key} className="text-left text-sm hover:text-primary"
          onClick={() => { setGroup(key); setSearch(''); }}>
          {label}<strong className="block text-xl tabular-nums">{rows.filter(row => tripMatches(row, key, now)).length}</strong>
        </button>)}
    </div>
    <Input type="search" autoComplete="off" aria-label="Search trips" placeholder="Machine, ticket or driver"
      value={search} onChange={e => setSearch(e.target.value)} />
    <div className="flex flex-wrap gap-2">
      {Object.entries({ active: 'Active', ...tripStages, issues: 'Open exceptions', late: 'Late', all: 'All' }).map(([key, label]) =>
        <Button key={key} variant={group === key ? 'default' : 'outline'} size="sm" aria-pressed={group === key}
          onClick={() => setGroup(key)}>{label} {visible(key).length}</Button>)}
    </div>
    <section aria-label="Transport register" className="divide-y rounded-xl border bg-card text-sm">
      {!matches.length && <p className="p-8 text-center">No matching trips. Start from a saved transaction or book a shop move.</p>}
      {matches.map(row => {
        const when = row.stage === 'planned' ? row.start : row.arrived ?? row.due;
        return <Link className="grid gap-2 p-4 hover:bg-muted/50 sm:grid-cols-[1fr_1.2fr_1fr_auto] sm:items-center"
          key={row.id} to={transportPath + '?id=' + row.id}>
          <div><strong>{row.manifest.name}</strong><p className="text-muted-foreground">{legs[row.leg]} · {row.manifest.serial}</p></div>
          <div><p>{row.origin ?? 'Pickup pending'} → {row.destination ?? 'Destination pending'}</p>
            <p className="text-muted-foreground">{[row.driver, row.ticket].filter(Boolean).join(' · ')}</p></div>
          <div><strong>{tripStages[row.stage]}{row.exception && ' · Exception'}</strong>
            {when && <p className={tripMatches(row, 'late', now) ? 'text-destructive' : 'text-muted-foreground'}>
              {row.arrived ? 'Arrived ' : row.stage === 'planned' ? 'Pickup ' : 'Due '}{formatDateTime(when)}</p>}
          </div>
          <ChevronRight className="hidden size-4 sm:block" />
        </Link>;
      })}
    </section>
  </>;
}

function DispatchBoard({ org, user }: { org: string; user: string }) {
  const [params] = useSearchParams();
  const cache = useQueryClient();
  const id = params.get('id');
  const filter = { trade: params.get('trade') || undefined, equipment: params.get('equipment') || undefined,
    rental: params.get('rental') || undefined };
  const key = ['transport', org, user];
  const board = useQuery({ ...transportQuery, queryKey: [...key, 'board', filter], queryFn: () => loadBoard(org, filter),
    enabled: !id, refetchInterval: 60000 });
  const trip = useQuery({ ...transportQuery, queryKey: [...key, 'trip', id], queryFn: () => tripRequest(org, 'open', { id }),
    enabled: !!id, refetchOnWindowFocus: false, refetchOnReconnect: false });
  const query = id ? trip : board;
  return <main data-clarity-mask="true" className="mx-auto w-full min-w-0 max-w-6xl space-y-4 p-4 [overflow-wrap:anywhere] sm:p-6">
    {query.isError ? <div role="alert">Could not open transport. Check your connection and access.
      <Button variant="link" onClick={() => void query.refetch()}>Retry</Button><Link to={transportPath}>All trips</Link></div> :
      id && trip.data ? <TripEditor key={id + '/' + trip.data.revision} trip={trip.data} org={org}
        saved={record => cache.setQueryData([...key, 'trip', id], record)} refresh={() => void trip.refetch()} /> :
        board.data ? <Board key={params.toString()} org={org} user={user} rows={board.data} filter={filter} /> :
          <p role="status">Loading transport…</p>}
  </main>;
}

export default function Transport() {
  const { currentOrganization: shop } = useOrganization();
  const { user } = useAuth();
  if (!shop || !user || !isShopAdmin(shop)) return <p className="p-6">Transport requires active owner or administrator access.</p>;
  return <DispatchBoard key={shop.id + user.id} org={shop.id} user={user.id} />;
}
