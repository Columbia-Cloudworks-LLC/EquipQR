import { isSingleUserShop } from '@/utils/singleUserShop';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, ChevronRight, FileLock2, FolderLock, Plus, RefreshCw, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { isShopAdmin } from '@/components/settings/settingsRoutes';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useAuth } from '@/hooks/useAuth';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { caption, documentKinds, subjects, subjectSchema, pathFor, track, type Context } from './model';
import { change, keys, list, live } from './api';
import { control, CreateDocument, panel } from './Fields';
import { IntakePage } from './IntakePage';
import { inbox } from './sources';
import { RecordView } from './Record';

const groups = ['Active', 'Needs action', 'Upcoming', 'Current', 'References', 'Archived'];
const colors: Record<string, string> = {
  'Needs action': 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  Upcoming: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200',
  Current: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
};

export default function PrivateEvidence() {
  const { currentOrganization: org } = useOrganization();
  const { user } = useAuth();
  const [params] = useSearchParams();
  if (!org || !user || !isShopAdmin(org)) {
    return (
      <section className="mx-auto max-w-lg space-y-3 px-5 py-12">
        <h1 className="text-2xl font-semibold">Private documents</h1>
        <p>Private documents require active owner or administrator access.</p>
        <Link className="inline-flex min-h-11 items-center font-medium underline" to="/dashboard">Back to Home</Link>
      </section>
    );
  }
  const subject = subjectSchema.safeParse(params.get('subject'));
  const subjectId = params.get('subjectId');
  const context = subject.success && subjectId ? { subject: subject.data, subjectId } : undefined;
  if (((params.has('subjectId') || params.has('subject')) && !context) ||
      (context?.subject === 'paper' && org.userRole !== 'owner')) {
    return <Link className="inline-block p-6 underline" to={pathFor()}>Open the private document register</Link>;
  }
  return <Register key={[org.id, user.id, org.userRole, subjectId, subject.data].join('/')}
    org={org.id} context={context} user={user.id} solo={isSingleUserShop(org)} />;
}

