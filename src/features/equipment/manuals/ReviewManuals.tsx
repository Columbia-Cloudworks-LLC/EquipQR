import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { fromDrive } from '@/features/private-evidence/sources';
import { driveUrl, type Selection } from '@/features/private-evidence/intake';
import { Preview } from '@/features/private-evidence/Preview';
import { assigned, attachmentCount, sourceMatch, suggestMachines, unique, type ManualCatalog, type Document } from './libraryModel';
import { libraryAction, ManualApprovalConflict, saveManual, validatePdf, type Category } from './manualFiles';
import { CategorySelect } from './ManualEditor';
import { MachinePicker } from './MachinePicker';

type Props = {
  org:string; catalog:ManualCatalog; equipment?:string; inputs:Selection[];
  setInputs:(items:Selection[])=>void; setBusy:(busy:boolean)=>void; refresh:()=>Promise<ManualCatalog | undefined>;
};

type Row = {
  input:Selection; name:string; category:Category; ids:string[]; checked:boolean;
  publish?:Document; duplicate?:Document; repeated:boolean; error?:string;
  outcome?:'saved' | 'approved'; added?:number;
};

function prepareRows(inputs:Selection[],catalog:ManualCatalog,equipment?:string):Row[] {
  const seen = new Set<string>();
  return inputs.map(input=>{
    const {publish,duplicate} = sourceMatch(input,catalog.documents);
    const identity = publish?.id ?? duplicate?.id ?? input.hash ?? input.driveId;
    const repeated = !!identity && seen.has(identity);
    if (identity) seen.add(identity);
    // A folder belongs to the shop, even when opened from one machine.
    const ids = publish ? [] : equipment && !input.item ? [equipment] : suggestMachines(input,catalog.machines);
    const category = /schematic|wiring|diagram/i.test(input.name) ? 'schematic' : 'manual';
    return {input,name:input.name.slice(0,160),ids,category,publish,duplicate,repeated,checked:false};
  });
}

// A changed revision alone doesn't establish who saved which PDF. Only an
// exact match on the current Drive copy can finish a competing review.
function reconcileApproval(row:Row,doc:Document | undefined,machines:ManualCatalog['machines']):Partial<Row> | undefined {
  if (!doc || !row.input.hash || doc.versions[0]?.hash!==row.input.hash ||
      (row.publish && doc.id!==row.publish.id)) return;
  // A server without the atomic merge must never report unsaved links as done.
  if (row.ids.length) {
    const linked = new Set(machines.filter(m=>assigned(doc,m)).map(m=>m.id));
    if (row.ids.some(id=>!linked.has(id))) return;
  }
  return {outcome:'approved',checked:false,error:undefined};
}

function valid(row:Row) {
  if (row.repeated || row.outcome==='saved' || row.outcome==='approved') return false;
  return !!row.publish || (row.duplicate ? !!row.ids.length : !!row.name.trim());
}

