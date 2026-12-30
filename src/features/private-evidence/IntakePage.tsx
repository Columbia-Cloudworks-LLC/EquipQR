import { discard, keepDraft, mixedApproval, myDrafts, reopen, type PersonalDraft } from './drafts';
import { SplitDraft } from './SplitDraft';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { keys, live, rpc } from './api';
import { control, label, pair, panel } from './Fields';
import { type Context, type Summary, caption, documentKinds, creationKinds, subjects } from './model';
import { classifyLocally, deviceModel } from './localClassifier';
import { FileChoice } from './FileChoice';
import { DriveFolder } from './DriveFolder';
import { Preview } from './Preview';
import { DateFields } from './InlineDocument';
import { categorize, driveId, formatRecord, recordKey, sameRecord, suggest, type Catalog, type Filing, type Inbox, type Selection } from './intake';
import { catalog, fileDocument, fingerprint, fromDrive } from './sources';

type Props = { user: string; org: string; docs: Summary[]; context?: Context; name: string | null; back: () => void;
  folder: boolean; source: Inbox; refresh: () => Promise<void> };
type Row = Filing & { mixed?: boolean; draft?: PersonalDraft; input: Selection; duplicate: boolean; checked: boolean; remember?: boolean; read?: boolean; saved?: boolean; error?: string };

export function IntakePage(props: Props) {
  const records = useQuery({ ...live,queryKey:[...keys(props.org),'catalog'],queryFn:() => catalog(props.org) });
  return <div className="space-y-4">
    <Button type="button" variant="ghost" onClick={props.back}><ArrowLeft />Documents</Button>
    {props.folder && <DriveFolder org={props.org} source={props.source} refresh={props.refresh} />}
    {records.isError ? <Button onClick={() => void records.refetch()}>Retry loading records</Button> :
      !records.data ? <p role="status">Finding records…</p> :
      (!props.folder || !!props.source.folder) && <Batch key={props.folder ? props.source.folder : 'device'} {...props} catalog={records.data} />}
  </div>;
}

const group = (r: Row) => r.saved ? 'Saved' : r.mixed ? 'Needs a decision' : r.duplicate ? 'Duplicates' : r.renewal ? 'Existing records' :
  r.target && r.kind && r.title.trim() ? 'Matched' : 'Needs a decision';