function Register({ org, context, user, solo }: { solo: boolean; org: string; context?: Context; user: string }) {
  const client = useQueryClient();
  const { timeZone, formatDateTime } = useFormatTimestamp();
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone }).format(new Date());
  const query = useQuery({
    ...live, queryKey: [...keys(org), 'list', user, context], queryFn: () => list(org, context),
    refetchInterval: 120000,
  });
  const [group, setGroup] = useState('Active');
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const [mine, setMine] = useState(false);
  const [linked, setLinked] = useState(false);
  const [limit, setLimit] = useState(25);
  const [adding,setAdding] = useState<'files'|'folder'>();
  const source = useQuery({
    ...live,queryKey:[...keys(org),'inbox',user],enabled:!context || !!adding,queryFn:() => inbox(org),
    refetchInterval: q => q.state.data?.scanning ? 15000 : 120000,
  });
  const [creating, setCreating] = useState(false);
  const [params, setParams] = useSearchParams();
  const [opened, setId] = useState('');
  const linkedDocument = context && ['acquisition', 'rental', 'transport', 'finance'].includes(context.subject) ? params.get('document') : null;
  const id = linkedDocument || opened;
  const back = () => {
    if (linkedDocument && context) setParams(new URLSearchParams(context), { replace: true });
    setId('');
  };
  const [busy, setBusy] = useState(false);

  async function create(fields: Record<string, string>) {
    if (busy) return;
    setBusy(true);
    try {
      const doc = await change(org, 'create', fields);
      client.setQueryData([...keys(org), 'record', doc.id], doc);
      setCreating(false);
      setId(doc.id);
      void client.invalidateQueries({ queryKey: keys(org) });
    } catch {
      toast.error('Could not confirm this request. Refresh the register before trying again.');
    } finally { setBusy(false); }
  }
  const data = query.data;
  if (query.isError) return (
    <div className="space-y-3 p-6">
      <p>Could not load the private register. Check your access and connection.</p>
      <Button onClick={() => void query.refetch()}>Retry</Button>
      {context && <Link className="ml-3 underline" to={pathFor()}>All documents</Link>}
    </div>
  );
  if (!data) return <p role="status" className="p-6">Loading private documents…</p>;
  const details = { org, self: solo ? user : undefined, people: data.reviewers, owner: data.owner, context };
  const term = search.toLowerCase().trim();
  const rows = data.documents.filter(doc => (!mine || doc.assignedTo === user) && (!kind || kind === doc.kind) &&
      (!linked || doc.linked.length) &&
      [doc.title, doc.subjectName, doc.assignedName, caption(documentKinds, doc.kind), doc.purpose].join(' ').toLowerCase().includes(term))
    .map(doc => {
      const status = track(doc, today);
      const assigned = data.reviewers.some(person => person.id === doc.assignedTo && (doc.subject !== 'paper' || person.owner));
      return { doc, status: !doc.archived && !assigned ?
        { ...status, label: 'Reassign', group: 'Needs action', priority: 0 } : status };
    });
  const select = (value: string) => rows.filter(({ status }) => value === 'Active' ?
    status.group !== 'Archived' : status.group === value);
  const visible = select(group).sort((a, b) => a.status.priority - b.status.priority ||
    (a.status.date || '9999').localeCompare(b.status.date || '9999') || a.doc.title.localeCompare(b.doc.title));
  const driveFiles = new Map(source.data?.items.map(item => [item.id,item]));
  const driveStatus = (doc: typeof data.documents[number]) => {
    if (!doc.driveId || !doc.driveFolder || source.data?.folder !== doc.driveFolder || !source.data.checked) return;
    const item = driveFiles.get(doc.driveId);
    if (!item) return 'Drive file missing or no longer accessible';
    if (doc.driveHash && item.hash !== doc.driveHash) return 'Updated on Drive · review new copy';
    return 'Google Drive';
  };
  const summaries = [
    { title:'Missing', count:rows.filter(r => r.status.label.startsWith('Missing')).length },
    { title:'Awaiting review', count:rows.filter(r => r.status.label === 'Awaiting review').length },
    { title:'Coming up', count:select('Upcoming').length },
  ];
  const reset = () => { setMine(false); setSearch(''); setKind(''); setGroup('Active'); setLinked(false); };
  return (
    <main className="mx-auto w-full min-w-0 max-w-6xl space-y-3 p-4 sm:space-y-5 sm:p-6" data-clarity-mask="true">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <h1 className="flex items-center gap-3 text-2xl font-semibold tracking-tight">
            <FolderLock className="size-6 shrink-0 text-primary" />Private documents
          </h1>
          {context ? (
            <>
              <p className="break-words font-medium">{subjects[context.subject]} · {data.context}</p>
              {context.subject === 'finance' &&
                <Link className="inline-flex items-center gap-1 font-medium text-primary"
                  to={'/dashboard/financing?id=' + encodeURIComponent(context.subjectId)}>Back to financing <ArrowRight className="size-4" /></Link>}
              {context.subject === 'transport' &&
                <Link className="mr-4 inline-flex items-center gap-1 text-sm text-primary hover:underline"
                  to={'/dashboard/transport?id=' + encodeURIComponent(context.subjectId)}>Back to trip <ArrowRight className="size-4" /></Link>}
              {context.subject === 'rental' &&
                <Link className="mr-4 inline-flex items-center gap-1 text-sm text-primary hover:underline"
                  to={'/dashboard/rentals?id=' + encodeURIComponent(context.subjectId)}>Back to rental <ArrowRight className="size-4" /></Link>}
              {context.subject === 'acquisition' &&
                <Link className="mr-4 inline-flex items-center gap-1 text-sm text-primary hover:underline"
                  to={'/dashboard/acquisitions?id=' + encodeURIComponent(context.subjectId)}>Back to acquisition &amp; sale <ArrowRight className="size-4" /></Link>}
              <Link className="inline-flex items-center gap-1 text-sm text-primary hover:underline" to={pathFor()}>
                All documents <ArrowRight className="size-4" />
              </Link>
            </>
          ) : <p className="max-w-2xl text-sm text-muted-foreground">
            {solo ? 'You can review and verify files here. Unverified files stay in Needs action until you review them.' :
              'Owners and admins can open private files. Only owners can open files attached to finished paperwork.'}
          </p>}
        </div>
        {!id && !creating && !adding && (
          <div className="flex flex-wrap gap-2">
            <Button size="icon" aria-label="Refresh documents" variant="outline" disabled={query.isFetching}
              onClick={() => void query.refetch()}><RefreshCw className={query.isFetching ? 'animate-spin' : ''} /></Button>
            <Button onClick={() => setAdding('files')}><Plus />Add documents</Button>
            <Button variant="outline" onClick={() => setCreating(true)}>
              Track a missing document
            </Button>
            {!context && <Button variant="outline" onClick={() => setAdding('folder')}>
              {source.data?.folder ? 'Drive inbox' : 'Connect Google Drive'}</Button>}
          </div>
        )}
      </header>
      {adding ? <IntakePage org={org} user={user} folder={adding === 'folder'} docs={data.documents} context={context}
          name={data.context} back={() => setAdding(undefined)} source={source.data ?? {items:[],rules:{}}}
          refresh={async () => { await source.refetch(); }} /> : id ? <RecordView key={id} {...details} id={id} name={data.context} today={today} back={back} /> :
        creating ? <CreateDocument {...details} user={user} recordName={data.context}
          save={fields => void create(fields)} cancel={() => setCreating(false)} busy={busy} /> :
        <>
          <div className="hidden grid-cols-3 gap-2 sm:grid sm:gap-4">
            {summaries.map(card => <div className="rounded-xl border bg-card p-3 sm:p-4" key={card.title}>
              <p className="text-2xl font-semibold tabular-nums">{card.count}</p>
              <p className="text-xs text-muted-foreground">{card.title}</p>
            </div>)}
          </div>
          {!context && source.data?.folder && <button type="button" className="w-full rounded-lg border bg-muted/40 p-3 text-left text-sm hover:bg-muted"
            onClick={() => setAdding('folder')}>
            Google Drive · {source.data.name} · {source.data.items.length} {source.data.items.length === 1 ? 'file' : 'files'} · {source.data.failed ? 'Check connection' :
              source.data.scanning ? 'Scanning…' : source.data.checked ? 'Checked ' + formatDateTime(source.data.checked) : 'Ready to scan'} →
          </button>}
          <section aria-label="Document filters" className={panel}>
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative min-w-0 flex-[2_1_16rem]">
                <Search className="absolute left-3 top-3 size-4 text-muted-foreground" aria-hidden />
                <Input aria-label="Search private documents" className="pl-9" autoComplete="off" type="search"
                  value={search} placeholder="Title, record or reviewer" onChange={e => setSearch(e.target.value)} />
              </div>
              <select aria-label="Filter document type" className={control + ' flex-[1_1_13rem]'}
                value={kind} onChange={e => setKind(e.target.value)}>
                <option value="">All document types</option>
                {Object.entries(documentKinds).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
              </select>
              {(!solo || mine) && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={mine}
                onChange={e => setMine(e.target.checked)} />Assigned to me</label>}
              {context && ['equipment','ticket','paper','transport','finance'].includes(context.subject) &&
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={linked}
                  onChange={e => setLinked(e.target.checked)} />Linked here</label>}
            </div>
            <select aria-label="Document status" className={control + ' w-full sm:hidden'}
              value={group} onChange={e => { setGroup(e.target.value); setLimit(25); }}>
              {groups.map(value => <option key={value} value={value}>{value} · {select(value).length}</option>)}
            </select>
            <div className="hidden flex-wrap gap-2 sm:flex">
              {groups.map(value => (
                <Button key={value} size="sm" aria-pressed={group === value}
                  variant={group === value ? 'default' : 'outline'} onClick={() => { setGroup(value); setLimit(25); }}>
                  {value} <span className="tabular-nums opacity-80">{select(value).length}</span>
                </Button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              {context?.subject === 'finance' ? 'Verify the original here and link the version on the financing record. ' :
                context?.subject === 'transport' ? 'Verify the original here, then choose the version on the trip. ' :
                context?.subject === 'rental' ? 'Verify a version here, then select it on the rental. Check the document history for return links. ' :
                context?.subject === 'acquisition' ? 'Verify a version here, then select it in the purchase or sale checklist. ' :
                context && 'Related documents appear here. Only versions marked “Linked here” support this record. '}
              {group === 'Upcoming' && 'Upcoming includes dates within 30 days and coverage that starts later.'}
            </p>
          </section>
          <section className="divide-y rounded-xl border bg-card" aria-label="Private document register">
            {!visible.length && <div className="space-y-2 p-8 text-center">
              <FileLock2 className="mx-auto size-7 text-muted-foreground" />
              <h2 className="font-semibold">{data.documents.length ? 'No matching documents' : 'No documents yet'}</h2>
              {data.documents.length ? <Button variant="link" onClick={reset}>Reset filters</Button>
                : <p className="text-sm text-muted-foreground">Add a title, insurance certificate or agreement, or track a file you’re waiting for.</p>}
            </div>}
            {visible.slice(0, limit).map(({ doc, status }) => (
              <button key={doc.id} type="button" onClick={() => setId(doc.id)}
                className="grid w-full min-w-0 grid-cols-[1fr_auto] items-center gap-3 p-4 text-left text-sm transition-colors hover:bg-muted/50 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_11rem_auto]">
                <span className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
                  <strong className="block">{doc.title}</strong>
                  <span className="block text-muted-foreground">{caption(documentKinds, doc.kind)}{doc.version > 0 && ' · v' + doc.version}</span>
                  {doc.driveId && <span className="block text-xs font-medium">{driveStatus(doc)}</span>}
                  {doc.flagged && <span className="block text-xs font-semibold">Team notice active</span>}
                  {doc.linked.map(pin => <span key={pin.version} className="block text-xs font-medium">
                    Linked here · v{pin.version} · {pin.usedOn}{pin.revoked && ' · Verification revoked'}
                  </span>)}
                </span>
                <span className="col-start-1 min-w-0 space-y-1 [overflow-wrap:anywhere] md:col-auto">
                  <span className="block">{subjects[doc.subject]} · {doc.subjectName}</span>
                  <span className="block text-muted-foreground">{doc.assignedName}</span>
                </span>
                <span className="col-start-2 row-start-1 space-y-1 md:col-auto md:row-auto">
                  <span className={'inline-block rounded-md px-2 py-1 text-xs font-medium ' + (colors[status.group] ?? 'bg-muted')}>{status.label}</span>
                  {status.date && <span className="block text-xs text-muted-foreground">{status.event} {status.date}</span>}
                </span>
                <ChevronRight className="ml-auto size-4 text-muted-foreground" />
              </button>
            ))}
          </section>
          {visible.length > limit && <Button variant="outline" onClick={() => setLimit(limit + 25)}>Show more</Button>}
        </>}
    </main>
  );
}
