import { del, get, update } from 'idb-keyval';

// Queue mutations must finish their localStorage write synchronously. Keep
// a working key in memory only. The persistent wrapping key is non-exportable.
interface KeyRecord {
  wrappingKey: CryptoKey;
  nonce: Uint8Array<ArrayBuffer>;
  wrapped: ArrayBuffer;
}

let active: { userId: string; key: Uint8Array } | null = null;
let generation = 0;
const keyId = (userId: string) => `equipqr:offline-key:v1:${userId}`;

export function lockOfflineStorage(): void {
  generation++;
  active?.key.fill(0);
  active = null;
}

export function hasOfflineKey(userId: string) {
  return active?.userId === userId;
}

export function offlineKey(userId: string): Uint8Array {
  if (!active || active.userId !== userId) throw new Error('Offline storage is locked');
  return active.key;
}

export async function unlockOfflineStorage(userId: string): Promise<boolean> {
  if (hasOfflineKey(userId)) return true;
  lockOfflineStorage();
  const ticket = generation;
  const id = keyId(userId);
  const additionalData = new TextEncoder().encode(id);
  let record = await get<KeyRecord>(id);
  if (!record) {
    const prefix = 'equipqr_offline_queue_' + userId + '_';
    if (Object.keys(localStorage).some(key => key.startsWith(prefix) &&
      localStorage.getItem(key)?.startsWith('eq1.'))) {
      throw new Error('Offline key unavailable. Existing changes preserved.');
    }
    const wrappingKey = await crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
    );
    const nonce = crypto.getRandomValues(new Uint8Array(12));
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    try {
      const wrapped = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: nonce, additionalData }, wrappingKey, bytes,
      );
      if (generation !== ticket) return false;
      // Another tab may already have won initialization. Always read back
      // the winner before encrypting anything, including on first use.
      await update<KeyRecord>(id, current => current ?? { wrappingKey, nonce, wrapped });
      record = await get<KeyRecord>(id);
    } finally {
      bytes.fill(0);
    }
  }
  if (!record) throw new Error('Offline key unavailable');
  const key = new Uint8Array(await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: record.nonce, additionalData }, record.wrappingKey, record.wrapped,
  ));
  if (generation !== ticket) {
    key.fill(0);
    return false;
  }
  active = { userId, key };
  return true;
}

export function forgetOfflineKey(userId: string): Promise<void> {
  return del(keyId(userId));
}
