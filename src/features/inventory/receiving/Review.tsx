import {useFormatTimestamp} from '@/hooks/useFormatTimestamp';
import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {Link} from 'react-router-dom';
import {Button} from '@/components/ui/button';
import {supabase} from '@/integrations/supabase/client';
import {getCompatibleEquipmentForItem} from '../services/inventoryCompatibilityService';
import {getCompatibilityRulesForItem} from '../services/inventoryCompatibilityRulesService';
import {getAlternatesForInventoryItem} from '../services/partAlternatesService';
import {getInventoryTransactions} from '../services/inventoryService';
import {bucket,files} from './client';
import {Check,Field,useFields,grid,input,panel,row} from './Controls';
import {allocation,dollars,transitions,validation,variance,type Lot,type Work,type Fields} from './model';
import {downloadCsv,arrayToCsv} from '@/utils/exportUtils';

function Evidence({org,l}:{org:string;l:Lot}){
 const item=l.item??'';
 const fit=useQuery({queryKey:['receipt-fit',org,item],enabled:!!item,queryFn:async()=>{
   const [direct,rules,alts,history]=await Promise.all([getCompatibleEquipmentForItem(org,item),
     getCompatibilityRulesForItem(org,item),getAlternatesForInventoryItem(org,item),getInventoryTransactions(org,item,{limit:10})]);
   return {direct,rules,alts,history};
 }});
 const images=useQuery({queryKey:['receipt-photos',org,l.id,l.data.photos],enabled:!!l.data.photos,staleTime:240000,
   queryFn:async()=>{const result=await supabase.storage.from(bucket).createSignedUrls(files(l.data.photos),300);
     if(result.error)throw result.error;return result.data;}});
 return <div className="space-y-2 text-sm">
   <p>{[l.data.manufacturer,l.data.mpn,l.data.serial,l.data.dimensions,l.data.expiry,l.data.defects,l.data.notes].filter(Boolean).join(' · ')}</p>
   {images.isError&&<p>Evidence unavailable. Retry before approval.</p>}
   <div className={row}>{images.data?.map((file,i)=>file.signedUrl&&<a href={file.signedUrl} key={file.path} target="_blank" rel="noreferrer"><img className="h-20 w-20 rounded-md object-cover" alt={'Inspection evidence '+(i+1)} src={file.signedUrl}/></a>)}</div>
   {!item?<p>No linked item. Confirm fit manually or link a part in Lots.</p>:<>
     <Link className="underline" to={'/dashboard/inventory/'+item}>Inspect catalog record and compatibility</Link>
     {fit.isError&&<p>Fitment records unavailable. Verify independently.</p>}
     {fit.data&&<>
       <p>Direct links · {fit.data.direct.map(x=>x.name).join(', ')||'None'}</p>
       <p>Rules · {fit.data.rules.map(r=>[r.manufacturer,r.model,r.status,r.notes].filter(Boolean).join(' ')).join(' / ')||'None'}</p>
       <p>Alternates · {fit.data.alts.map(a=>[a.group_name,a.identifier_value||a.inventory_sku,a.group_status].join(' ')).join(' / ')||'None'}</p>
       <p>Recent usage · {fit.data.history.transactions.filter(t=>t.change_amount<0).map(t=>t.change_amount+' on '+t.created_at.slice(0,10)).join(' / ')||'None in last 10 transactions'}</p>
       {(!fit.data.direct.length&&!fit.data.rules.some(r=>r.status==='verified')||fit.data.rules.some(r=>r.status!=='verified'))&&
         <p className="font-medium text-amber-700">Unconfirmed fit. Check the manual and serial range. A missing match does not establish surplus.</p>}
     </>}
   </>}
 </div>;
}

export function Review({w,lot,choose}:{w:Work;lot?:Lot;choose:(id:string)=>void}){
 return <div className="space-y-4">
   <label className="block text-sm font-medium">Select a lot to inspect or approve
    <select className={input} value={lot?.id||''} onChange={e=>choose(e.target.value)}>
     <option value="">Choose a lot…</option>
     {w.data.lots.map(l=><option key={l.id} value={l.id}>{l.tag} · {l.data.name||'Unknown'} · {l.approved_at?'Approved':variance(l)}</option>)}
    </select>
   </label>
   {lot?<Decision key={lot.id+lot.version} w={w} l={lot}/>:<p>Review exceptions first. Leave unverified pieces on hold. Only approved shop quantities enter inventory.</p>}
 </div>;
}

