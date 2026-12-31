import { lazy, Suspense, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BookOpen, Download, ExternalLink, FileText, HardDriveDownload, Link2Off, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { useBrowserOnline } from '@/hooks/useBrowserOnline';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogHeader, DialogDescription } from '@/components/ui/dialog';
import { driveUrl } from '@/features/private-evidence/intake';
import { categories, detach, downloadPdf, listManuals, readPdf, type Manual } from './manualFiles';
import { pinPdf, refreshSavedPdfs, savedPdf, savedPdfs, unpinPdf } from './offlineManuals';

const ManualLibrary = lazy(() => import('./ManualLibrary'));
type Props = { org:string; equipment:string; manage?:boolean };
type FileProps = Props & {
  file:Manual; user:string; online:boolean; saved?:Manual; updating:boolean; refresh:()=>void;
};

function FileRow({ file, user, org, equipment, manage, online, saved, updating, refresh }:FileProps) {
  const [confirm,setConfirm] = useState(false);
  const [busy,setBusy] = useState(false);
  async function run(action:'detach'|'download'|'pin') {
    setBusy(true);
    try {
      if (action==='detach') {
        await detach(org,equipment,file.id);
        toast.success('Detached from this machine');
      } else if (action==='pin' && file.path) {
        if (saved) await unpinPdf(user,org,equipment,file.id);
        else await pinPdf(user,org,equipment,file,await readPdf(file.path));
        toast.success(saved ? 'Offline copy removed' : 'Saved on this device for 7 days');
      } else {
        if (online) await downloadPdf(file);
        else await downloadPdf(file,await savedPdf(user,org,equipment,file));
        return;
      }
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update this manual.');
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  }
  return <li className="space-y-2 py-3">
    <div className="flex items-center gap-2">
      <FileText aria-hidden className="size-5 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-medium">{file.name}</p>
        <p aria-live="polite" className="text-xs text-muted-foreground">{categories[file.category]} · {file.driveId ?
          'Google Drive access required' : 'v' + file.version + ' · ' + Math.ceil(file.size/1024).toLocaleString() + ' KB'}
          {saved && (saved.path===file.path ? ' · Saved offline' : ' · Offline v'+saved.version+(updating ? ' · Updating offline copy' : ' · Retrying update'))}</p>
      </div>
      {file.driveId ? <Button asChild variant="outline" size="icon">
        <a href={driveUrl(file.driveId)} target="_blank" rel="noopener noreferrer" aria-label={'Open in Drive ' + file.name}><ExternalLink /></a>
      </Button> : <Button variant="outline" size="icon" aria-label={'Download ' + file.name}
        disabled={busy} onClick={() => void run('download')}><Download /></Button>}
      {manage && online && <Button size="icon" variant="ghost" aria-label={'Detach ' + file.name}
        disabled={busy} onClick={() => setConfirm(true)}><Link2Off /></Button>}
    </div>
    {!file.driveId && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run('pin')}>
      <HardDriveDownload />{saved ? 'Remove offline copy' : 'Save offline for 7 days'}
    </Button>}
    {confirm && online && <div className="space-y-2 rounded-md border p-3">
      <p className="text-sm">Detach from this machine? The library and other machines keep the manual.</p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirm(false)}>Cancel</Button>
        <Button size="sm" variant="destructive" disabled={busy} onClick={() => void run('detach')}>Detach manual</Button>
      </div>
    </div>}
  </li>;
}

export function EquipmentManuals({ org, equipment, manage = false }:Props) {
  const [open,setOpen] = useState(false);
  const [library,setLibrary] = useState(false);
  const { user } = useAuth();
  const online = useBrowserOnline();
  const { data,isError,isPending,refetch } = useQuery({
    queryKey:['equipment-manuals',user?.id,org,equipment,online],
    queryFn:async () => {
      if (!user) throw new Error('Sign in required');
      if (!online) {
        const saved = await savedPdfs(user.id,org,equipment);
        return { files:saved,saved };
      }
      const files = await listManuals(org,equipment);
      const saved = await savedPdfs(user.id,org,equipment,files).catch(() => []);
      return { files,saved };
    },
    enabled:!!user, networkMode:'always', gcTime:0, staleTime:0, retry:false,
    refetchInterval:online && open ? 5000 : false,
    refetchOnWindowFocus:true, refetchOnReconnect:true,
  });
  // Keep the current version and download available during slow offline updates.
  // Key the transfer by the changed paths, independent of the five-second list poll.
  const changed = online && data ? data.files.filter(file=>file.path && data.saved.some(
    pin=>pin.id===file.id && pin.path!==file.path && pin.version<=file.version,
  )) : [];
  const { isFetching:updating } = useQuery({
    queryKey:['equipment-manual-updates',user?.id,org,equipment,changed.map(file=>file.path)],
    enabled:!!user && changed.length>0, gcTime:0, retry:false,
    refetchInterval:online && open ? 5000 : false,
    queryFn:async ({signal})=>{
      if (!user) return null;
      const saved=await refreshSavedPdfs(user.id,org,equipment,changed,signal);
      if (!signal.aborted && saved.some(pin=>changed.some(file=>file.path===pin.path))) void refetch();
      return null;
    },
  });
  const refresh = () => { void refetch(); };
  if (!user || ((!manage || !online) && !data?.files.length && !isError)) return null;
  if (library && online && manage) return <Suspense fallback={<p>Opening manual library…</p>}>
    <ManualLibrary org={org} equipment={equipment} onClose={() => {setLibrary(false);setOpen(true);refresh();}} />
  </Suspense>;
  return <div className="mt-3">
    <Button type="button" variant="outline" onClick={() => {setOpen(true);refresh();}}>
      <BookOpen /> Manuals and documents{data?.files.length ? ' (' + data.files.length + ')' : ''}
    </Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-1.5rem)] min-w-0 overflow-y-auto p-4 sm:p-6">
        <DialogHeader className="min-w-0 pr-5 text-left">
          <DialogTitle>Manuals and documents</DialogTitle>
          <DialogDescription>{online ? 'Shop admins and the assigned service crew can read these files. They stay with this shop when the tag is released.'
            : 'Saved copies may be out of date. Reconnect to check for revisions.'}
            {manage && online && ' Keep titles, insurance and financing in Private documents.'}</DialogDescription>
        </DialogHeader>
        {isError ? <p role="alert">Unable to load manuals. <Button variant="link" onClick={refresh}>Retry</Button></p>
          : isPending ? <p role="status">Loading manuals…</p>
          : !data.files.length ? <p className="text-sm text-muted-foreground">No manuals attached yet.</p>
          : <ul className="min-w-0 divide-y">
            {data.files.map(file => <FileRow key={file.id} {...{ org,equipment,manage,online,file,refresh,updating }}
              user={user.id} saved={data.saved.find(s=>s.id===file.id)} />)}
          </ul>}
        {manage && online && <Button onClick={() => {setOpen(false);setLibrary(true);}}>
          <Plus /> Attach or manage manuals
        </Button>}
      </DialogContent>
    </Dialog>
  </div>;
}
