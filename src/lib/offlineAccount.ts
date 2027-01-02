import { keys, delMany } from 'idb-keyval';
import { clearOfflineBlobsForUser, protectLegacyPhotos } from '@/services/offlineBlobStore';
import { OfflineQueueService } from '@/services/offlineQueueService';
import { isSealed, sealText } from './offlineCipher';
import { forgetOfflineKey, lockOfflineStorage, unlockOfflineStorage } from './offlineKeys';

const queuePrefix = (userId: string) => `equipqr_offline_queue_${userId}_`;
const teamPrefix = (userId: string) => `equipqr_offline_team_scope_${userId}_`;
const manualPrefix = (userId: string) => 'equipqr:manuals:' + userId + ':';
const readPrefix = (userId: string) => `equipqr:tq:${userId}:`;
const addresses = async () => (await keys()).filter((key): key is string => typeof key === 'string');

async function prepare(userId: string) {
  if (!await unlockOfflineStorage(userId)) return;
  const prefix = queuePrefix(userId);
  for (const address of Object.keys(localStorage)) {
    if (address.startsWith(prefix)) {
      // Upgrade and check every organization, including ones not open now.
      new OfflineQueueService(userId, address.slice(prefix.length)).getAll();
    } else if (address.startsWith(teamPrefix(userId))) {
      const raw = localStorage.getItem(address);
      if (raw && !isSealed(raw)) localStorage.setItem(address, sealText(userId, address, raw));
    }
  }
  const saved = await addresses();
  const legacyReads = saved.filter(key => key.startsWith(readPrefix(userId)) && !key.includes('-v1-receiving-') && !/-v1-[0-9a-f]{64}$/.test(key));
  if (legacyReads.length) await delMany(legacyReads);
  await protectLegacyPhotos(userId, saved);
}

async function signOut(userId: string) {
  const reads = (await addresses()).filter(key => key.startsWith(readPrefix(userId)) || key.startsWith(manualPrefix(userId)));
  if (reads.length) await delMany(reads);
  for (const address of Object.keys(localStorage)) {
    if (address.startsWith(teamPrefix(userId)) ||
      (address.startsWith('equipqr_offline_data_') && address.includes(`_${userId}_`))) {
      localStorage.removeItem(address);
    }
  }
  // Losing an unsent attachment or its only key is irreversible. Treat
  // damaged queues and interrupted syncs as pending, including in other orgs.
  if (Object.keys(localStorage).some(key => key.startsWith(queuePrefix(userId)))) return;
  if ((await addresses()).some(key => key.startsWith(`equipqr:receiving:${userId}:`))) return;
  await Promise.all([clearOfflineBlobsForUser(userId), forgetOfflineKey(userId)]);
}

let account: string | null = null;
let transition = Promise.resolve();
let failed = false;

// Serialize a fast sign-out/sign-in and share a single startup across mounts.
export function activateOfflineAccount(userId: string | null): Promise<void> {
  if (account === userId && !failed) return transition;
  // A retry must not run sign-out cleanup against the same unsynced queue.
  const previous = account === userId ? null : account;
  failed = false;
  account = userId;
  lockOfflineStorage();
  const next: Promise<void> = transition.catch(() => {}).then(async () => {
    if (previous) await signOut(previous);
    if (userId && account === userId) await prepare(userId);
  }).catch((error: unknown) => {
    // Do not leave a partially prepared account unlocked or memoize a
    // transient IndexedDB failure forever. A newer transition owns its key.
    if (transition === next) {
      lockOfflineStorage();
      failed = true;
    }
    throw error;
  });
  transition = next;
  return next;
}

/** Only a fresh membership response can retire read caches. Pending writes and photos remain recoverable. */
export async function purgeRemovedOrganizationReads(userId: string, organizations: string[]) {
  const allowed = new Set(organizations);
  const prefix = readPrefix(userId);
  const removed = (await addresses()).filter(key => {
    if (key.startsWith(manualPrefix(userId))) return !allowed.has(key.slice(manualPrefix(userId).length).split(':')[0]);
    if (!key.startsWith(prefix)) return false;
    const org = key.slice(prefix.length).split('-v1-')[0];
    return org !== 'user' && !allowed.has(org);
  });
  if (removed.length) await delMany(removed);
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(teamPrefix(userId)) && !allowed.has(key.slice(teamPrefix(userId).length))) {
      localStorage.removeItem(key);
    }
  }
}
