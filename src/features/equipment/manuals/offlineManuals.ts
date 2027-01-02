import { revisionKey, runPinSweep, withRevisionLock } from './manualTransfer';
import { z } from 'zod';
import { del, get, keys, set, update } from 'idb-keyval';
import { sealBytes, openBytes, opaqueHash, sealText, openText } from '@/lib/offlineCipher';
import { listManuals, manualSchema, readPdf, type Manual } from './manualFiles';

// Keep the existing per-account cleanup prefix. Only encrypted metadata contains
// the equipment ID needed to refresh a pin away from its equipment page.
const shopPrefix = (user:string,org:string) => 'equipqr:manuals:' + user + ':' + org + ':';
const prefix = (user:string,org:string,equipment:string) => shopPrefix(user,org)+opaqueHash(equipment)+'-';
const key = (user:string,org:string,equipment:string,id:string) => prefix(user,org,equipment)+opaqueHash(id);
const lifetime = 7*24*60*60*1000;
// IndexedDB can read the metadata without copying large Blob contents into JS.
// Existing pins store the encrypted PDF as a byte array.
type Saved = { info:string; pdf:Blob | Uint8Array };

const metadata=manualSchema.extend({equipment:z.string().optional(),expires:z.number()});

function readInfo(user:string,address:string,record:Saved) {
  try {
    return metadata.parse(JSON.parse(openText(user,address,record.info)));
  } catch {
    // A damaged or unreadable entry must not block the other saved manuals.
    return undefined;
  }
}

async function encode(user:string,address:string,equipment:string,file:Manual,blob:Blob,expires:number):Promise<Saved> {
  const bytes=new Uint8Array(await blob.arrayBuffer());
  return {
    info:sealText(user,address,JSON.stringify({ ...file,equipment,expires })),
    pdf:new Blob([sealBytes(user,address,bytes)]),
  };
}

// These hints live for one sweep. They contain only addresses, never PDF
// bytes. Recheck the pin and its original expiry before every reuse.
// A null entry also keeps a failed transfer from being retried for every
// machine in this pass. The next check starts with a fresh map.
type Revisions = Map<string,string|null>;

function matches(pin:Manual,file:Manual) {
  return pin.id===file.id && pin.path===file.path && pin.version===file.version &&
    pin.size===file.size && !pin.driveId;
}

async function decode(user:string,address:string,record:Saved) {
  const bytes=record.pdf instanceof Blob ? new Uint8Array(await record.pdf.arrayBuffer()) : record.pdf;
  return new Blob([openBytes(user,address,bytes)],{type:'application/pdf'});
}

async function reusable(user:string,address:string,file:Manual) {
  const record=await get<Saved>(address);
  if (!record) return;
  const info=readInfo(user,address,record);
  if (!info || info.expires<=Date.now() || !matches(info,file)) return;
  try {
    const blob=await decode(user,address,record);
    if ((!file.size || blob.size===file.size) && await blob.slice(0,5).text()==='%PDF-') return blob;
  } catch {
    // An unreadable copy is never used to populate another machine.
  }
}

async function revisionPdf(user:string,org:string,file:Manual,hint?:string) {
  if (!file.path || file.driveId) throw new Error('Only shop copies can be saved offline.');
  if (hint) {
    const blob=await reusable(user,hint,file);
    if (blob) return blob;
  }
  const start=shopPrefix(user,org);
  const end='-'+opaqueHash(file.id);
  for (const candidate of await keys()) {
    if (typeof candidate!=='string' || !candidate.startsWith(start) || !candidate.endsWith(end)) continue;
    const blob=await reusable(user,candidate,file);
    if (blob) return blob;
  }
  const blob=await readPdf(file.path);
  if (file.size && blob.size!==file.size) throw new Error('Incomplete PDF');
  return blob;
}

export async function pinPdf(user:string,org:string,equipment:string,file:Manual,blob?:Blob) {
  if (!file.path || file.driveId) throw new Error('Only shop copies can be saved offline.');
  const address=key(user,org,equipment,file.id);
  const save=async (pdf:Blob)=>set(address,await encode(user,address,equipment,file,pdf,Date.now()+lifetime));
  if (blob) return save(blob);
  await withRevisionLock(revisionKey(user,org,file),async()=>{
    // A saved peer does not confer access to this equipment.
    const live=await listManuals(org,equipment);
    if (!live.some(f=>matches(f,file))) throw new Error('Manual changed. Refresh and try again.');
    await save(await revisionPdf(user,org,file));
  });
}
export function unpinPdf(user:string,org:string,equipment:string,id:string) {
  return del(key(user,org,equipment,id));
}

type Refresh = { signal:AbortSignal; revisions:Revisions };

