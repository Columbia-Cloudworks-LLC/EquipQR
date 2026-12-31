import { useEffect, useReducer, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, BookOpen, FileText, FolderOpen, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useAuth } from '@/hooks/useAuth';
import { useBrowserOnline } from '@/hooks/useBrowserOnline';
import { type Selection } from '@/features/private-evidence/intake';
import { DriveFolder } from '@/features/private-evidence/DriveFolder';
import { categories, libraryAction } from './manualFiles';
import { assigned, attachmentCount, loadCatalog, loadFleetStamp, loadInbox, pendingDriveFiles, suggested, type Document } from './libraryModel';
import { ManualEditor } from './ManualEditor';
import { ImportManuals, type ImportDraft } from './ImportManuals';

const tabs = { library:'Library', add:'Add manuals', folder:'Drive folder' };
type Tab = keyof typeof tabs;
type Props = { org:string; equipment?:string; onClose:()=>void };

function MissingSource({docs}:{docs?:Document[]}) {
  return <div role="status" className="space-y-1 rounded-md border border-amber-500/50 bg-amber-500/10 p-3">
    <strong className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
      <AlertTriangle aria-hidden="true" className="size-4" />Source missing
    </strong>
    <p>The last completed scan did not find {docs && docs.length>1?'these files':'this file'} in the synced Drive folder.
      {' '}Approved copies stay available. Check the folder and file permissions to resume updates.</p>
    {docs && <ul className="max-h-32 list-disc overflow-y-auto break-words pl-5">
      {docs.map(doc=><li key={doc.id}>{doc.name}</li>)}
    </ul>}
  </div>;
}

