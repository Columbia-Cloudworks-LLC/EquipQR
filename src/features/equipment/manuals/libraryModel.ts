import { z } from 'zod';
import { supabase } from '@/integrations/supabase/client';
import { categorySchema, libraryAction } from './manualFiles';
import { inboxSchema, type Inbox, type Selection } from '@/features/private-evidence/intake';

const model = z.object({ make:z.string(), model:z.string() });
const machine = model.extend({
  id:z.string(), name:z.string(), serial:z.string(), team:z.string(), teamId:z.string().nullable(),
});
const version = z.object({
  version:z.number(), path:z.string(), hash:z.string().nullable(), size:z.number(), created:z.string(),
});
const document = z.object({
  id:z.string(), name:z.string(), category:categorySchema, driveId:z.string().nullable(),
  revision:z.number(), versions:version.array(), models:model.array(), automatic:z.boolean(),
  released:machine.pick({id:true,name:true,serial:true}).array().optional(),
  // false = directly attached, true = expressly excluded, absent = use rule.
  assignments:z.record(z.string(),z.boolean()),
});
const catalog = z.object({ catalogStamp:z.string().optional(), documents:document.array(), machines:machine.array() });
export type Machine = z.infer<typeof machine>;
export type Model = z.infer<typeof model>;
export type Document = z.infer<typeof document>;
export type ManualCatalog = z.infer<typeof catalog>;
export const loadCatalog = async (org:string) => catalog.parse(await libraryAction(org,'catalog'));

// Match the catalog's active fleet. An exact count catches removals, and the
// latest update catches make/model edits even when the count stays the same.
export async function loadFleetStamp(org:string) {
  const {data,count,error} = await supabase.from('equipment').select('id,updated_at',{count:'exact'})
    .eq('organization_id',org).is('service_released_at',null)
    .order('updated_at',{ascending:false}).order('id').limit(1);
  if (error) throw error;
  const latest = data[0];
  return {count,stamp:[count,latest?.id,latest?.updated_at].join('/')};
}

// Use the same comparison for the Drive counter and the catalog watcher.
// A Drive source wins over a same-content copy filed under another document.
export function pendingDriveFiles(items:Inbox['items'],catalog:ManualCatalog) {
  const bySource=new Map(catalog.documents.filter(doc=>doc.driveId).map(doc=>[doc.driveId,doc.versions[0]?.hash]));
  const hashes=new Set(catalog.documents.map(doc=>doc.versions[0]?.hash));
  return items.filter(item=>bySource.has(item.id) ? bySource.get(item.id)!==item.hash : !hashes.has(item.hash));
}

// Status belongs to the shop's folder connection, never to the crew's PDF.
const manualInbox = inboxSchema.extend({
  missing:z.array(z.string()).default([]), catalogStamp:z.string().nullish(),
});
export const loadInbox = async (org:string,statusOnly=false) =>
  manualInbox.parse(await libraryAction(org,'inbox',statusOnly ? {statusOnly:true} : {}));

const lower = (s:string) => s.trim().toLowerCase();
export const modelKey = (item:Model) => JSON.stringify([lower(item.make),lower(item.model)]);
export const sameModel = (a:Model,b:Model) => modelKey(a) === modelKey(b);
export const matches = (doc:Document,m:Machine) => doc.models.some(r => sameModel(r,m));
export const assigned = (doc:Document,m:Machine) => Object.hasOwn(doc.assignments,m.id)
  ? !doc.assignments[m.id] : doc.automatic && matches(doc,m);
export const attachmentCount = (doc:Document,machines:Machine[]) =>
  machines.filter(m=>assigned(doc,m)).length + (doc.released?.length ?? 0);
export const suggested = (doc:Document,m:Machine) =>
  !doc.automatic && !Object.hasOwn(doc.assignments,m.id) && matches(doc,m);

export function distinctModels(machines:Model[]) {
  return [...new Map(machines.filter(m => m.make && m.model).map(m =>
    [modelKey(m),{ make:m.make, model:m.model }])).values()]
    .sort((a,b) => (a.make+' '+a.model).localeCompare(b.make+' '+b.model));
}

const clean = (value:string) => ' ' + lower(value).replace(/[^\p{L}\d]+/gu,' ').trim() + ' ';
function has(text:string, value:string) {
  const token = clean(value);
  return token.trim().length >= 2 && text.includes(token);
}

// Only suggest complete model tokens. A bare model shared by manufacturers
// is ambiguous. A unique serial number is more specific than any model.
export function suggestMachines(input:Selection,machines:Machine[]) {
  function candidates(source:string) {
    const text = clean(source);
    const bySerial = machines.filter(m => m.serial.length>=4 && has(text,m.serial));
    if (bySerial.length===1) return bySerial;
    const byModel = machines.filter(m => has(text,m.model));
    const byMake = byModel.filter(m => has(text,m.make));
    if (byMake.length) return byMake;
    return new Set(byModel.map(modelKey)).size===1 ? byModel : [];
  }
  const metadata = candidates(input.name+' '+(input.item?.path ?? ''));
  return (metadata.length ? metadata : candidates(input.text ?? '')).map(m=>m.id);
}

export function sourceMatch(input:Selection, documents:Document[]) {
  const source = documents.find(d => input.driveId && d.driveId===input.driveId);
  if (source && input.hash && source.versions[0]?.hash!==input.hash) return { publish:source };
  const duplicate = source ?? documents.find(d => input.hash && d.versions[0]?.hash===input.hash);
  return { duplicate };
}

export const unique = (ids:string[]) => Array.from(new Set(ids));
