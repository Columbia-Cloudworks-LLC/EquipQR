import { get, set, del, keys } from 'idb-keyval';
import { sealBytes, openBytes, opaqueHash, sealText, openText } from '@/lib/offlineCipher';
import { manualSchema, type Manual } from './manualFiles';

// Use the user/org read lifecycle for account and membership cleanup.
// No raw filenames, links, Drive IDs or PDF bytes are persisted unencrypted.
const prefix = (user:string,org:string,equipment:string) =>
  'equipqr:manuals:' + user + ':' + org + ':' + opaqueHash(equipment) + '-';
const key = (user:string,org:string,equipment:string,id:string) => prefix(user,org,equipment)+opaqueHash(id);
const lifetime = 7*24*60*60*1000;
type Saved = { info:string; pdf:Uint8Array };

export async function pinPdf(user:string,org:string,equipment:string,file:Manual,blob:Blob) {
  if (!file.path || file.driveId) throw new Error('Only shop copies can be saved offline.');
  const address=key(user,org,equipment,file.id);
  const bytes=new Uint8Array(await blob.arrayBuffer());
  await set(address,{
    info:sealText(user,address,JSON.stringify({ ...file, expires:Date.now()+lifetime })),
    pdf:sealBytes(user,address,new Uint8Array(bytes)),
  });
}
export function unpinPdf(user:string,org:string,equipment:string,id:string) {
  return del(key(user,org,equipment,id));
}
export async function savedPdfs(user:string,org:string,equipment:string,live?:Manual[]) {
  const files:Manual[]=[];
  for (const address of await keys()) {
    if (typeof address!=='string' || !address.startsWith(prefix(user,org,equipment))) continue;
    const record=await get<Saved>(address);
    if (!record) continue;
    const info=JSON.parse(openText(user,address,record.info));
    const file=manualSchema.parse(info);
    if (!(info.expires>Date.now()) || (live && !live.some(f=>f.id===file.id && f.path===file.path))) {
      await del(address);
    } else files.push(file);
  }
  return files;
}
export async function savedPdf(user:string,org:string,equipment:string,file:Manual) {
  const address=key(user,org,equipment,file.id);
  const record=await get<Saved>(address);
  if (record) {
    const info=JSON.parse(openText(user,address,record.info));
    if (info.expires>Date.now() && info.path===file.path) {
      return new Blob([openBytes(user,address,record.pdf)],{type:'application/pdf'});
    }
  }
  throw new Error('Reconnect to save this manual again.');
}