export default function ManualLibrary({ org,equipment,onClose }:Props) {
  const [tab,setTab] = useState<Tab>(equipment?'add':'library');
  const [query,setQuery] = useState('');
  const [editId,setEditId] = useState<string>();
  const [busy,setBusy] = useState(false);
  const [picker,setPicker] = useState(false);
  // Radix remounts the content when the external picker takes focus.
  // Keep the draft and authorization result outside that subtree.
  const [draft,updateDraft] = useReducer(
    (current:ImportDraft,patch:Partial<ImportDraft>)=>({...current,...patch}),
    {reference:false,link:'',ready:false,status:'',error:''},
  );
  const [inputs,setInputs] = useState<Selection[]>([]);
  const [review,setReview] = useState(false);
  const { user } = useAuth();
  const client = useQueryClient();
  const online = useBrowserOnline();
  const live = { enabled:!!user && online, gcTime:0, staleTime:0, retry:false } as const;
  // Poll the saved folder without starting a Drive scan or disturbing a review.
  const watchingFolder = live.enabled && tab==='folder' && !busy && !inputs.length;
  const inbox = useQuery({ ...live,enabled:watchingFolder,queryKey:['manual-inbox',user?.id,org],
    queryFn:()=>loadInbox(org),refetchInterval:watchingFolder ? 5000 : false,
    refetchOnWindowFocus:true,refetchOnReconnect:true });
  const catalog = useQuery({ ...live,queryKey:['manual-library',user?.id,org],queryFn:()=>loadCatalog(org),
    refetchOnWindowFocus:tab!=='folder' || watchingFolder,refetchOnReconnect:tab!=='folder' || watchingFolder,
    // Keep the previous pending-file check during a rolling database deploy.
    refetchInterval:q=>watchingFolder && inbox.data?.folder && q.state.data &&
      (!inbox.data.catalogStamp || !q.state.data.catalogStamp) &&
      pendingDriveFiles(inbox.data.items,q.state.data).length ? 5000 : false });
  // Equipment changes in another session don't invalidate this client's cache.
  // Check one row while the library is visible to avoid reloading all versions on each tick.
  const watch = live.enabled && tab==='library' && !busy && !!catalog.data;
  // The status snapshot includes assignment changes even without a connected
  // folder. It omits the Drive inventory and never starts a scan.
  const status = useQuery({ ...live,queryKey:['manual-inbox',user?.id,org,'status'],
    enabled:watch && (!!catalog.data?.catalogStamp || !!catalog.data?.documents.some(d=>!!d.driveId && !!d.versions.length)),
    queryFn:()=>loadInbox(org,true),
    refetchInterval:q=>catalog.data?.catalogStamp || q.state.data?.folder ? 5000 : false });
  const fleet = useQuery({ ...live,enabled:watch,queryKey:['manual-fleet',user?.id,org],
    queryFn:()=>loadFleetStamp(org),refetchInterval:5000,refetchOnWindowFocus:true });
  const lastStamp = useRef<string>(undefined);
  const {refetch} = catalog;
  const snapshot = watchingFolder ? inbox : watch ? status : undefined;
  const latestStamp = snapshot?.data?.catalogStamp;
  const observedAt = snapshot?.dataUpdatedAt;
  const catalogStamp = catalog.data?.catalogStamp;
  // Only a newer snapshot can invalidate the catalog. Retry failed reads on
  // the next poll without cancelling a slow refresh or disturbing a review.
  useEffect(()=>{
    if (!latestStamp || !catalogStamp || latestStamp===catalogStamp ||
        !observedAt || observedAt<=catalog.dataUpdatedAt) return;
    void refetch({cancelRefetch:false});
  },[latestStamp,catalogStamp,observedAt,catalog.dataUpdatedAt,refetch]);

  const machineCount = catalog.data?.machines.length;
  useEffect(()=>{
    if (!watch || !fleet.data) return;
    const previous = lastStamp.current;
    lastStamp.current = fleet.data.stamp;
    // A machine may arrive between the initial catalog and the first check.
    const changed = previous===undefined ? fleet.data.count!==machineCount : previous!==fleet.data.stamp;
    if (changed) void refetch();
  },[watch,fleet.data,machineCount,refetch]);
  const edit = catalog.data?.documents.find(d=>d.id===editId);
  const unit = catalog.data?.machines.find(m=>m.id===equipment);
  const refresh = async () => {
    const [result] = await Promise.all([
      catalog.refetch(),client.invalidateQueries({queryKey:['equipment-manuals',user?.id,org]}),
    ]);
    // A failed refetch still carries the previous data. Never confirm an approval from it.
    return result.isSuccess ? result.data : undefined;
  };
  async function attach(id:string) {
    if (!equipment) return;
    setBusy(true);
    try {
      await libraryAction(org,'assign',{id,attach:[equipment]});
      await refresh();toast.success('Manual attached');
    } catch { toast.error('Unable to attach manual. Refresh and check your access.'); }
    finally { setBusy(false); }
  }
  const documents = catalog.data?.documents.filter(d=>[d.name,categories[d.category],...d.models.flatMap(m=>[m.make,m.model])]
    .join(' ').toLowerCase().includes(query.trim().toLowerCase())) ?? [];
  const source = inbox.data;
  const missing = new Set((tab==='folder' ? source : status.data)?.missing);
  const missingDocs = catalog.data?.documents.filter(d=>d.driveId && d.versions.length && missing.has(d.id)) ?? [];
  // Google opens its picker in a separate iframe below the app's dialog layer.
  // Release the overlay and focus trap until selection or cancellation.
  return <Dialog open={!picker} onOpenChange={open=>{if (!open && !picker && !busy) onClose();}}>
    <DialogContent size="lg" data-clarity-mask="true" onInteractOutside={event=>event.preventDefault()}
      className="w-[calc(100%-1.5rem)] min-w-0 grid-cols-1 p-4 sm:p-6">
      <DialogHeader className="pr-5 text-left">
        <DialogTitle>{edit?'Manage manual':'Manual library'}</DialogTitle>
        <DialogDescription className="break-words">{tab!=='folder' && unit && unit.name+' · '}Only shop admins and assigned crews can read attached manuals. Keep financial records in Private documents.</DialogDescription>
      </DialogHeader>
      {!online ? <p>Reconnect to manage manuals.</p> : catalog.isLoadingError ? <div role="alert">Unable to load library.
        <Button variant="link" onClick={()=>void refresh()}>Retry</Button></div> :
        !catalog.data ? <p role="status">Loading library…</p> :
        <fieldset className="min-w-0 space-y-4 text-sm" disabled={busy}>
          {catalog.isRefetchError && <div role="alert">
            Unable to refresh the library. Showing the last loaded data.
            <Button variant="link" disabled={catalog.isFetching} onClick={()=>void refresh()}>Retry</Button>
          </div>}
          {edit && missing.has(edit.id) && <MissingSource />}
          {edit ? <ManualEditor key={edit.id} {...{org,equipment,setBusy}} doc={edit} machines={catalog.data.machines} close={saved=>{
            setEditId(undefined);if (saved) void refresh();
          }} /> : <>
            {!inputs.length && <div className="flex flex-wrap gap-2">
              {(Object.keys(tabs) as Tab[]).map(key=>{
                const Icon = key==='add'?Plus:key==='folder'?FolderOpen:BookOpen;
                return <Button key={key} size="sm" variant={tab===key?'default':'outline'}
                  aria-pressed={tab===key} onClick={()=>setTab(key)}><Icon />{tabs[key]}</Button>;
              })}
            </div>}
            {tab==='library' && <>
              <Input aria-label="Search manual library" placeholder="Search titles, types or compatible models" value={query}
                onChange={e=>setQuery(e.target.value)} />
              {!!catalog.data.documents.length && <label className="flex items-center gap-2">
                <input type="checkbox" checked={review} onChange={e=>setReview(e.target.checked)} /> Needs assignment review
              </label>}
              <div className="divide-y">{documents.map(doc=>{
                const machines=catalog.data?.machines ?? [];
                const pending=machines.filter(m=>suggested(doc,m)).length;
                if (review && !pending) return null;
                const linked=unit && assigned(doc,unit);
                const count=attachmentCount(doc,machines);
                return <div className="flex flex-wrap items-center gap-2 py-3" key={doc.id}>
                  <FileText className="size-5 text-muted-foreground" />
                  <div className="min-w-0 flex-1 basis-44 break-words">
                    <strong>{doc.name}</strong>
                    {missing.has(doc.id) && <p className="mt-1 flex items-center gap-1 text-xs font-medium text-amber-800 dark:text-amber-300">
                      <AlertTriangle aria-hidden="true" className="size-3.5" />Source missing
                    </p>}
                    <p className="text-xs text-muted-foreground">{categories[doc.category]} · {doc.versions.length?'v'+doc.versions[0].version:'Drive link'}
                      {' · '}{count} {count===1?'machine':'machines'}{doc.automatic && ' · Automatic'}</p>
                    {!!pending && <p className="text-primary">{pending} suggested {pending===1?'match':'matches'}</p>}
                  </div>
                  {unit && <Button size="sm" disabled={linked} onClick={()=>void attach(doc.id)}>{linked?'Attached':'Attach here'}</Button>}
                  <Button size="sm" variant="outline" onClick={()=>setEditId(doc.id)}>Manage</Button>
                </div>;
              })}</div>
              {!documents.some(d=>!review || catalog.data?.machines.some(m=>suggested(d,m))) &&
                <p className="text-muted-foreground">{catalog.data.documents.length?'No matching manuals.':'No manuals yet. Add a PDF or review a Drive folder.'}</p>}
            </>}
            {tab==='folder' && !inputs.length && (source ?
              <DriveFolder org={org} source={source} refresh={async()=>{await Promise.all([inbox.refetch(),catalog.refetch()]);}}
                disconnectManuals={async()=>{await libraryAction(org,'forget_folder');}} /> :
              inbox.isError ? <Button onClick={()=>void inbox.refetch()}>Retry loading the folder</Button> : <p>Loading folder…</p>)}
            {tab==='folder' && !inputs.length && !!missingDocs.length &&
              <MissingSource docs={missingDocs} />}
            {tab!=='library' && <ImportManuals {...{org,equipment,inputs,setInputs,setBusy,setPicker,refresh,draft,updateDraft}}
              folder={tab==='folder'} source={source} catalog={catalog.data} />}
          </>}
        </fieldset>}
    </DialogContent>
  </Dialog>;
}