export function ReviewManuals({org,equipment,catalog,inputs,setInputs,setBusy,refresh}:Props) {
  const [rows,setRows] = useState(()=>prepareRows(inputs,catalog,equipment));
  const single=rows.length===1;
  const [limit,setLimit] = useState(25);
  const [status,setStatus] = useState('');
  const [preview,setPreview] = useState<{index:number;file:File}>();
  const [expanded,setExpanded] = useState<number>();
  const update=(index:number,changes:Partial<Row>)=>setRows(prev=>prev.map((row,i)=>i===index?{...row,...changes}:row));
  const selection = rows.filter(row=>(single || row.checked) && valid(row));
  const total = unique(selection.flatMap(({publish,ids})=>publish ?
    [...catalog.machines.filter(m=>assigned(publish,m)),...publish.released ?? []].map(m=>m.id) : ids)).length;
  const machinesLabel = (count:number) => count + (count===1?' machine':' machines');
  const saved = rows.filter(r=>r.outcome==='saved').length;
  const approved = rows.filter(r=>r.outcome==='approved').length;
  const finished = saved+approved;
  const summary = [saved && saved+' saved',approved && approved+' already approved'].filter(Boolean).join(' · ');
  const heading = saved ? 'Manual saved' : approved ? 'Review complete' : 'Review manual';
  const manualFile = (input:Selection) => input.file ?? (input.item ? fromDrive(org,input.item,validatePdf) : undefined);

  async function inspect(index:number,read:boolean) {
    setBusy(true);update(index,{error:undefined});
    try {
      const row=rows[index];
      const file=await manualFile(row.input);
      if (!file) return;
      if (read) {
        setStatus('Reading up to five pages on this device…');
        const { extractText } = await import('@/features/private-evidence/readDocument');
        const ids=suggestMachines({...row.input,text:await extractText(file)},catalog.machines);
        if (ids.length) update(index,{ids,checked:false});
        setStatus(ids.length?'Check the suggested equipment before attaching.':'No clear matches. Choose equipment manually.');
      } else setPreview({index,file});
    } catch { update(index,{error:'Could not read the PDF. Check the original or rescan the folder.'}); }
    finally { setBusy(false); }
  }

  async function submit() {
    setBusy(true);
    let count=0,processed=0;
    const failures = new Map<number,unknown>();
    try {
      for (const [index,row] of rows.entries()) {
        if (!valid(row) || (!single && !row.checked)) continue;
        setStatus('Saving '+(++processed)+' of '+selection.length+'…');
        try {
          if (row.duplicate) {
            await libraryAction(org,'assign',{id:row.duplicate.id,attach:row.ids});
          } else {
            const file=await manualFile(row.input);
            const result=await saveManual(org,{
              id:row.publish?.id,revision:row.publish?.revision,driveId:row.input.driveId,
              name:row.name,category:row.category,hash:row.input.hash,attach:row.ids,
              mergeAssignments:!!row.input.driveId && !row.publish && row.ids.length>0,
            },file);
            if (typeof result!=='string') {
              update(index,{outcome:'approved',added:result.added,checked:false,error:undefined});
              continue;
            }
          }
          count++;update(index,{outcome:'saved',checked:false,error:undefined});
        } catch (reason) {
          failures.set(index,reason);
        }
      }
      const fresh=await refresh();
      const sources=new Map(failures.size ? fresh?.documents.map(doc=>[doc.driveId,doc]) : []);
      let retry=false;
      for (const [index,reason] of failures) {
        const row=rows[index];
        const confirmed=reason instanceof ManualApprovalConflict && fresh && row.input.driveId
          ? reconcileApproval(row,sources.get(row.input.driveId),fresh.machines) : undefined;
        if (confirmed) {
          update(index,confirmed);
        } else {
          retry=true;
          update(index,{error:reason instanceof Error ? reason.message:'Unable to save this file.'});
        }
      }
      setStatus([count && count+' saved.',retry && 'Check the remaining files and retry.'].filter(Boolean).join(' '));
    } finally {setBusy(false);}
  }
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong>{single ? heading : 'Review '+rows.length+' files · '+(summary || '0 saved')}</strong>
      <Button variant="outline" size="sm" onClick={()=>setInputs([])}>{rows.some(r=>r.outcome)?'Done':'Cancel'}</Button>
    </div>
    {!single && finished<rows.length && <>
    <p className="text-muted-foreground">Check machine names and serial numbers. Files without assignments stay in the library. New revisions update every linked machine.</p>
    <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b bg-background py-2">
      <Button size="sm" variant="outline" onClick={()=>setRows(rows.map(r=>({...r,checked:valid(r) && !r.publish && !!r.ids.length})))}>
        Select matches
      </Button>
      <Button size="sm" variant="ghost" onClick={()=>setRows(rows.map(r=>({...r,checked:false})))}>Clear selection</Button>
      <Button disabled={!selection.length} onClick={()=>void submit()}>
        {selection.some(r=>r.publish)?'Publish selection':'Save selection'} ({selection.length})
      </Button>
      <span aria-live="polite">{machinesLabel(total)}</span>
    </div></>}
    {status && <p role="status">{status}</p>}
    {rows.slice(0,limit).map((row,i)=>{
      const {input,publish,duplicate}=row;
      const file=input.file || input.item;
      const linked=publish ? attachmentCount(publish,catalog.machines) : 0;
      return <section key={i} className="min-w-0 space-y-3 rounded-lg border p-3">
        <label className="flex items-start gap-2 break-all font-medium">
          {!single && <input type="checkbox" className="mt-1 shrink-0" checked={row.checked && valid(row)}
            disabled={!valid(row)} onChange={e=>update(i,{checked:e.target.checked})}/>}
          {input.item?.path}{input.name || 'Google Drive link'}
        </label>
        {row.outcome==='approved' && <p role="status">Already approved by another admin</p>}
        {!!row.added && <p>Attached to {machinesLabel(row.added)} on the existing copy.</p>}
        {row.outcome==='saved' && <p>Saved</p>}
        {row.repeated && <p>Duplicate in this batch. Use the first entry.</p>}
        {!row.repeated && row.outcome!=='saved' && row.outcome!=='approved' && <>
          {duplicate ? <p>Use the existing {duplicate.versions.length?'library copy':'Drive link'} · {duplicate.name}</p> : publish ?
            <p>Publish a new revision of <strong>{publish.name}</strong> for {machinesLabel(linked)}. The current title and assignments stay in place.</p> :
            <div className="grid min-w-0 gap-2 sm:grid-cols-[2fr_1fr]">
              <Input maxLength={160} aria-label="Manual title" placeholder="Manual title" value={row.name}
                onChange={e=>update(i,{name:e.target.value})} />
              <CategorySelect value={row.category} onChange={category=>update(i,{category})}/>
            </div>}
          <div className="flex flex-wrap items-center gap-2">
            {!publish && <Button variant="outline" size="sm" onClick={()=>setExpanded(expanded===i?undefined:i)}>
              {row.ids.length?expanded===i?'Hide equipment':'Review '+machinesLabel(row.ids.length):'Choose equipment'}
            </Button>}
            {file ? <>
              <Button variant="outline" size="sm" onClick={()=>preview?.index===i?setPreview(undefined):void inspect(i,false)}>
                {preview?.index===i?'Close preview':'Preview'}</Button>
              {!publish && !row.ids.length && <Button variant="ghost" size="sm" onClick={()=>void inspect(i,true)}>Suggest from PDF text</Button>}
            </> : input.driveId && <a className="underline" target="_blank" rel="noopener noreferrer"
              href={driveUrl(input.driveId)}>Open in Drive</a>}
          </div>
          {!!row.ids.length && expanded!==i && <p className="break-words text-xs text-muted-foreground">
            {catalog.machines.filter(m=>row.ids.includes(m.id)).slice(0,3).map(m=>m.name+' · '+m.serial).join(', ')}
            {row.ids.length>3 && ' and '+(row.ids.length-3)+' more'}</p>}
          {expanded===i && <MachinePicker equipment={equipment} machines={catalog.machines} selected={row.ids}
            onChange={ids=>update(i,{ids,checked:!!ids.length})} />}
          {preview?.index===i && <Preview file={preview.file} />}
          {single && <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            <span className="text-muted-foreground">{(duplicate ? duplicate.versions.length>0 : !!input.hash)?'Shop copy':'Drive link'}</span>
            <Button disabled={!valid(row)} onClick={()=>void submit()}>
              {publish?'Publish to '+machinesLabel(linked):row.ids.length?'Attach to '+machinesLabel(row.ids.length):'Save to library'}
            </Button>
          </div>}
          {row.error && <p role="alert" className="text-destructive">{row.error}</p>}
        </>}
      </section>;
    })}
    {limit<rows.length && <Button variant="outline" onClick={()=>setLimit(limit+25)}>Show more files</Button>}
  </div>;
}
