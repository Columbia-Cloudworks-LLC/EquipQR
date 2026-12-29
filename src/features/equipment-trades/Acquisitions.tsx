import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, ArrowLeftRight, Forklift, LockKeyhole, Plus, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { isShopAdmin } from '@/components/settings/settingsRoutes';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useAuth } from '@/hooks/useAuth';
import { openFile, register, fresh } from './api';
import { Editor } from './Editor';
import { path, stages, usd, type Catalog } from './model';

function Register({ rows }: { rows: Catalog }) {
  const [term, setTerm] = useState('');
  const [group, setGroup] = useState('current');
  const items = rows.filter(row => [row.name, row.serial, row.seller, row.buyer].join(' ').toLowerCase().includes(term.trim().toLowerCase()));
  const select = (value: string) => items.filter(row => value === 'current' ? ['draft', 'stock', 'selling'].includes(row.stage) : row.stage === value);
  const visible = select(group);
  const inventory = rows.filter(item => item.stage === 'stock' || item.stage === 'selling');
  return <>
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-2">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight"><ArrowLeftRight className="size-6 text-primary" />
          Acquisitions &amp; sales</h1>
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><LockKeyhole className="size-4" />Private to active owners and admins</p>
      </div>
      <Button asChild><Link to={path + '?new=1'}><Plus />New purchase</Link></Button>
    </header>
    <section aria-label="Inventory overview" className="grid grid-cols-2 gap-3 rounded-xl border bg-card p-4 md:grid-cols-4">
      {[['Awaiting intake', rows.filter(row => row.stage === 'draft').length],
        ['Units in stock', inventory.length], ['Invested in stock', usd(inventory.reduce((n, item) => n + item.totals.invested, 0))],
        ['Sales in review', inventory.filter(row => row.stage === 'selling').length]].map(([label, value]) =>
        <div key={label} className="min-w-0 space-y-1 break-words">
          <p className="text-xs text-muted-foreground">{label}</p><p className="text-lg font-semibold tabular-nums">{value}</p>
        </div>)}
    </section>
    <div className="space-y-3">
      <div className="relative">
        <Search className="absolute left-3 top-3 size-4 text-muted-foreground" />
        <Input type="search" autoComplete="off" aria-label="Search purchases and sales" className="pl-9" value={term}
          onChange={e => setTerm(e.target.value)} placeholder="Machine, serial, seller or buyer" />
      </div>
      <div className="flex flex-wrap gap-2">
        {Object.entries({ current: 'Active', ...stages }).map(([key, name]) => (
          <Button key={key} size="sm" aria-pressed={group === key} variant={group === key ? 'default' : 'outline'}
            onClick={() => setGroup(key)}>{name} <span className="tabular-nums opacity-75">{select(key).length}</span></Button>
        ))}
      </div>
    </div>
    <section aria-label="Purchase and sale records" className="divide-y rounded-xl border bg-card">
      {visible.length === 0 && <div className="space-y-3 px-4 py-10 text-center text-sm">
        <Forklift className="mx-auto size-8 text-muted-foreground" />
        <h2 className="font-semibold">{rows.length ? 'No matching records' : 'Start with a purchase or a machine already in stock'}</h2>
        <p className="text-muted-foreground">For existing shop equipment, open the machine and choose Acquisition &amp; resale.</p>
        <Button variant="outline" asChild><Link to="/dashboard/equipment">Find existing equipment</Link></Button>
      </div>}
      {visible.map(row => <Link key={row.id} to={path + '?id=' + row.id}
        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-4 text-sm transition-colors hover:bg-muted/60 md:grid-cols-[1.5fr_1fr_1fr_auto]">
        <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]"><strong>{row.name}</strong>
          <p className="text-muted-foreground">{[row.serial, row.day].filter(Boolean).join(' · ') || 'Intake pending'}</p></div>
        <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
          <span className="rounded bg-muted px-2 py-1 text-xs font-medium">{stages[row.stage]}</span>
          {row.payoffDue && <p className="text-xs font-medium text-primary">Payoff due {row.payoffDue}</p>}
        </div>
        <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
          <p className="font-medium tabular-nums">{usd(row.totals.invested)} invested</p>
          <p className="text-muted-foreground">{row.buyer ?? row.seller ?? 'Seller pending'}</p>
        </div>
        <ArrowRight className="ml-auto size-4" />
      </Link>)}
    </section>
  </>;
}

function Desk({ org, user }: { org: string; user: string }) {
  const [params] = useSearchParams();
  const cache = useQueryClient();
  const id = params.get('id') || undefined;
  const unit = id ? undefined : params.get('equipment') || undefined;
  const creating = !unit && !id && params.has('new');
  const key = ['equipment-trade', org, user];
  const rows = useQuery({ ...fresh, queryKey: [...key, 'register'], queryFn: () => register(org), enabled: !id && !unit && !creating });
  const record = useQuery({ ...fresh, queryKey: [...key, 'file', id, unit], enabled: !!(unit || id),
    queryFn: () => openFile(org, id, unit), refetchOnWindowFocus: false, refetchOnReconnect: false });
  const data = record.data;
  const file = data && 'stage' in data ? data : undefined;
  const start = data && 'start' in data ? data.start : undefined;
  const query = id || unit ? record : rows;
  return <main data-clarity-mask="true" className="mx-auto w-full min-w-0 max-w-6xl space-y-5 p-4 sm:p-6">
    {query.isError ? <div className="space-y-3">
      <p role="alert">Could not load this record. Check your access and connection.</p>
      <Button variant="outline" onClick={() => void query.refetch()}>Retry</Button>
      <Link className="ml-3 underline" to={path}>All purchases</Link>
    </div> : creating || data ? (
      <Editor key={[file?.id, file?.revision, unit].join('/')} org={org} file={file} unit={unit} start={start}
        saved={updated => cache.setQueryData([...key, 'file', id, unit], updated)} />
    ) : rows.data ? <Register rows={rows.data} /> : <p role="status">Loading acquisitions…</p>}
  </main>;
}

export default function Acquisitions() {
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  if (!user || !currentOrganization || !isShopAdmin(currentOrganization))
    return <p className="p-6">Acquisitions and sales require active owner or administrator access.</p>;
  return <Desk key={currentOrganization.id + user.id} org={currentOrganization.id} user={user.id} />;
}
