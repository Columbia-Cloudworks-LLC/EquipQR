/**
 * IndexedDB blob store for offline queue photo attachments.
 *
 * Blobs are stored outside the JSON localStorage queue so large images do
 * not blow the 50 KB/item JSON limit. Keys are scoped by user + org.
 */

import { openBytes, sealBytes } from '@/lib/offlineCipher';
import { get, set, del, keys, delMany, update } from 'idb-keyval';
import { logger } from '@/utils/logger';
import { toast } from 'sonner';
import { validateImageFile } from '@/services/imageUploadService';

const STORE_PREFIX = 'equipqr-offline-blob';

export interface OfflineBlobRecord {
  blob: Blob;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: number;
}

interface ProtectedPhoto {
  version: 1;
  encrypted: Uint8Array;
}

async function protectPhoto(userId: string, address: string, record: OfflineBlobRecord): Promise<ProtectedPhoto> {
  const { blob, ...metadata } = record;
  const header = new TextEncoder().encode(JSON.stringify(metadata));
  const length = new ArrayBuffer(4);
  new DataView(length).setUint32(0, header.length);
  const packed = new Blob([length, header, blob]);
  const bytes = typeof packed.arrayBuffer === 'function'
    ? await packed.arrayBuffer()
    : await new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(packed);
      });
  return { version: 1, encrypted: sealBytes(userId, address, new Uint8Array(bytes)) };
}

function recoverPhoto(userId: string, address: string, photo: ProtectedPhoto): File {
  const bytes = openBytes(userId, address, photo.encrypted);
  const offset = 4 + new DataView(bytes.buffer).getUint32(0);
  const info: Omit<OfflineBlobRecord, 'blob'> = JSON.parse(new TextDecoder().decode(bytes.subarray(4, offset)));
  return new File([bytes.subarray(offset)], info.fileName, {
    type: info.mimeType, lastModified: info.createdAt,
  });
}

export async function protectLegacyPhotos(userId: string, addresses: string[]): Promise<void> {
  for (const address of addresses) {
    if (!address.startsWith(`${STORE_PREFIX}:${userId}:`)) continue;
    const record = await get<OfflineBlobRecord | ProtectedPhoto>(address);
    if (!record || !('blob' in record)) continue;
    const protectedPhoto = await protectPhoto(userId, address, record);
    await update<OfflineBlobRecord | ProtectedPhoto>(address, current => {
      if (!current) throw new Error('Photo removed during upgrade');
      return 'blob' in current ? protectedPhoto : current;
    });
  }
}

export class OfflineBlobStoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OfflineBlobStoreError';
  }
}

function scopedPrefix(userId: string, orgId: string): string {
  return `${STORE_PREFIX}:${userId}:${orgId}:`;
}

function blobKey(userId: string, orgId: string, refId: string): string {
  return `${scopedPrefix(userId, orgId)}${refId}`;
}

/**
 * Persist image files for a queue item. Returns stable blob reference ids.
 */
export async function stageOfflineImages(
  userId: string,
  orgId: string,
  files: File[],
): Promise<string[]> {
  const refs: string[] = [];

  for (const file of files) {
    const refId = crypto.randomUUID();
    const key = blobKey(userId, orgId, refId);

    try {
      validateImageFile(file);
      await set(key, await protectPhoto(userId, key, {
        blob: file,
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        createdAt: Date.now(),
      }));
      refs.push(refId);
    } catch (error) {
      if (refs.length) {
        await deleteOfflineImageRefs(userId, orgId, refs);
      }
      if (error instanceof DOMException && error.name === 'QuotaExceededError') {
        toast.error('Photo storage full', {
          description:
            'Cannot save photos offline. Free device storage or sync when online. Your text note was not discarded.',
        });
        throw new OfflineBlobStoreError('IndexedDB quota exceeded while staging offline photos');
      }
      logger.error('Failed to stage offline photo blob', error);
      throw new OfflineBlobStoreError('Failed to stage offline photo');
    }
  }

  return refs;
}

/** Load staged blobs as File objects for replay upload. */
export async function loadOfflineImageFiles(
  userId: string,
  orgId: string,
  refIds: string[],
): Promise<File[]> {
  const files: File[] = [];

  for (const refId of refIds) {
    const address = blobKey(userId, orgId, refId);
    const record = await get<OfflineBlobRecord | ProtectedPhoto>(address);
    if (!record) throw new OfflineBlobStoreError(`Missing offline photo blob: ${refId}`);
    const photo = 'blob' in record ? await protectPhoto(userId, address, record) : record;
    files.push(recoverPhoto(userId, address, photo));
  }

  return files;
}

/** Best-effort cleanup after a queue item (and its blobs) syncs or is removed. */
export async function deleteOfflineImageRefs(
  userId: string,
  orgId: string,
  refIds: string[],
): Promise<void> {
  await Promise.all(
    refIds.map(async (refId) => {
      try {
        await del(blobKey(userId, orgId, refId));
      } catch {
        // best-effort
      }
    }),
  );
}

/** Remove all blobs for a user across every org scope (sign-out cleanup). */
export async function clearOfflineBlobsForUser(userId: string): Promise<void> {
  const prefix = `${STORE_PREFIX}:${userId}:`;
  try {
    const allKeys = await keys<IDBValidKey>();
    const scoped = allKeys.filter(
      (k): k is string => typeof k === 'string' && k.startsWith(prefix),
    );
    if (scoped.length) {
      await delMany(scoped);
    }
  } catch {
    // best-effort
  }
}
