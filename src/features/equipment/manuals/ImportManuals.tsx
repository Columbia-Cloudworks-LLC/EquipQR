import { useRef } from 'react';
import { FolderOpen, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { driveId, type Inbox, type Selection } from '@/features/private-evidence/intake';
import { chooseFiles, loadPicker, pickerConfigured } from '@/features/private-evidence/googlePicker';
import { fingerprint } from '@/features/private-evidence/sources';
import { validatePdf } from './manualFiles';
import { type ManualCatalog } from './libraryModel';
import { ReviewManuals } from './ReviewManuals';

export type ImportDraft = { reference:boolean; link:string; ready:boolean; status:string; error:string };

type Props = {
  draft:ImportDraft; updateDraft:(patch:Partial<ImportDraft>)=>void;
  org:string; equipment?:string; catalog:ManualCatalog; source?:Inbox; folder:boolean;
  inputs:Selection[]; setInputs:(inputs:Selection[])=>void;
  setBusy:(busy:boolean)=>void; setPicker:(on:boolean)=>void; refresh:()=>Promise<void>;
};

export function ImportManuals(props:Props) {
  const {inputs,setInputs,source,catalog,folder,setBusy,setPicker} = props;
  const {draft:{reference,link,ready,status,error},updateDraft} = props;
  const input = useRef<HTMLInputElement>(null);
  async function load(pick:boolean,files:Selection[]=[]) {
    updateDraft({error:''});setBusy(true);
    try {
      if (pick && !ready) {
        updateDraft({status:'Loading Google Drive…'});
        await loadPicker();updateDraft({ready:true});return;
      }
      if (pick) setPicker(true);
      const selected = pick ? await chooseFiles(reference,true,validatePdf) : files;
      if (selected.length>25) throw new Error('Select up to 25 PDFs at once or connect a folder.');
      updateDraft({status:'Checking PDFs…'});
      for (const item of selected) {
        if (!item.file) continue;
        await validatePdf(item.file);
        item.hash=await fingerprint(item.file);
      }
      setInputs(selected);
    } catch (reason) { updateDraft({error:reason instanceof Error ? reason.message:'Unable to open files.'}); }
    finally { setPicker(false);setBusy(false);updateDraft({status:''}); }
  }
  if (inputs.length) return <ReviewManuals {...props} />;
  if (folder) {
    if (!source?.folder) return null;
    const pending = source.items.filter(item=>{
      const previous=catalog.documents.find(doc=>doc.driveId===item.id);
      return previous ? previous.versions[0]?.hash!==item.hash : !catalog.documents.some(doc=>doc.versions[0]?.hash===item.hash);
    });
    return <div className="space-y-2">
      <p>{source.items.length} PDFs · {source.items.length-pending.length} up to date</p>
      <Button disabled={!pending.length || source.failed || source.scanning} onClick={()=>setInputs(pending.map(item=>({
        name:item.name,hash:item.hash,driveId:item.id,item,
      })))}>Review {pending.length} {pending.length===1?'file':'files'}</Button>
      <p className="text-muted-foreground">Scans only suggest files. New copies, changes and assignments require your approval.</p>
    </div>;
  }
  const id=driveId(link);
  return <div className="space-y-3">
    <div className="flex flex-wrap gap-2">
      <Button aria-pressed={!reference} variant={reference?'outline':'default'} onClick={()=>updateDraft({reference:false,error:''})}>Save shop copies</Button>
      <Button aria-pressed={reference} variant={reference?'default':'outline'} onClick={()=>updateDraft({reference:true,error:''})}>Keep in Google Drive</Button>
    </div>
    <p className="text-muted-foreground">{reference ?
      'Each reader needs permission in Google Drive. Changes in Drive take effect immediately. Links cannot be saved offline.' :
      'Up to 25 PDFs, 25 MB each. Crews can read shop copies without a Google account. Changes in Drive require a new review.'}</p>
    <div className="flex flex-wrap gap-2">
      {!reference && <>
        <input type="file" hidden ref={input} multiple accept="application/pdf,.pdf" aria-label="Choose manual PDFs"
          onChange={e=>{
            const files=Array.from(e.target.files ?? []);
            e.target.value='';
            void load(false,files.map(file=>({file,name:file.name})));
          }} />
        <Button variant="outline" onClick={()=>input.current?.click()}><Upload />Upload from device</Button>
      </>}
      {pickerConfigured && <Button variant="outline" onClick={()=>void load(true)}><FolderOpen />
        {ready?'Choose from Google Drive':'Google Drive'}</Button>}
    </div>
    {reference && <div className="flex flex-wrap gap-2">
      <Input className="min-w-0 flex-1 basis-44" aria-label="Google Drive file link" type="url"
        placeholder="Paste a Google Drive file link" value={link} onChange={e=>updateDraft({link:e.target.value,error:''})} />
      <Button disabled={!id} onClick={()=>setInputs([{driveId:id,name:''}])}>Add link</Button>
    </div>}
    {!pickerConfigured && <p className="text-xs text-muted-foreground">Google Picker is unavailable here. Paste a Drive link or connect a folder.</p>}
    {status && <p role="status">{status}</p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </div>;
}