function Decision({w,l}:{w:Work;l:Lot}){
 const {formatDateTime}=useFormatTimestamp();
 const [d,set]=useState<Fields>(l.decision??{keep:'0',planned:'0',spares:'0',sell:'0',scrap:'0',channel:'eBay'});
 const [reason,setReason]=useState('');
 const [listing,setListing]=useState(l.listing||'');
 const [proceeds,setProceeds]=useState('');
 const patch=(p:Fields)=>set({...d,...p});
 const field=useFields(d,patch);
 const check=(key:string,label:string)=><Check label={label} checked={d[key]==='true'} onChange={v=>patch({[key]:String(v)})}/>;
 const a=allocation(l,d);
 const blocked=validation(l,d);
 const base={id:l.id,version:l.version};
 const send=(action:string,args:Fields)=>void w.send(action,{...base,...args});
 const item=w.catalog.find(i=>i.id===l.item);
 const review=()=>{
   const decision=Object.fromEntries(Object.entries(d).filter(([,v])=>v.trim()!==''));
   if(window.confirm('Approve '+l.tag+'? Add '+a.keep+' '+l.unit+' to shop stock and reserve '+a.sell+' for sale.'))
     void w.send('approve',{...base,decision});
 };
 const packet=()=>downloadCsv(arrayToCsv(
   ['Title','Brand','MPN','Condition','Defects','Description','Dimensions','Weight','Units','Lot price','Channel'],
   [[l.data.name,l.data.manufacturer,l.data.mpn,l.data.condition,l.data.defects,d.publicNotes,l.data.dimensions,l.data.weight,
     String(a.sell),d.price,d.channel].map(x=>x||'')]),'listing-draft.csv');
 return <div className="space-y-4">
  <section className={panel}>
   <h2 className="font-semibold">{l.tag} · {l.data.name||'Unknown'} · {l.data.condition}</h2>
   <p>{l.qty??'Uncounted'} {l.unit} at {l.bin} · {variance(l)} · Label {l.label}</p>
   <Evidence org={w.org} l={l}/>
   {item&&<p className="text-sm">Shop balance · {item.quantity_on_hand} on hand. Confirm this SKU uses {l.unit}.</p>}
  </section>
  <fieldset className={panel} disabled={!!l.approved_at||w.busy}>
    <h2 className="font-semibold">Allocate inspected stock</h2>
    <p className="text-sm">Enter separate quantities in {l.unit}. Shop allocations are posted together. Sale, hold and scrap stay outside the shop balance.</p>
    <div className={grid}>
      {field('keep','General shop stock','number')}{field('planned','Planned repairs','number')}{field('spares','Critical spares','number')}
      {field('sell','Propose for sale','number')}{field('scrap','Retire / scrap','number')}{field('owner','Reviewer or next owner')}
    </div>
    <p role="status" className="rounded-md bg-muted p-3 font-medium">Shop {a.keep} · Sell {a.sell} · Hold {a.hold} · Scrap {a.scrap} {l.unit}</p>
    {l.expected!=null&&l.expected!==l.qty&&check('variance','I verified the count variance against the manifest')}
    <div className={grid}>
     {field('test','Inspection / tester / results')}{field('reason','Decision reason and next action')}
     {field('fit','Equipment, work order or shop need')}{field('manual','Manual / serial range evidence')}
     {field('replacement','Replacement cost per stock unit ($)','number')}
     {!l.item&&field('cost','New catalog unit cost ($)','number')}
    </div>
    {!l.item&&a.keep>0&&<>
      {check('create','Create a new catalog item using this SKU · '+(l.data.sku||'missing SKU'))}
      {check('replenish','Replenish this item when low (threshold 5)')}
    </>}
    {l.item&&a.keep>0&&check('rechecked','I reconciled any stock movements since the count')}
    {Number(d.sell)>0&&<>
      <h3 className="font-semibold">Listing economics · amounts for the entire sale lot</h3>
      <div className={grid}>
       {field('channel','Channel','text',['eBay','Local pickup','Bundle','Other'])}
       {field('comparison','Sold comparable / source')}{field('asof','Comparison date','date')}
       {field('confidence','Confidence','text',['','High','Medium','Low'])}
       {field('price','Expected sale ($)','number')}{field('floor','Price floor ($)','number')}
       {field('fees','Fees ($)','number')}{field('shipping','Seller shipping ($)','number')}
       {field('packing','Packing ($)','number')}{field('labour','Labor ($)','number')}
       {field('publicNotes','Public condition and test notes')}
      </div>
      <p>Estimated net · {dollars(a.net)}. Blank expenses are treated as zero. Compare pickup or bundling before approving.</p>
      {a.net<=0&&check('loss','I reviewed and accept the projected loss')}
    </>}
  </fieldset>
  {!l.approved_at?<div className={row}>
    <Button disabled={!!blocked||!w.online||w.busy} onClick={review}>Approve allocation</Button>
    {blocked&&<p className="text-sm">{blocked}</p>}
  </div>:<section className={panel}>
    <p>Approved {formatDateTime(l.approved_at)} · {l.sale_status}</p>
    {!!a.sell&&<>
      <Button variant="outline" onClick={packet}>Download listing draft</Button>
      <p className="text-sm">Add reviewed product photos separately. Internal evidence, costs, bin and floor are excluded. This draft does not publish a listing.</p>
      <div className={grid}>
       <Field label="Listing ID / reference" value={listing} onChange={setListing} disabled={l.sale_status!=='reserved'}/>
       <Field label="Actual net proceeds ($)" type="number" step="any" value={l.proceeds?.toString()??proceeds} onChange={setProceeds} disabled={l.sale_status!=='listed'}/>
      </div>
      <div className={row}>{transitions[l.sale_status]?.map(state=><Button key={state} variant="outline"
       disabled={w.busy||!w.online||(state==='listed'&&!listing.trim())||(state==='sold'&&!proceeds)}
       onClick={()=>send('sale',{state,listing,proceeds})}>Mark {state}</Button>)}</div>
    </>}
    {['none','reserved','returned','cancelled'].includes(l.sale_status)&&<>
     <Field label="Reversal reason" value={reason} onChange={setReason}/>
     <Button variant="outline" disabled={!reason.trim()||!w.online||w.busy}
      onClick={()=>{if(window.confirm('Reverse this receipt, remove its released shop units and return it to inspection?'))send('reverse',{reason});}}>Reverse for reinspection</Button>
    </>}
  </section>}
 </div>;
}
