import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { control, label, pair, panel } from './Fields';
import { formatRecord, type Candidate } from './intake';
import { rpc } from './api';

export function SplitDraft({org,id,records,done}: {
  org:string; id:string; records:Candidate[]; done:()=>void;
}) {
  const [paid,setPaid] = useState('');
  const [rework,setRework] = useState('');
  const [approval,setApproval] = useState('');
  const [warranty,setWarranty] = useState('');
  const [checked,setChecked] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const jobs = records.filter(r => r.subject === 'ticket');
  const valid = paid && rework && paid !== rework && approval.trim().length >= 3 && warranty.trim().length >= 3;
  async function submit() {
    if (!valid || !checked || busy) return;
    setBusy(true);
    try {
      await rpc(org,'split_draft',{id,reviewed:'yes',paid:{job:paid,excerpt:approval.trim()},rework:{job:rework,excerpt:warranty.trim()}});
      done();
    } catch {
      setError('Could not confirm the split. Refresh your drafts before retrying. Both entries are filed together.');
    } finally { setBusy(false); }
  }
  function entry(title:string,job:string,select:(v:string)=>void,excerpt:string,change:(v:string)=>void,hint:string) {
    return <div className="space-y-2">
      <label className={label}>{title} work order
        <select className={control} value={job} onChange={e=>{select(e.target.value);setChecked(false);}}>
          <option value="">Choose job</option>
          {jobs.map(r=><option key={r.subjectId} value={r.subjectId}>{formatRecord(r)}</option>)}
        </select>
      </label>
      <label className={label}>{title} excerpt
        <textarea rows={4} className={control} value={excerpt} placeholder={hint} maxLength={600}
          onChange={e=>{change(e.target.value);setChecked(false);}} />
      </label>
    </div>;
  }
  return <fieldset className={panel} disabled={busy} data-clarity-mask="true">
    <h3 className="font-semibold">Split the private original</h3>
    <p>Only the text you enter goes to that job for private review. The original stays with you. No charge or invoice is created.</p>
    <div className={pair}>
      {entry('Paid repair',paid,setPaid,approval,setApproval,'Approved work, PO and spending limit')}
      {entry('No-charge rework',rework,setRework,warranty,setWarranty,'Prior ticket, reason and internal cost')}
    </div>
    {paid && paid === rework && <p role="alert">Choose two different work orders.</p>}
    <label className="flex gap-2"><input type="checkbox" checked={checked} disabled={!valid} onChange={e=>setChecked(e.target.checked)} />
      I checked each excerpt against its job and removed unrelated details.</label>
    {error && <p role="alert">{error}</p>}
    <Button type="button" disabled={!valid || !checked} onClick={()=>void submit()}>File both excerpts for review</Button>
  </fieldset>;
}
