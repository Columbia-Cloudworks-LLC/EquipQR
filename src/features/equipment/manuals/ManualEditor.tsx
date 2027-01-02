import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { driveUrl } from '@/features/private-evidence/intake';
import { fingerprint } from '@/features/private-evidence/sources';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { toast } from 'sonner';
import { ManualVersionReview } from './ManualVersionReview';
import { MachinePicker } from './MachinePicker';
import { assigned, attachmentCount, distinctModels, modelKey, suggested, type Document, type Machine } from './libraryModel';
import { categories, downloadPdf, libraryAction, saveManual, validatePdf, type Category } from './manualFiles';

export function CategorySelect({value, onChange}:{value:Category; onChange:(value:Category)=>void}) {
  return <select aria-label="Document type" value={value} className="h-10 w-full min-w-0 rounded-md border bg-background px-2"
    onChange={e=>onChange(e.target.value as Category)}>
    {Object.entries(categories).map(([key,label])=><option key={key} value={key}>{label}</option>)}
  </select>;
}

type Props = {
  org:string; doc:Document; machines:Machine[]; equipment?:string;
  setBusy:(busy:boolean)=>void; close:(saved:boolean)=>void;
};

export function ManualEditor({org,doc,machines,equipment,setBusy,close}:Props) {
  const {formatDate} = useFormatTimestamp();
  // Saved assignments follow the live catalog. Keep the opening revision for
  // writes that could replace a peer's metadata, rules, PDF or exclusions.
  const [initial] = useState(doc);
  const [reviewed,setReviewed] = useState(doc);
  const latest = doc.versions[0];
  const needsReview = latest && latest.version!==reviewed.versions[0]?.version;
  const [name,setName] = useState(doc.name);
  const [category,setCategory] = useState(doc.category);
  const [models,setModels] = useState(doc.models);
  const [automatic,setAutomatic] = useState(doc.automatic);
  const [changes,setChanges] = useState<Record<string,boolean>>({});
  const [error,setError] = useState('');
  const [rulesOpen,setRulesOpen] = useState(doc.models.length>0);
  const [deleting,setDeleting] = useState(false);
  const [replacement,setReplacement] = useState<File>();
  const original = attachmentCount(doc,machines);
  const released = doc.released ?? [];
  const draft = {...doc,models,automatic};
  const next = {...draft,assignments:{...doc.assignments,...changes}};
  const selected = machines.filter(m=>assigned(next,m)).map(m=>m.id);
  const total = selected.length + released.filter(m=>!changes[m.id]).length;
  const pending = machines.filter(m=>suggested(next,m));
  const options = distinctModels([...machines,...doc.models]);
  const toggle = (ids:string[])=>{
    const picked = new Set(ids);
    const updated = {...changes};
    for (const m of machines) {
      const checked = picked.has(m.id);
      if (assigned(next,m)===checked) continue;
      if (assigned(draft,m)===checked) delete updated[m.id];
      else updated[m.id]=!checked;
    }
    setChanges(updated);
  };
  async function save(action:'edit'|'delete'|'publish') {
    if (needsReview) return;
    setBusy(true);setError('');
    try {
      const target = {id:doc.id,revision:reviewed.revision};
      if (action==='publish' && replacement) {
        await validatePdf(replacement);
        await saveManual(org,{...target,hash:await fingerprint(replacement)},replacement);
      } else if (action==='delete') await libraryAction(org,'delete',target);
      else {
        const attach=Object.keys(changes).filter(id=>!changes[id]);
        const detach=Object.keys(changes).filter(id=>changes[id]);
        // Submit only the new links. The server checks the reviewed edition and
        // exclusions under the shop lock, even if the next refresh has not run.
        const additionsOnly=attach.length>0 && !detach.length && name===initial.name && category===initial.category &&
          models===initial.models && automatic===initial.automatic;
        if (additionsOnly) await libraryAction(org,'add_links',{
          id:doc.id,attach,expectedVersion:reviewed.versions[0]?.version ?? 0,
          expectedExclusions:attach.filter(id=>initial.assignments[id]===true),
        });
        else {
          // Reviewing the PDF does not authorize overwriting a peer's title,
          // rules or decisions on the same machines. Keep those conflicts guarded.
          const compatible = reviewed.name===initial.name && reviewed.category===initial.category &&
            reviewed.automatic===initial.automatic && JSON.stringify(reviewed.models)===JSON.stringify(initial.models) &&
            Object.keys(changes).every(id=>reviewed.assignments[id]===initial.assignments[id]);
          const revision = compatible ? reviewed.revision : initial.revision;
          await libraryAction(org,'edit',{id:doc.id,revision,name,category,models,automatic,attach,detach});
        }
      }
      toast.success(action==='delete' ? 'Manual deleted' : action==='publish' ? 'Revision published' : 'Manual updated');
      close(true);
    } catch (e) { setError(e instanceof Error?e.message:'Could not save changes.'); }
    finally { setBusy(false); }
  }
  return <div className="space-y-4">
    <Button size="sm" variant="outline" onClick={()=>close(false)}>Back to library</Button>
    <div className="grid min-w-0 gap-2 sm:grid-cols-[2fr_1fr]">
      <Input aria-label="Manual title" maxLength={160} value={name} onChange={e=>setName(e.target.value)} />
      <CategorySelect value={category} onChange={setCategory} />
    </div>
    <details className="rounded-lg border p-3" open={rulesOpen} onToggle={e=>setRulesOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer font-medium">Compatibility rules · {models.length} {models.length===1?'model':'models'}</summary>
      <p className="my-2 text-muted-foreground">Exact make and model matches appear for admin review. Individual selections and exclusions take priority.</p>
      <div className="max-h-40 overflow-y-auto">
        {options.map(m=><label key={modelKey(m)} className="flex items-center gap-2 py-2">
          <input type="checkbox" checked={models.some(rule=>modelKey(rule)===modelKey(m))} onChange={e=>{
            const list = e.target.checked ? [...models,m] : models.filter(rule=>modelKey(rule)!==modelKey(m));
            setModels(list);if (!list.length) setAutomatic(false);
          }} /> {m.make} {m.model}
        </label>)}
      </div>
      <label className="mt-2 flex items-start gap-2 border-t pt-3 font-medium">
        <input className="mt-1" type="checkbox" checked={automatic} disabled={!models.length}
          onChange={e=>setAutomatic(e.target.checked)} />
        Automatically assign to current and future matches without review
      </label>
      {!!pending.length && <Button size="sm" variant="outline" className="mt-3"
        onClick={()=>toggle([...selected,...pending.map(m=>m.id)])}>Select {pending.length} suggested matches</Button>}
    </details>
    <MachinePicker machines={machines} selected={selected} equipment={equipment} onChange={toggle} />
    {!!released.length && <fieldset className="rounded-lg border p-3">
      <legend className="px-1 font-medium">Released equipment</legend>
      <p className="text-muted-foreground">Uncheck a record to detach this manual. You cannot reattach it after release.</p>
      <div className="max-h-40 overflow-y-auto">
        {released.map(m=><label key={m.id} className="flex items-center gap-2 py-2">
          <input type="checkbox" checked={!changes[m.id]} onChange={e=>{
            const updated={...changes};
            if (e.target.checked) delete updated[m.id];
            else updated[m.id]=true;
            setChanges(updated);
          }} />
          <span className="min-w-0 break-words">{m.name} · {m.serial}</span>
        </label>)}
      </div>
    </fieldset>}
    {needsReview && <ManualVersionReview key={latest.version} latest={latest} name={doc.name} onReviewed={()=>{
      setReviewed(doc);
      setError('');
      setReplacement(undefined);
      setDeleting(false);
    }} />}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span aria-live="polite">{original} currently attached · {automatic ? 'Automatic matching' : 'Admin review'}</span>
      <Button disabled={needsReview || !name.trim()} onClick={()=>void save('edit')}>Save for {total} {total===1?'machine':'machines'}</Button>
    </div>
    <details className="space-y-2 rounded-lg border p-3">
      <summary className="cursor-pointer font-medium">Versions and source</summary>
      {doc.driveId && <a className="block underline" href={driveUrl(doc.driveId)} target="_blank" rel="noopener noreferrer">Open source in Google Drive</a>}
      {doc.versions.map(v=><div className="flex flex-wrap items-center justify-between gap-2" key={v.version}>
        <span>v{v.version} · {formatDate(v.created)} · {Math.ceil(v.size/1024).toLocaleString()} KB</span>
        <Button size="sm" variant="outline" onClick={()=>void downloadPdf({name:doc.name,path:v.path})
          .catch(()=>toast.error('Unable to download version.'))}>Download v{v.version}</Button>
      </div>)}
      <p>Publishing replaces the current {doc.versions.length ? 'PDF' : 'Drive link'} on all attached machines. Save other edits first.</p>
      <Input key={latest?.version} disabled={needsReview} type="file" accept="application/pdf,.pdf" aria-label="New revision PDF" onChange={e=>setReplacement(e.target.files?.[0])} />
      {!needsReview && replacement && <Button onClick={()=>void save('publish')}>Publish to {original} {original===1?'machine':'machines'}</Button>}
    </details>
    {!needsReview && !original && !doc.automatic && <div className="flex flex-wrap gap-2">
      {deleting ? <>
        <Button variant="outline" onClick={()=>setDeleting(false)}>Cancel</Button>
        <Button variant="destructive" onClick={()=>void save('delete')}>Delete all versions permanently</Button>
      </> : <Button variant="outline" onClick={()=>setDeleting(true)}>Delete unused manual</Button>}
    </div>}
    {!needsReview && error && <p role="alert" className="text-destructive">{error}</p>}
  </div>;
}
