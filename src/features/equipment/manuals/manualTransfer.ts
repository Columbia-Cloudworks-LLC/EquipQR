import { runExclusiveAcrossTabs } from '@/services/offlineQueueLock';
import { opaqueHash } from '@/lib/offlineCipher';
import type { Manual } from './manualFiles';

// Lock through the encrypted write. A waiting tab must see the first pin in
// IndexedDB before deciding whether it needs to fetch the same revision.
const queues=new Map<string,Promise<void>>();

export function revisionKey(user:string,org:string,file:Manual) {
  return 'equipqr-manual:'+opaqueHash(JSON.stringify([user,org,file.id,file.version,file.path]));
}

export async function withRevisionLock(name:string,work:()=>Promise<void>) {
  if (typeof navigator!=='undefined' && navigator.locks) {
    await navigator.locks.request(name,work);
    return;
  }
  // Same-tab serialization for browsers without Web Locks.
  const next=(queues.get(name)??Promise.resolve()).catch(()=>{}).then(work);
  queues.set(name,next);
  try { await next; }
  finally { if (queues.get(name)===next) queues.delete(name); }
}

export async function runPinSweep(user:string,org:string,work:()=>Promise<void>) {
  await runExclusiveAcrossTabs('equipqr-manual-sweep:'+opaqueHash(JSON.stringify([user,org])),work);
}