function Batch({ org, user, docs, context, name, folder, source, catalog }: Props & { catalog: Catalog }) {
  const cache = useQueryClient();
  const drafts = useQuery({ ...live,queryKey:[...keys(org),'drafts',user],queryFn:()=>myDrafts(org),enabled:!folder });

  const [rows,setRows] = useState<Row[]>([]);
  const [link,setLink] = useState('');
  const [reference,setReference] = useState(false);
  const [status,setStatus] = useState('');
  const [busy,setBusy] = useState(false);
  const [filter,setFilter] = useState('All');
  const [opened,setOpened] = useState<number>();
  const [limit,setLimit] = useState(25);
  const [snapshot,setSnapshot] = useState<string | null>();
  const [skip,setSkip] = useState(true);
  // Each mode has its own staging area. Device copies must never be submitted as Drive links.
  const parked = useRef<{ rows: Row[]; status: string; filter: string; opened?: number; limit: number;
    snapshot?: string | null; skip: boolean }>({ rows: [], status: '', filter: 'All', limit: 25, skip: true });
  function switchMode(next: boolean) {
    if (next === reference || busy) return;
    const restore = parked.current;
    parked.current = { rows, status, filter, opened, limit, snapshot, skip };
    setRows(restore.rows);
    setStatus(restore.status);
    setFilter(restore.filter);
    setOpened(restore.opened);
    setLimit(restore.limit);
    setSnapshot(restore.snapshot);
    setSkip(restore.skip);
    setReference(next);
  }
  const [ai,setAi] = useState(false);
  const [available,setAvailable] = useState(false);
  useEffect(() => {
    void deviceModel()?.availability().then(status => setAvailable(status === 'available')).catch(() => undefined);
  },[]);
  const visible = rows.map((row,index) => ({ row,index })).filter(({row}) => filter === 'All' || group(row) === filter);
  const unread = visible.filter(({row}) => !row.saved && !row.duplicate && !row.read).slice(0,25);
  const single = rows.length === 1;
  const checked = rows.filter(r => (single || r.checked) && !r.saved && !(skip && r.duplicate));
  const records = context && !catalog.records.some(c => sameRecord(c,context)) ?
    [{ ...context,name:name ?? subjects[context.subject],serial:null,lender:null },...catalog.records] : catalog.records;

  function edit(index: number, update: Partial<Row>) {
    setRows(old => old.map((r,i) => i === index ? { ...r,...update } : r));
  }
  function build(input: Selection, duplicate: boolean): Row {
    const filing = suggest(input,catalog,docs,source.rules);
    if (context && !sameRecord(context,filing.target)) {
      filing.target = context;
      filing.renewal = undefined;
      if (!creationKinds(context.subject).some(([key]) => key === filing.kind)) filing.kind = '';
    }
    if (reference) filing.renewal = undefined;
    return { ...filing,input,duplicate,checked:false };
  }
  async function load(inputs: Selection[]) {
    if (rows.some(r => !r.saved) && !window.confirm('Replace the pending files and their unsaved filing choices?')) return;
    setBusy(true); setStatus('Checking for duplicates…');
    try {
      for (const input of inputs) if (input.file) input.hash = await fingerprint(input.file);
      const duplicates = categorize(inputs,catalog.hashes);
      setRows(inputs.map((input,i) => build(input,duplicates[i] || (reference && docs.some(doc => !!doc.driveId && doc.driveId === input.driveId)))));
      setFilter('All'); setOpened(inputs.length === 1 ? 0 : undefined);
      setLimit(25); setSnapshot(source.checked); setStatus('');
    } catch { setStatus('Unable to read the selected files. Please try again.'); }
    finally { setBusy(false); }
  }
  async function preserve(i: number, mixed: boolean) {
    const row = rows[i];
    setBusy(true);
    try {
      const file = row.input.file ?? (row.input.item && await fromDrive(org,row.input.item));
      if (!file) throw new Error('Select an original before saving a private draft.');
      if (!mixed && !row.read) {
        const text = await import('./readDocument').then(module => module.extractText(file)).catch(() => '');
        mixed = mixedApproval(text);
      }
      const draft = await keepDraft(org,user,file,mixed);
      edit(i,{draft,mixed,checked:false,input:{...row.input,file},error:undefined});
      setStatus('Saved to My drafts. Only you can reopen the original in this shop.');
      setOpened(i);
      setFilter('All');
      await drafts.refetch();
    } catch(e) { edit(i,{error:e instanceof Error ? e.message : 'Could not save the draft.'}); }
    finally { setBusy(false); }
  }
  async function openDraft(draft: PersonalDraft) {
    setBusy(true);
    try {
      const file = await reopen(org,user,draft);
      const input = {file,name:draft.name,hash:await fingerprint(file)};
      const row = build(input,catalog.hashes.includes(input.hash));
      const position = rows.findIndex(r=>r.draft?.id === draft.id);
      if (position === -1) setRows([...rows,{...row,draft,mixed:draft.mixed}]);
      setOpened(position === -1 ? rows.length : position);
      setLimit(rows.length+25);
      setFilter('All');
      setStatus('Private draft opened. Review the original before filing.');
    } catch(e) { setStatus(e instanceof Error ? e.message : 'Could not open the draft.'); }
    finally { setBusy(false); }
  }
  async function removeDraft(draft: PersonalDraft) {
    if (!window.confirm('Remove this private original from My drafts on all devices? Filed records stay unchanged.')) return;
    setBusy(true);
    try {
      await discard(org,user,draft.id);
      setRows(old=>old.filter(row=>row.draft?.id!==draft.id));
      setOpened(undefined);
      setStatus('Private draft removed.');
      await drafts.refetch();
    } catch(e) { setStatus(e instanceof Error ? e.message : 'Could not remove this draft.'); }
    finally { setBusy(false); }
  }
  async function inspect(indices: number[], read: boolean) {
    setBusy(true);
    let failures = 0;
    for (const [offset,i] of indices.entries()) {
      setStatus('Checking ' + (offset+1) + ' of ' + indices.length);
      const row = rows[i];
      try {
        const file = row.input.file ?? (row.input.item && await fromDrive(org,row.input.item));
        if (!file) throw new Error('No copy available');
        if (!read) edit(i,{input:{...row.input,file},error:undefined});
        else {
          const text = await import('./readDocument').then(module => module.extractText(file));
          const suggestedKind = ai && !row.kind ? await classifyLocally(text).catch(() => '') : '';
          const next = build({ ...row.input,text,suggestedKind },row.duplicate);
          edit(i,{...next,read:true,mixed:row.mixed || mixedApproval(text),input:{ ...row.input,file:indices.length === 1 ? file : row.input.file },
            title:row.title,dates:{...next.dates,...row.dates},error:undefined});
        }
      } catch { failures++; edit(i,{ error:'Could not read the file. Check Drive access or enter the details yourself.' }); }
    }
    setStatus(failures ? failures + ' files need attention.' : read ? 'Check each suggestion against the original.' : '');
    setBusy(false);
  }
  async function save() {
    setBusy(true);
    let count = 0;
    const changed = new Set<string>();
    for (const [offset,row] of checked.entries()) {
      const index = rows.indexOf(row);
      setStatus('Filing ' + (offset+1) + ' of ' + checked.length);
      try {
        if (row.renewal && changed.has(row.renewal.id)) throw new Error('Review the previous copy before adding another version.');
        const { doc } = await fileDocument(org,row.input,row,reference);
        changed.add(doc.id);
        count++;
        edit(index,{ saved:true,checked:false,error:undefined,input:{...row.input,file:undefined} });
        if (row.remember && row.target && row.input.item) {
          await rpc(org,'remember_folder',{ folder:source.folder,parent:row.input.item.parent,
            subject:row.target.subject,subjectId:row.target.subjectId }).catch(() => edit(index,{error:'Saved, but the folder rule could not be remembered.'}));
        }
      } catch (e) { edit(index,{error:e instanceof Error ? e.message : 'Could not file this document.', checked:false}); }
    }
    setStatus(count + ' saved' + (reference ? ' as Drive links.' : ' for review.') + (count < checked.length ? ' Check the remaining rows.' : ''));
    setFilter('All');
    await cache.invalidateQueries({queryKey:keys(org)});
    setBusy(false);
  }
  const valid = (r: Row) => !r.mixed && !r.draft?.split && !r.saved && (!skip || !r.duplicate) && !!(r.target && r.kind && r.title.trim()) && !(reference && r.renewal);
  return <fieldset disabled={busy} className="min-w-0 space-y-4 text-sm">
    <div className={panel}>
      <h2 className="font-semibold">{folder ? 'Review folder contents' : 'Add documents'}</h2>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" type="button" variant={reference ? 'outline' : 'default'} onClick={() => switchMode(false)}>Save private copies</Button>
        <Button size="sm" type="button" variant={reference ? 'default' : 'outline'} onClick={() => switchMode(true)}>Keep in Google Drive</Button>
      </div>
      <p className="text-muted-foreground">{reference ? 'Links open in Drive under Google’s permissions. A verified copy is required to support a transaction.'
        : 'Save a private copy for review. Check each original before verifying. The source file stays where it is.'}</p>
      {folder ? <>
        <Button variant="outline" disabled={!source.items.length} onClick={() => void load(source.items.map(item =>
          ({ name:item.name,item,driveId:item.id,hash:item.hash })))}>{rows.length ? 'Reload' : 'Review'} {source.items.length} {source.items.length === 1 ? 'file' : 'files'}</Button>
        {snapshot && snapshot !== source.checked && <p>New scan available. Reload to see changes.</p>}
      </> : <>
        <FileChoice key={String(reference)} multiple reference={reference} onChoose={items => void load(items)} />
        {reference && <div className="flex gap-2">
          <Input aria-label="Google Drive file link" placeholder="Paste a Google Drive file link" type="url" value={link} onChange={e => setLink(e.target.value)} />
          <Button type="button" disabled={!driveId(link)} onClick={() => void load([{name:'',driveId:driveId(link)}])}>Add link</Button>
        </div>}
      </>}
    </div>
    {!folder && !reference && <section className={panel} data-clarity-mask="true">
      <h3 className="font-semibold">My drafts</h3>
      <p>Only you can open these originals in this shop, including on your other devices.</p>
      {drafts.isError && <Button type="button" variant="outline" onClick={()=>void drafts.refetch()}>Retry loading my drafts</Button>}
      {drafts.data?.map(d=><div key={d.id} className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 break-words">{d.name}{d.split ? ' · Excerpts filed' : d.mixed ? ' · Needs split' : ''}</span>
        <Button type="button" variant="outline" size="sm" onClick={()=>void openDraft(d)}>Open draft</Button>
        <Button type="button" variant="ghost" size="sm" onClick={()=>void removeDraft(d)}>Remove draft</Button>
      </div>)}
    </section>}
    {status && <p role="status" className="font-medium">{status}</p>}
    {!!rows.length && <>
      {!single && <div className="flex flex-wrap gap-2">
        {['All','Matched','Existing records','Needs a decision','Duplicates','Saved'].map(key =>
          <Button size="sm" type="button" key={key} variant={filter === key ? 'default' : 'outline'} onClick={() => { setFilter(key); setLimit(25); }}>
            {key} {key === 'All' ? rows.length : rows.filter(r => group(r) === key).length}
          </Button>)}
      </div>}
      <div className="flex flex-wrap items-center gap-3">
        {rows.some(row => row.duplicate) && <label><input type="checkbox" checked={skip} onChange={e => { setSkip(e.target.checked); setRows(rows.map(r => r.duplicate ? {...r,checked:false} : r)); }} /> Skip duplicates</label>}
        {!single && <Button type="button" size="sm" variant="outline" onClick={() => setRows(rows.map(r => ({...r,checked:group(r) === 'Matched' && valid(r)})))}>Select matches</Button>}
        {!reference && !!unread.length && <Button type="button" variant="outline" size="sm"
          onClick={() => void inspect(unread.map(v => v.index),true)}>{single ? 'Read this file on this device' : 'Read up to 25 files on this device'}</Button>}
        {!single && <Button type="button" size="sm" disabled={!checked.length || !checked.every(valid)} onClick={() => void save()}>
          {reference ? 'Save links' : 'Save for review'} ({checked.length})
        </Button>}
      </div>
      {available && !!unread.length && !reference && <label className="flex gap-2"><input type="checkbox" checked={ai} onChange={e => setAi(e.target.checked)} />
        Also use this browser’s on-device AI to suggest unknown document types when I read files</label>}
      {!reference && !!unread.length && <p className="text-xs text-muted-foreground">Text recognition reads up to five pages per file and replaces filing suggestions.</p>}
      {visible.slice(0,limit).map(({row:r,index:i}) => <div key={i} className={panel}>
        <div className="flex min-w-0 items-start gap-3">
          {!single && <input aria-label={'Select ' + (r.title || 'file')} type="checkbox" className="mt-1 size-4" checked={r.checked}
            disabled={!valid(r)} onChange={e => edit(i,{checked:e.target.checked})} />}
          <div className="min-w-0 flex-1 break-words">
            <strong>{r.input.item?.path}{r.input.name || 'Google Drive file'}</strong>
            <p className="text-xs text-muted-foreground">{group(r)}{!r.duplicate && r.renewal && (r.renewal.version ? ' · Possible renewal' : ' · Missing file')}</p>
            {r.target && <p className="mt-1 text-sm">
              {r.kind && caption(documentKinds,r.kind) + ' · '}{subjects[r.target.subject]} · {records.find(rec => sameRecord(rec,r.target))?.name}
              {r.dates.expiresOn && ' · expires ' + r.dates.expiresOn}</p>}
            {r.error && <p role="alert" className="text-destructive">{r.error}</p>}
          </div>
          {!reference && !r.saved && <Button size="sm" variant="outline" type="button" onClick={() => {
            setOpened(opened === i ? undefined : i); if (!r.input.file && opened !== i) void inspect([i],false);
          }}>{opened === i ? 'Close' : 'Preview'}</Button>}
        </div>
        {!r.saved && <>
          {opened === i && r.input.file && <Preview file={r.input.file} />}
          {!reference && !r.draft && <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={()=>void preserve(i,!!r.mixed)}>Save to My drafts</Button>
            {!r.mixed && <Button type="button" variant="outline" onClick={()=>void preserve(i,true)}>Save privately and split</Button>}
          </div>}
          {!reference && r.draft && !r.mixed && !r.draft.split &&
            <Button type="button" variant="outline" onClick={()=>edit(i,{mixed:true,checked:false})}>Split between jobs</Button>}
          {r.draft?.split ? <p>Both excerpts are filed. This original remains private.</p> :
            r.mixed ? r.draft ? <SplitDraft org={org} id={r.draft.id} records={records} done={()=>{
              if (!r.draft) return;
              edit(i,{draft:{...r.draft,split:true}});
              void cache.invalidateQueries({queryKey:keys(org)});
              setStatus('Both reviewed excerpts were filed. The original remains in My drafts.');
            }} /> : <p>Possible paid repair and no-charge rework. Save the original to My drafts to split it privately.</p> :
          <details open={rows.length === 1 || !r.target || !r.kind || !r.title.trim()} className="space-y-3">
            <summary className="cursor-pointer font-medium text-primary">Check filing details</summary>
          <div className={pair}>
            <label className={label}>File under
              <select className={control} value={r.target ? recordKey(r.target) : ''} onChange={e => {
                const target = records.find(rec => recordKey(rec) === e.target.value);
                edit(i,{target,renewal:undefined,checked:false,kind:creationKinds(target?.subject).some(([k]) => k === r.kind) ? r.kind : ''});
              }}>
                <option value="">Choose a record</option>
                {records.map(rec => <option value={recordKey(rec)} key={recordKey(rec)}>{subjects[rec.subject]} · {formatRecord(rec)}</option>)}
              </select></label>
            <label className={label}>Document type
              <select className={control} value={r.kind} onChange={e => edit(i,{kind:e.target.value,renewal:undefined,checked:false})}>
                <option value="">Choose a type</option>
                {creationKinds(r.target?.subject).map(([key,value]) => <option key={key} value={key}>{value}</option>)}
              </select></label>
          </div>
          {r.kind === 'payoff' && r.target?.subject !== 'finance' && <p>For a lender payoff, choose the financing record to use this letter there.</p>}
          {!reference && <label className={label}>Filing
            <select className={control} value={r.renewal?.id ?? ''} onChange={e => edit(i,{ renewal:docs.find(d => d.id === e.target.value),checked:false })}>
              <option value="">New document</option>
              {docs.filter(doc => !doc.archived && sameRecord(doc,r.target) && doc.kind === r.kind).map(doc =>
                <option key={doc.id} value={doc.id}>{doc.version ? 'Add version to ' : 'Fill missing file · '}{doc.title}</option>)}
            </select></label>}
          {!r.renewal && <label htmlFor={'intake-title-'+i} className={label}>Title<Input id={'intake-title-'+i} value={r.title} maxLength={120} onChange={e => edit(i,{title:e.target.value})} /></label>}
          {!reference && <DateFields dates={r.dates} edit={dates => edit(i,{dates})} />}
          {folder && r.target && r.input.item && <label className="flex items-center gap-2"><input type="checkbox"
            checked={!!r.remember} onChange={e => edit(i,{remember:e.target.checked})} /> Remember this folder’s destination</label>}
          </details>}
          {single && !r.mixed && !r.draft?.split && <Button type="button" disabled={!valid(r)} onClick={() => void save()}>
            {reference ? 'Save link' : 'Save for review'}
          </Button>}
        </>}
      </div>)}
      {visible.length > limit && <Button variant="outline" onClick={() => setLimit(limit+25)}>Show more</Button>}
    </>}
  </fieldset>;
}
