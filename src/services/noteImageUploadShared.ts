import { logger } from '@/utils/logger';
import {
  uploadImageToStorage,
  displayUrlForStoredPrivateImage,
  type StorageBucket,
} from '@/services/imageUploadService';
import { rollbackNoteImageAfterSigningFailure } from '@/services/noteImageSigningRollback';

export interface UploadedNoteImageRecord<TImage extends { id: string; file_url: string }> {
  record: TImage;
  storedPath: string;
}

export async function uploadFilesToNoteImageBucket<TImage extends { id: string; file_url: string }>(params: {
  bucket: StorageBucket;
  imagesTable: 'equipment_note_images' | 'work_order_images';
  images: File[];
  buildObjectKey: (file: File, index: number) => string;
  photoIds?: string[];
  insertImageRecord: (file: File, storedPath: string, photoId?: string) => Promise<TImage | null>;
  signDisplayUrls: (paths: string[]) => Promise<Array<string | null>>;
  /**
   * Rethrow the first upload or record failure instead of skipping that file.
   * Offline replay needs this: a skipped photo would be reported as synced and
   * its only local copy deleted.
   *
   * Also returns as soon as each file is stored and recorded, without signing
   * display URLs (`file_url` stays the stored path). Replay does not show the
   * image, and a signing failure after a durable upload must not look like a
   * failed upload — the retry would store the same photo twice.
   */
  throwOnFailure?: boolean;
}): Promise<TImage[]> {
  const insertedRecords: UploadedNoteImageRecord<TImage>[] = [];

  for (const [index, file] of params.images.entries()) {
    try {
      const id = params.photoIds?.[index];
      const key = params.buildObjectKey(file, index);
      const storedPath = id ? await uploadImageToStorage(params.bucket, key, file, { resumeNotePhoto: true })
        : await uploadImageToStorage(params.bucket, key, file);
      const imageRecord = await params.insertImageRecord(file, storedPath, id);
      if (!imageRecord) {
        if (params.throwOnFailure) throw new Error(`Failed to save photo record for ${file.name}`);
        continue;
      }
      insertedRecords.push({ record: imageRecord, storedPath });
    } catch (error) {
      logger.error('Error processing note image upload:', error);
      if (params.throwOnFailure) throw error;
    }
  }

  if (params.throwOnFailure) {
    return insertedRecords.map((entry) => entry.record);
  }

  const signedBatch =
    insertedRecords.length > 0
      ? await params.signDisplayUrls(insertedRecords.map((entry) => entry.record.file_url))
      : [];

  const uploadedImages: TImage[] = [];
  for (let i = 0; i < insertedRecords.length; i++) {
    const { record, storedPath } = insertedRecords[i];
    const displayUrl = displayUrlForStoredPrivateImage(signedBatch[i] ?? null, record.file_url);
    if (displayUrl != null) {
      uploadedImages.push({ ...record, file_url: displayUrl });
    } else {
      await rollbackNoteImageAfterSigningFailure({
        bucket: params.bucket,
        imagesTable: params.imagesTable,
        imageId: record.id,
        storedPath,
      });
    }
  }

  return uploadedImages;
}