async function refreshPin(user:string,org:string,address:string,equipment:string,record:Saved,
  file:Manual,expires:number,{signal,revisions}:Refresh) {
  const name=revisionKey(user,org,file);
  try {
    await withRevisionLock(name,async()=>{
      if (signal.aborted || expires<=Date.now() || (await get<Saved>(address))?.info!==record.info) return;
      const hint=revisions.get(name);
      if (hint===null) return;
      const blob=await revisionPdf(user,org,file,hint).catch(error=>{
        revisions.set(name,null);
        throw error;
      });
      if (signal.aborted) return;
      const replacement=await encode(user,address,equipment,file,blob,expires);
      // Unpin, account cleanup and fresher writes take priority over a slow transfer.
      await update<Saved>(address,current=>{
        if (signal.aborted || current?.info!==record.info || expires<=Date.now()) throw new Error('Pin changed');
        return replacement;
      });
      revisions.set(name,address);
    });
  } catch {
    // Keep the last usable copy and retry at the next online check.
  }
  const current=await get<Saved>(address);
  if (!current) return;
  const info=readInfo(user,address,current);
  if (info && info.expires>Date.now()) return manualSchema.parse(info);
}

async function readPins(user:string,org:string,equipment:string,addresses:string[],live?:Manual[],refresh?:Refresh) {
  const files:Manual[]=[];
  for (const address of addresses) {
    const record=await get<Saved>(address);
    if (refresh?.signal.aborted) break;
    if (!record) continue;
    const info=readInfo(user,address,record);
    if (!info) continue;
    const file=manualSchema.parse(info);
    const current=live?.find(f=>f.id===file.id);
    if (!(info.expires>Date.now()) || (live && (!current?.path || current.driveId))) {
      await del(address);
    } else if (refresh && current?.path && current.path!==file.path && current.version>=file.version) {
      const saved=await refreshPin(user,org,address,equipment,record,current,info.expires,refresh);
      if (saved) files.push(saved);
    } else files.push(file);
  }
  return files;
}

export async function savedPdfs(user:string,org:string,equipment:string,live?:Manual[]) {
  const start=prefix(user,org,equipment);
  const addresses=(await keys()).filter((a):a is string=>typeof a==='string' && a.startsWith(start));
  return readPins(user,org,equipment,addresses,live);
}

// Keep the list read independent of PDF transfers. Only look up pins for the
// changed files, so a partial list cannot evict any other saved manual.
export function refreshSavedPdfs(user:string,org:string,equipment:string,changed:Manual[],signal:AbortSignal) {
  const addresses=changed.map(file=>key(user,org,equipment,file.id));
  return readPins(user,org,equipment,addresses,changed,{signal,revisions:new Map()});
}

// Ask the normal per-machine endpoint for current access and published versions.
// A failed request is different from a successful list with a detached manual.
export async function refreshPinnedPdfs(user:string,org:string,known:{id:string}[],signal:AbortSignal) {
  await runPinSweep(user,org,()=>refreshShop(user,org,known,signal));
}

async function refreshShop(user:string,org:string,known:{id:string}[],signal:AbortSignal) {
  const revisions:Revisions=new Map();
  const start=shopPrefix(user,org);
  const pins=new Map<string,string[]>();
  let legacy:Map<string,string>|undefined;
  for (const address of await keys()) {
    if (signal.aborted) return;
    if (typeof address!=='string' || !address.startsWith(start)) continue;
    const record=await get<Saved>(address);
    if (!record) continue;
    const info=readInfo(user,address,record);
    if (!info) continue;
    let equipment:string|undefined=info.equipment;
    if (!equipment) {
      // Older pins have only the opaque machine key. Use the scoped offline fleet.
      legacy??=new Map(known.map(row=>[opaqueHash(row.id),row.id]));
      equipment=legacy.get(address.slice(start.length).split('-')[0]);
    }
    if (equipment && address===key(user,org,equipment,info.id)) {
      const group=pins.get(equipment)??[];
      group.push(address);
      pins.set(equipment,group);
    }
  }
  for (const [equipment,addresses] of pins) {
    if (signal.aborted) return;
    const live=await listManuals(org,equipment).catch(()=>undefined);
    if (live) await readPins(user,org,equipment,addresses,live,{signal,revisions});
  }
}

export async function savedPdf(user:string,org:string,equipment:string,file:Manual) {
  const address=key(user,org,equipment,file.id);
  const record=await get<Saved>(address);
  if (record) {
    const info=readInfo(user,address,record);
    if (info && info.expires>Date.now() && info.path===file.path) {
      return decode(user,address,record);
    }
  }
  throw new Error('Reconnect to save this manual again.');
}
