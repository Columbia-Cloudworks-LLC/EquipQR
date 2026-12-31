import {arrayToCsv} from '@/utils/exportUtils';
import {allocation,variance,type Lot} from './model';
export function ownerCsv(title:string,lots:Lot[],date:string){
 return arrayToCsv(['Report date','Receipt','Source','Tote','Tag','SKU','Part','Condition','Serial','Intake bin','Shop positions','Unit','Expected',
   'Counted','Variance','Keep','Work orders','Critical spares','General','Sale allocation','Hold','Scrap','Fit evidence','Decision',
   'Responsible','Avoided cost','Sale channel','Comparison','Comparable date','Estimated net','Actual net','Sale status','Listing','Checked by','Approved by','Approval date','Label','Manufacturer','MPN','Expiry','Inspection','Test date','Missing','Manual / serial range','Confidence','Asking price','Floor','Expense detail','Pickup net','Bundle net'],
   lots.map(l=>{
     const a=allocation(l);
     const d=l.decision??{};
     return [date,title,l.container,l.data.tote,l.tag,l.data.sku,l.data.name,l.data.condition,l.data.serial,l.bin,
       Object.entries(l.positions).map(([b,n])=>b+' '+n).join(' / '),l.unit,l.expected,l.qty,variance(l),a.keep,d.planned,d.spares,d.keep,a.sell,a.hold,a.scrap,
       d.fit,d.reason,d.owner,d.replacement?a.avoided.toFixed(2):'',d.channel,d.comparison,d.asof,
       a.sell&&l.proceeds==null?a.net.toFixed(2):'',l.proceeds,l.sale_status,l.listing,l.counted_by,l.approved_by,l.approved_at,l.label,l.data.manufacturer,l.data.mpn,l.data.expiry,d.test,d.testedOn,d.missing,d.manual,d.confidence,d.price,d.floor,
       a.sell?['fees','shipping','packing','labour'].map(k=>k+' '+(d[k]||'unknown')).join(' / '):'',d.comparisonLocal,d.comparisonBundle].map(v=>String(v??''));
   }));
}
