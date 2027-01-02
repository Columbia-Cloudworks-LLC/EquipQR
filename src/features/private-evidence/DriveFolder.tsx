import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Folder, ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { listGoogleDriveDestinations } from '@/services/google-workspace';
import { keys, live, rpc } from './api';
import { driveId, type Inbox } from './intake';
import { refreshDrive } from './sources';
import { label, panel } from './Fields';

type Location = { id: string; name: string; driveId: string | null; kind: string };

function Folders({ org, choose }: { org: string; choose: (id: string) => void }) {
  const [steps,setSteps] = useState<Location[]>([]);
  const here = steps.at(-1);
  const query = useQuery({
    ...live,queryKey:[...keys(org),'folders',here?.id],
    queryFn:() => listGoogleDriveDestinations({ organizationId:org,parentId:here?.id,driveId:here?.driveId }),
  });
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      {here && <Button variant="ghost" type="button" size="sm" onClick={() => setSteps(steps.slice(0,-1))}><ArrowLeft />Back</Button>}
      <strong className="break-all">{here?.name ?? 'My Drive and shared drives'}</strong>
      {here?.kind === 'folder' && <Button type="button" variant="outline" size="sm" onClick={() => choose(here.id)}>Choose this folder</Button>}
    </div>
    <div className="max-h-56 overflow-auto">
      {query.data?.items.map(item => <button type="button" className="flex w-full items-center gap-2 rounded p-2 text-left hover:bg-muted"
        key={item.id} onClick={() => setSteps([...steps,item])}><Folder className="size-4 shrink-0" />{item.name}</button>)}
      {query.isPending ? 'Looking for folders…' : query.isError ? 'Check your Workspace connection and Drive permissions.' :
        !query.data?.items.length && 'No subfolders found.'}
    </div>
  </div>;
}

export function DriveFolder({ org, source, refresh, disconnectManuals }: {
  org: string; source: Inbox; refresh: () => Promise<void>; disconnectManuals?: () => Promise<void>;
}) {
  const { formatDateTime } = useFormatTimestamp();
  const [editing,setEditing] = useState(!source.folder);
  const [url,setUrl] = useState(source.folder ? 'https://drive.google.com/drive/folders/' + source.folder : '');
  const [browse,setBrowse] = useState(false);
  const [recursive,setRecursive] = useState(source.recursive ?? false);
  const [automatic,setAutomatic] = useState(source.automatic ?? false);
  const [consent,setConsent] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const folder = driveId(url,true);
  async function update(action: 'connect'|'scan'|'forget_folder'|'clear_rules') {
    setBusy(true); setError('');
    try {
      if (action === 'connect' && folder && consent) await refreshDrive(org,{ folder,recursive,automatic },!!disconnectManuals);
      else if (action === 'scan') await refreshDrive(org,undefined,!!disconnectManuals);
      else if (action === 'forget_folder' && disconnectManuals) await disconnectManuals();
      else if (action === 'forget_folder' || action === 'clear_rules') await rpc(org,action);
      setEditing(action === 'forget_folder'); setConsent(false);
    } catch {
      setError('Check folder access and Workspace permissions. Use the confirmed account that connected Workspace to set up scanning.');
    } finally { await refresh(); setBusy(false); }
  }
  return <section className={panel + ' text-sm'}>
    <fieldset disabled={busy} className="min-w-0 space-y-3">
      <h2 className="font-semibold">Google Drive · {source.name ?? 'Choose a document folder'}</h2>
      {source.folder && !editing ? <>
        <p>{source.automatic ? 'Checks about every 15 minutes' : 'Manual scans'} · {source.recursive ? 'Includes subfolders' : 'This folder only'}
          {source.checked && ' · Last completed ' + formatDateTime(source.checked)}</p>
        {source.failed && <p role="alert" className="text-destructive">Scan failed. Check access before relying on this list. Existing copies stay on file.</p>}
        {source.scanning && <p role="status">Scanning folders. The previous results stay visible until the scan finishes.</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => void update('scan')}>{busy ? 'Checking…' : 'Scan now'}</Button>
          <Button type="button" variant="ghost" onClick={() => setEditing(true)}>Folder settings</Button>
          {!!Object.keys(source.rules).length && <Button type="button" variant="ghost" onClick={() => void update('clear_rules')}>Forget filing rules</Button>}
        </div>
      </> : <>
        <p>Connect Google Workspace in Integrations and grant Drive access first. This inbox is separate from your export folder.</p>
        <label htmlFor="intake-folder-link" className={label}>Folder link<Input id="intake-folder-link" type="url" autoComplete="off" placeholder="Paste a Google Drive folder link"
          value={url} onChange={e => setUrl(e.target.value)} /></label>
        <Button type="button" variant="outline" onClick={() => setBrowse(!browse)}>{browse ? 'Close browser' : 'Browse folders'}</Button>
        {browse && <Folders org={org} choose={id => { setUrl('https://drive.google.com/drive/folders/' + id); setBrowse(false); }} />}
        <label className="flex items-start gap-2"><input type="checkbox" checked={recursive} onChange={e => setRecursive(e.target.checked)} /> Include subfolders</label>
        <label className="flex items-start gap-2"><input type="checkbox" checked={automatic} onChange={e => setAutomatic(e.target.checked)} /> Check for new and updated files automatically</label>
        <p>EquipQR reads names, file details and fingerprints for downloadable {disconnectManuals ? 'PDFs up to 25 MB' : 'PDFs, JPEGs and PNGs up to 10 MB'}. It never moves or edits Drive files. Changing the source resets the list and filing rules.</p>
        <label className="flex items-start gap-2"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} />
          I authorize this shop’s owners and admins to view and copy files in the selected folder. {disconnectManuals ? 'I selected a dedicated manuals folder without private paperwork.' : 'I’ve excluded owner-only files.'}</label>
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={!consent || !folder} onClick={() => void update('connect')}>{busy ? 'Scanning…' : 'Connect and scan'}</Button>
          {source.folder && <>
            <Button type="button" variant="outline" onClick={() => setEditing(false)}>Cancel</Button>
            <Button type="button" variant="ghost" onClick={() => void update('forget_folder')}>Disconnect folder and clear list</Button>
          </>}
        </div>
      </>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </fieldset>
  </section>;
}
