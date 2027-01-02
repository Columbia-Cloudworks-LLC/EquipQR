import { toast } from 'sonner';
import type { QueuedNoteCreateResult } from '@/components/common/noteSubmitTypes';
import type { NoteCreateMutationInput } from '@/components/common/noteCreateMutationTypes';
import { logger } from '@/utils/logger';

export type { NoteCreateMutationInput };

/** Offline saves stage photos in the local queue. Online uploads can report partial results. */
export async function runOfflineAwareNoteCreate<TData>(options: {
  input: NoteCreateMutationInput;
  organizationId: string | undefined;
  userId: string | undefined;
  offlineCreate: (
    input: NoteCreateMutationInput,
  ) => Promise<{ queuedOffline: true; hadImages: boolean } | { queuedOffline: false; data: TData }>;
  onlineCreate: (input: NoteCreateMutationInput) => Promise<TData>;
  requireOrganization?: boolean;
}): Promise<{ queuedOffline: true; hadImages: boolean } | { queuedOffline: false; data: TData }> {
  const { input, organizationId, userId, offlineCreate, onlineCreate, requireOrganization = true } = options;

  if (requireOrganization && !organizationId) {
    throw new Error('No active organization selected');
  }

  if (shouldUseOfflineNotePath(input.images) && organizationId && userId) {
    return offlineCreate(input);
  }

  const data = await onlineCreate(input);
  return { queuedOffline: false, data };
}

export function shouldUseOfflineNotePath(images: File[]): boolean {
  return !navigator.onLine || images.length === 0;
}

export function showQueuedNoteCreateToasts(hadImages: boolean): void {
  toast.success(
    hadImages
      ? 'Note and photos saved offline. They will sync when you reconnect.'
      : 'Note saved offline — will sync when you reconnect.',
  );
}

export function handleNoteCreateMutationSuccess(
  result: unknown,
  options: {
    onQueuedOffline: (hadImages: boolean) => void;
    onOnlineSuccess: () => void;
    resetForm: () => void;
  },
): void {
  const queued =
    typeof result === 'object' &&
    result !== null &&
    'queuedOffline' in result &&
    (result as QueuedNoteCreateResult).queuedOffline;

  if (queued) {
    const hadImages =
      typeof result === 'object' &&
      result !== null &&
      'hadImages' in result &&
      Boolean((result as QueuedNoteCreateResult & { hadImages?: boolean }).hadImages);
    options.onQueuedOffline(hadImages);
  } else {
    options.onOnlineSuccess();
  }

  options.resetForm();
}

export function createNoteCreateMutationCallbacks(options: {
  onQueuedOffline: (hadImages: boolean) => void;
  onOnlineSuccess: () => void;
  resetForm: () => void;
}) {
  return {
    onSuccess: (result: unknown) => handleNoteCreateMutationSuccess(result, options),
    onError: (error: unknown) => {
      logger.error('Failed to create note', error);
      toast.error('Failed to create note');
    },
  };
}
