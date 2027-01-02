/**
 * Offline Queue Processor — V2
 *
 * Re-executes queued work order mutations when the device comes back online.
 *
 * V2 improvements:
 * - Session refresh guard (handles 8+ hour offline periods)
 * - Queue compaction before processing (merges duplicate updates)
 * - Field-level conflict resolution for updates (LWW per field)
 * - Server-wins strategy for status transitions
 * - Sequential FIFO processing to preserve causality
 *
 * @see https://github.com/Columbia-Cloudworks-LLC/EquipQR/issues/536
 */

import type { QueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { addInventoryItemToGroup } from '@/features/inventory/services/partAlternatesService';
import { WorkOrderService } from '@/features/work-orders/services/workOrderService';
import { editOrderInspection, syncWorkOrderOfflineUpdate, writeOrderStatus } from './offlineQueueWorkOrderUpdate';
import { logger } from '@/utils/logger';
import { getErrorMessage } from '@/utils/errorHandling';
import { invalidateOfflineSyncQueries } from './offlineQueueInvalidation';
import { ensureActiveOfflineSession } from './offlineQueueSession';
import type {
  OfflineQueueItem,
  OfflineQueueEnqueueInput,
  OfflineQueueCreateItem,
  OfflineQueueUpdateItem,
  OfflineQueueStatusItem,
  OfflineQueueWorkOrderNoteItem,
  OfflineQueueEquipmentCreateItem,
  OfflineQueueEquipmentCreateFullItem,
  OfflineQueueEquipmentUpdateItem,
  OfflineQueueEquipmentHoursItem,
  OfflineQueueEquipmentNoteItem,
  OfflineQueuePMInitItem,
  OfflineQueuePMUpdateItem,
  OfflineQueuePMDeleteItem,
  OfflineQueueEquipmentScanItem,
  OfflineQueueTeamCreateItem,
  MeterReceipt,
  OfflineQueueInventoryCreateItem,
  OfflineQueueInventoryUpdateItem,
  OfflineQueueInventoryAdjustItem,
  OfflineCharge,
  OfflineQueueInventoryDeleteItem,
} from './offlineQueueService';
import { recordCharge } from './workOrderCharge';
import {
  adjustInventoryWithReceipt,
  createInventoryItem,
  deleteInventoryItem,
  updateInventoryItem,
} from '@/features/inventory/services/inventoryService';
import { OfflineQueueService } from './offlineQueueService';
import { EquipmentService } from '@/features/equipment/services/EquipmentService';
import { updateEquipmentWorkingHours } from '@/features/equipment/services/equipmentWorkingHoursService';
import { SyncConflictError } from './SyncConflictError';
import {
  createEquipmentNoteWithImages,
  uploadEquipmentNoteImage,
} from '@/features/equipment/services/equipmentNotesService';
import {
  createWorkOrderNoteWithImages,
  setWorkOrderPrimaryImage,
  uploadWorkOrderNoteImage,
} from '@/features/work-orders/services/workOrderNotesService';
import {
  createPM,
  isPMTemplateReset,
  updatePM,
  deletePM,
} from '@/features/pm-templates/services/preventativeMaintenanceService';
import { initialChecklist } from '@/features/pm-templates/services/initialChecklist';
import { requireAuthClaims } from '@/lib/authClaims';
import { insertOfflineScan } from '@/features/equipment/services/equipmentQRPermissions';
import { OfflineReplayContext } from './offlineQueueReplayContext';
import {
  cleanupQueueItemBlobs,
  loadQueueItemImageFiles,
} from './offlineQueueProcessorImages';
import { buildWorkOrderStatusUpdatePayload } from '@/features/work-orders/utils/workOrderUpdatePayload';
import {
  parseOfflineEquipPlaceholder,
  parseOfflinePmPlaceholder,
  parseOfflineWorkOrderPlaceholder,
} from './offlineQueuePlaceholders';

/**
 * Most items replayed in one sync run. A queue built up over days without
 * signal drains in runs of this size so a single run stays short, progress is
 * saved between runs, and the device is not asked to do everything at once.
 */
export const OFFLINE_SYNC_BATCH_SIZE = 50;

// ─── Connectivity failures ───────────────────────────────────────────────────

const CONNECTIVITY_ERROR_PATTERN = /Failed to fetch|Load failed|NetworkError|ERR_INTERNET|ERR_NETWORK|net::/i;

/**
 * True when a replay failed because the request never reached the server.
 * Deliberately narrower than `isNetworkError`, which also matches the generic
 * "Operation failed" message services use for server-side rejections — those
 * must keep counting toward the retry limit or they would block the queue.
 */
function isConnectivityFailure(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  return CONNECTIVITY_ERROR_PATTERN.test(getErrorMessage(error));
}

const BLOCKED_BY_FAILED_PARENT_MESSAGE =
  'Waiting on an earlier offline change that failed to sync. Retry after resolving it.';

/** Queue item ids that the placeholder ids inside `value` still point at. */
function collectUnresolvedParentIds(
  value: unknown,
  replay: OfflineReplayContext,
  found: Set<string> = new Set(),
): Set<string> {
  if (typeof value === 'string') {
    const equipParent = parseOfflineEquipPlaceholder(value);
    if (equipParent && replay.resolveEquipmentId(value) === value) found.add(equipParent);
    const pmParent = parseOfflinePmPlaceholder(value);
    if (pmParent && replay.resolvePmId(value) === value) found.add(pmParent);
    const workOrderParent = parseOfflineWorkOrderPlaceholder(value);
    if (workOrderParent && replay.resolveWorkOrderId(value) === value) found.add(workOrderParent);
  } else if (Array.isArray(value)) {
    value.forEach(entry => collectUnresolvedParentIds(entry, replay, found));
  } else if (value && typeof value === 'object') {
    Object.values(value).forEach(entry => collectUnresolvedParentIds(entry, replay, found));
  }
  return found;
}

// ─── Equipment create idempotency ────────────────────────────────────────────

type EquipmentCreateQueueItem =
  | OfflineQueueEquipmentCreateItem
  | OfflineQueueEquipmentCreateFullItem;

/** Legacy payloads may still carry syncedEquipmentId inside payload. */
function getSyncedEquipmentId(item: EquipmentCreateQueueItem): string | undefined {
  const legacy = (item.payload as { syncedEquipmentId?: string }).syncedEquipmentId;
  return item.syncedEquipmentId ?? legacy;
}

function persistSyncedEquipmentId(
  item: EquipmentCreateQueueItem,
  serverId: string,
  queueService: OfflineQueueService,
  revision: string,
): void {
  const persisted = queueService.updateSyncedEquipmentId(item.id, serverId, revision);
  if (!persisted) {
    throw new Error(
      'Equipment was created on the server but the offline idempotency marker could not be saved. Retry sync after refreshing the page.',
    );
  }
  item.syncedEquipmentId = serverId;
  item.syncedEquipmentRevision = revision;
}

// ─── Resumable photo replay ──────────────────────────────────────────────────

type PhotoQueueItem =
  | OfflineQueueCreateItem
  | OfflineQueueWorkOrderNoteItem
  | OfflineQueueEquipmentNoteItem;

/** Save replay progress on the item (in memory and in storage) without moving it in the queue. */
function savePhotoProgress(
  item: PhotoQueueItem,
  queueService: OfflineQueueService,
  progress: Partial<PhotoQueueItem['payload']>,
): void {
  if (!queueService.updatePayload(item.id, progress, { syncBookkeeping: true })) {
    throw new Error('Could not persist offline photo progress. Retry when space is available.');
  }
  Object.assign(item.payload, progress);
}

/** Create the note once; a retried replay reuses the note it already made. */
async function ensureSyncedNote(
  item: PhotoQueueItem,
  queueService: OfflineQueueService,
  createNote: () => Promise<{ id: string }>,
): Promise<string> {
  if (item.payload.syncedNoteId) return item.payload.syncedNoteId;
  const note = await createNote();
  savePhotoProgress(item, queueService, { syncedNoteId: note.id });
  return note.id;
}

/**
 * Upload the item's photos one at a time, recording each success. Throws on
 * the first photo that does not upload so the item stays queued with its
 * local copies; the next run continues from that photo.
 */
async function uploadPendingPhotos(
  item: PhotoQueueItem,
  queueService: OfflineQueueService,
  uploadOne: (file: File, photoId: string) => Promise<{ id: string }>,
): Promise<void> {
  const uploaded = new Set(item.payload.uploadedBlobKeys ?? []);
  const refs = item.payload.imageRefs ?? [];
  const ids = item.payload.photoIds ?? refs.map(() => crypto.randomUUID());
  if (refs.length && !item.payload.photoIds) savePhotoProgress(item, queueService, { photoIds: ids });
  for (const [index, ref] of refs.entries()) {
    if (uploaded.has(ref.blobKey)) continue;
    const [file] = await loadQueueItemImageFiles(item.userId, item.organizationId, [ref]);
    const image = await uploadOne(file, ids[index]);
    uploaded.add(ref.blobKey);
    savePhotoProgress(item, queueService, {
      uploadedBlobKeys: [...uploaded],
      ...(item.type === 'work_order_create' && !item.payload.creationPrimaryImageId
        ? { creationPrimaryImageId: image.id }
        : {}),
    });
  }
}

// A pre-upgrade operation may have been sent without an operation id. Guessing
// whether another matching ledger entry was ours could silently drop a sale.
const REVIEW_LEGACY_STOCK = 'An earlier app version may have changed stock. Check the ledger and work order before removing this change.';

// Part creation already has a server receipt. A retry must also reuse the
// group id and membership if the response was lost after either write.
async function replayPartGroup(item: OfflineQueueInventoryCreateItem): Promise<void> {
  const { pendingGroupId, itemId, formData } = item.payload;
  if (!pendingGroupId) return;

  const { data: group, error } = await supabase.from('part_alternate_groups')
    .select('id, name, created_by')
    .eq('organization_id', item.organizationId)
    .eq('id', pendingGroupId)
    .maybeSingle();
  if (error) throw error;

  if (formData.alternateGroupMode === 'new' && formData.newAlternateGroupName) {
    const name = formData.newAlternateGroupName.trim();
    if (group && (group.created_by !== item.userId || group.name !== name)) {
      throw new Error('The alternate group changed. Review the part before retrying.');
    }
    if (!group) {
      const { error: createError } = await supabase.from('part_alternate_groups').insert({
        id: pendingGroupId, organization_id: item.organizationId, created_by: item.userId,
        name, status: 'unverified',
      });
      if (createError) throw createError;
    }
  } else if (formData.alternateGroupMode !== 'existing' || !group || group.id !== formData.alternateGroupId) {
    throw new Error('The selected alternate group is unavailable. Review the part before retrying.');
  }
  await addInventoryItemToGroup(pendingGroupId, itemId);
}

async function replayCharge(item: OfflineCharge, replay: OfflineReplayContext, queue: OfflineQueueService) {
  if (item.type === 'work_order_part_use' &&
      (item.payload.stockDeducted || item.payload.lastMovementBeforeReplay !== undefined)) {
    throw new Error(REVIEW_LEGACY_STOCK);
  }
  if (!item.payload.submitted && !queue.updatePayload(item.id, { submitted: true }, { syncBookkeeping: true })) {
    throw new Error('Unable to record pending charge');
  }
  const stock = await recordCharge(item.organizationId, {
    ...item.payload, workOrderId: replay.resolveWorkOrderId(item.payload.workOrderId),
  });
  return { success: true, stock };
}


// ─── Conflict info ───────────────────────────────────────────────────────────

export interface ConflictInfo {
  workOrderId: string;
  type: 'field_conflict' | 'status_conflict';
  details: string;
}

// ─── Handler map ─────────────────────────────────────────────────────────────

type QueueItemHandler<T extends OfflineQueueItem = OfflineQueueItem> = (
  item: T,
  replay: OfflineReplayContext,
  queueService: OfflineQueueService,
) => Promise<{
  success: boolean;
  conflict?: ConflictInfo;
  followUpItems?: OfflineQueueEnqueueInput[];
  revision?: string;
  meter?: MeterReceipt;
  inspection?: Awaited<ReturnType<typeof editOrderInspection>>;
  stock?: Pick<MeterReceipt, 'previousRevision' | 'savedRevision'>;
}>;

const syncEquipmentCreate: QueueItemHandler<OfflineQueueEquipmentCreateItem | OfflineQueueEquipmentCreateFullItem> =
  async (item, replay, queueService) => {
    const existingId = getSyncedEquipmentId(item);
    if (existingId) {
      replay.registerEquipment(item.id, existingId, queueService, item.syncedEquipmentRevision);
      return { success: true };
    }
    const create = () => {
      if (item.type === 'equipment_create') {
        const { requestId, ...payload } = item.payload;
        return EquipmentService.createQuick(item.organizationId, payload, requestId ?? item.id);
      }
      const { requestId, ...payload } = item.payload;
      return EquipmentService.create(item.organizationId, payload, requestId ?? item.id);
    };
    const result = await create();
    if (!result.success || !result.data) throw new Error(result.error || 'Sync failed: equipment create');
    const serverId = String(result.data.id);
    // Both timestamps default to the same transaction time on insert. On
    // duplicate delivery updated_at may belong to a later, unrelated edit.
    const revision = result.data.created_at ?? result.data.updated_at;
    persistSyncedEquipmentId(item, serverId, queueService, revision);
    replay.registerEquipment(item.id, serverId, queueService, revision);
    return { success: true };
  };

function createHandlerMap(): Record<OfflineQueueItem['type'], QueueItemHandler<never>> {
  return {
  work_order_create: (async (item: OfflineQueueCreateItem, replay, queueService) => {
    const claims = await requireAuthClaims('Session expired — please sign in again');

    const service = new WorkOrderService(item.organizationId);
    const payload = item.payload;
    const resolvedEquipmentId = replay.resolveEquipmentId(payload.equipmentId);

    let workOrderId = payload.syncedWorkOrderId;

    if (!workOrderId) {
      const assigneeId = payload.assigneeId;
      let status: 'submitted' | 'assigned' = 'submitted';
      if (assigneeId) {
        status = 'assigned';
      }

      const response = await service.create({
        id: payload.requestId ?? item.id,
        title: payload.title,
        description: payload.description,
        equipment_id: resolvedEquipmentId,
        priority: payload.priority,
        due_date: payload.dueDate,
        due_date_has_time: payload.dueDateHasTime ?? false,
        estimated_hours: payload.estimatedHours,
        assignee_id: assigneeId,
        status,
        created_by: claims.sub,
        has_pm: payload.hasPM || false,
      });

      if (!response.success || !response.data?.id) {
        throw new Error(response.error || 'Sync failed: work order create');
      }

      workOrderId = response.data.id;
      savePhotoProgress(item, queueService, {
        syncedWorkOrderId: workOrderId, creationRevision: response.data.updated_at,
      });
    }

    if (payload.imageRefs?.length && !payload.creationImagesSynced) {
      const creationWorkOrderId = workOrderId;
      const noteId = await ensureSyncedNote(item, queueService, () =>
        createWorkOrderNoteWithImages(
          creationWorkOrderId,
          payload.creationPhotoNote ?? 'Photos attached when this work order was created.',
          0,
          false,
          [],
          item.organizationId,
          undefined, item.payload.noteRequestId ?? item.id,
        ),
      );
      await uploadPendingPhotos(item, queueService, (file, photoId) =>
        uploadWorkOrderNoteImage(creationWorkOrderId, noteId, file, item.organizationId, photoId),
      );
      const revision = item.payload.creationPrimaryImageId
        ? await setWorkOrderPrimaryImage(
            creationWorkOrderId, item.organizationId, item.payload.creationPrimaryImageId, payload.creationRevision,
          )
        : undefined;
      savePhotoProgress(item, queueService, {
        creationImagesSynced: true, creationRevision: revision ?? payload.creationRevision,
      });
    }
    // Keep dependents on the placeholder until the primary image write is acknowledged.
    replay.registerWorkOrder(item.id, workOrderId, queueService, payload.creationRevision);

    // A template failure retries the checklist without creating the order twice.
    if (payload.hasPM && resolvedEquipmentId) {
      try {
        const { checklistData, notes } = await initialChecklist(item.organizationId, payload.pmTemplateId);
        const pmRecord = await createPM({
          workOrderId,
          equipmentId: resolvedEquipmentId,
          organizationId: item.organizationId,
          checklistData,
          notes,
          templateId: payload.pmTemplateId,
        }, item.id);

        if (pmRecord?.id) {
          replay.registerPm(item.id, pmRecord.id, queueService, pmRecord.created_at ?? pmRecord.updated_at);
        }

        if (!pmRecord) {
          logger.warn(
            `PM init returned null during offline sync for work order ${workOrderId}; ` +
              're-queuing pm_init for retry.',
          );
          return {
            success: true,
            followUpItems: [
              {
                type: 'pm_init' as const,
                organizationId: item.organizationId,
                userId: claims.sub,
                payload: {
                  workOrderId,
                  equipmentId: resolvedEquipmentId,
                  templateId: payload.pmTemplateId,
                  placeholderParentId: item.id,
                },
              } as OfflineQueueEnqueueInput,
            ],
          };
        }
      } catch (pmError) {
        // The work order itself succeeded; re-queue a pm_init so the PM
        // checklist is retried independently rather than lost on transient failure.
        logger.warn(
          `PM init failed during offline sync for work order ${workOrderId}; ` +
            'a pm_init item has been re-queued for retry.',
          pmError,
        );
        return {
          success: true,
          followUpItems: [
            {
              type: 'pm_init' as const,
              organizationId: item.organizationId,
              userId: claims.sub,
              payload: {
                workOrderId,
                equipmentId: resolvedEquipmentId,
                templateId: payload.pmTemplateId,
                placeholderParentId: item.id,
              },
            } as OfflineQueueEnqueueInput,
          ],
        };
      }
    }

    return { success: true };
  }) as QueueItemHandler<never>,

  work_order_update: (async (item: OfflineQueueUpdateItem, replay) => {
    const { workOrderId, data, changedFields, serverUpdatedAt, serverSnapshot, inspection } = item.payload;
    if (inspection) {
      const saved = await editOrderInspection(item.organizationId, replay.resolveWorkOrderId(workOrderId),
        data, serverUpdatedAt, inspection, item.payload.requestId ?? item.id);
      return { success: true, revision: saved.updated_at, inspection: saved };
    }
    return syncWorkOrderOfflineUpdate(
      item.organizationId,
      replay.resolveWorkOrderId(workOrderId),
      data,
      {
        changedFields,
        serverUpdatedAt,
        serverSnapshot,
        requestId: item.payload.requestId ?? item.id,
      },
    );
  }) as QueueItemHandler<never>,

  work_order_status: (async (item: OfflineQueueStatusItem, replay) => {
    const { workOrderId, newStatus, assigneeId, serverUpdatedAt, acceptance } = item.payload;
    const id = replay.resolveWorkOrderId(workOrderId);
    const conflict = {
      success: false,
      conflict: { workOrderId: id, type: 'status_conflict' as const,
        details: 'Work order status or assignment changed. Review before retrying.' },
    };
    if (!serverUpdatedAt || serverUpdatedAt === 'unknown') return conflict;
    const fields = buildWorkOrderStatusUpdatePayload(newStatus, assigneeId, {
      queuedAt: item.payload.occurredAt ?? item.timestamp, acceptingRequest: !!acceptance,
    });
    const changed = await writeOrderStatus(item.organizationId, id, serverUpdatedAt,
      item.payload.requestId ?? item.id, fields, acceptance);
    if (changed) return { success: true, revision: changed.updated_at };

    // An older, pre-receipt PATCH may have committed before an upgrade. Confirm
    // its exact event time and every intended field, never just the status.
    // Do not pass a revision from this read to later edits. Someone else
    // may have changed the record since the interrupted write.
    if (!item.payload.requestId && item.interruptedWrite && (fields.acceptance_date || fields.completed_date)) {
      let check = supabase.from('work_orders').select('id')
        .eq('id', id).eq('organization_id', item.organizationId).eq('status', newStatus);
      for (const key of ['assignee_id', 'acceptance_date', 'completed_date'] as const) {
        const value = fields[key];
        if (value !== undefined) check = value === null ? check.is(key, null) : check.eq(key, value);
      }
      const { data: saved, error: readError } = await check.maybeSingle();
      if (readError) throw readError;
      if (saved) return { success: true };
    }
    return conflict;
  }) as QueueItemHandler<never>,

  work_order_note: (async (item: OfflineQueueWorkOrderNoteItem, replay, queueService) => {
    await requireAuthClaims('Session expired — please sign in again');

    const { workOrderId, content, hoursWorked = 0, isPrivate = false, machineHours } = item.payload;
    const resolvedWorkOrderId = replay.resolveWorkOrderId(workOrderId);
    const noteId = await ensureSyncedNote(item, queueService, () =>
      createWorkOrderNoteWithImages(
        resolvedWorkOrderId,
        content,
        hoursWorked,
        isPrivate,
        [],
        item.organizationId,
        machineHours,
        item.payload.noteRequestId ?? item.id,
      ),
    );
    await uploadPendingPhotos(item, queueService, (file, photoId) =>
      uploadWorkOrderNoteImage(resolvedWorkOrderId, noteId, file, item.organizationId, photoId),
    );
    return { success: true };
  }) as QueueItemHandler<never>,

  equipment_create: syncEquipmentCreate,
  equipment_create_full: syncEquipmentCreate,

  equipment_update: (async (item: OfflineQueueEquipmentUpdateItem, replay) => {
    const { equipmentId, data, serverUpdatedAt } = item.payload;
    if (!serverUpdatedAt) throw new SyncConflictError('Missing equipment revision. Review this edit.');
    const result = await EquipmentService.update(
      item.organizationId, replay.resolveEquipmentId(equipmentId), data, serverUpdatedAt, item.payload.requestId ?? item.id,
    );
    if (!result.success || !result.data) {
      if (result.error?.includes('Equipment changed or unavailable')) throw new SyncConflictError(result.error);
      throw new Error(result.error || 'Sync failed: equipment update');
    }
    return { success: true, revision: result.savedRevision };
  }) as QueueItemHandler<never>,

  equipment_hours: (async (item: OfflineQueueEquipmentHoursItem, replay) => {
    const receipt = await updateEquipmentWorkingHours({
      ...item.payload, requestId: item.payload.requestId ?? item.id,
      equipmentId: replay.resolveEquipmentId(item.payload.equipmentId),
    }, item.organizationId);
    if (receipt && typeof receipt.previousRevision === 'string' && typeof receipt.savedRevision === 'string' &&
        (typeof receipt.previousHours === 'number' || receipt.previousHours === null) &&
        typeof receipt.savedHours === 'number') {
      const { previousRevision, savedRevision, previousHours, savedHours } = receipt;
      return { success: true, meter: { previousRevision, savedRevision, previousHours, savedHours } };
    }
    // Legacy receipts only confirm success. Never infer the version from a later read.
    return { success: true };
  }) as QueueItemHandler<never>,

  equipment_note: (async (item: OfflineQueueEquipmentNoteItem, replay, queueService) => {
    await requireAuthClaims('Session expired — please sign in again');

    const { equipmentId, content, hoursWorked = 0, isPrivate = false, machineHours } = item.payload;
    const resolvedEquipmentId = replay.resolveEquipmentId(equipmentId);
    const noteId = await ensureSyncedNote(item, queueService, () =>
      createEquipmentNoteWithImages(
        resolvedEquipmentId,
        content,
        hoursWorked,
        isPrivate,
        [],
        item.organizationId,
        machineHours,
        item.payload.noteRequestId ?? item.id,
      ),
    );
    await uploadPendingPhotos(item, queueService, (file, photoId) =>
      uploadEquipmentNoteImage(resolvedEquipmentId, noteId, file, item.organizationId, photoId),
    );
    return { success: true };
  }) as QueueItemHandler<never>,

  pm_init: (async (item: OfflineQueuePMInitItem, replay, queueService) => {
    await requireAuthClaims('Session expired — please sign in again');

    const { workOrderId, equipmentId, templateId, checklistData, notes, placeholderParentId } =
      item.payload;
    const resolvedWorkOrderId = replay.resolveWorkOrderId(workOrderId);
    const resolvedEquipmentId = replay.resolveEquipmentId(equipmentId);

    if (parseOfflineWorkOrderPlaceholder(resolvedWorkOrderId)) {
      throw new Error(
        `pm_init depends on unsynced work order ${workOrderId} — parent create must sync first.`,
      );
    }

    // Older queue entries could contain default forklift items for a selected template.
    const hasSnapshot = checklistData?.length && !(templateId && notes?.includes('default forklift'));
    const resolved = hasSnapshot
      ? { checklistData, notes }
      : await initialChecklist(item.organizationId, templateId);

    const pmRecord = await createPM({
      workOrderId: resolvedWorkOrderId,
      equipmentId: resolvedEquipmentId,
      organizationId: item.organizationId,
      checklistData: resolved.checklistData,
      notes: resolved.notes,
      templateId,
    }, item.payload.requestId ?? placeholderParentId ?? item.id);

    if (!pmRecord) {
      throw new Error(`Sync failed: PM init returned null for work order ${resolvedWorkOrderId}`);
    }

    if (pmRecord.id) {
      // Queued checklist edits address the PM as `offline-pm-<work order create id>`,
      // so a retried init must resolve that same placeholder.
      replay.registerPm(placeholderParentId ?? item.id, pmRecord.id, queueService, pmRecord.created_at ?? pmRecord.updated_at);
    }

    return { success: true };
  }) as QueueItemHandler<never>,

  pm_update: (async (item: OfflineQueuePMUpdateItem, replay) => {
    await requireAuthClaims('Session expired — please sign in again');

    const {
      pmId,
      checklistData,
      notes,
      status,
      templateId,
      completedAt,
      completedBy,
    } = item.payload;

    const resolvedPmId = replay.resolvePmId(pmId);
    if (parseOfflinePmPlaceholder(resolvedPmId)) {
      throw new Error(
        `pm_update depends on unsynced PM ${pmId} — parent init must sync first.`,
      );
    }

    const readCurrent = async () => {
      const { data, error } = await supabase
        .from('preventative_maintenance')
        .select('updated_at, status, work_order_id')
        .eq('id', resolvedPmId)
        .eq('organization_id', item.organizationId)
        .single();
      if (error) throw error;
      return data;
    };
    const reset = isPMTemplateReset(item.payload);
    const baseline = item.payload.serverUpdatedAt;
    const checkRevision = (current: Awaited<ReturnType<typeof readCurrent>>) => {
      // Even legacy edits without a baseline cannot reopen a signed PM.
      const signed = current.status === 'completed' || current.status === 'cancelled';
      if ((!reset && signed) || (reset && !baseline) || (baseline && baseline !== current.updated_at)) {
        return {
          success: false,
          conflict: {
            workOrderId: current.work_order_id,
            type: 'status_conflict' as const,
            details: 'The PM changed on the server. Your offline changes were retained for review.',
          },
        };
      }
    };
    const current = await readCurrent();
    const conflict = checkRevision(current);
    if (conflict) return conflict;

    const updated = await updatePM(resolvedPmId, {
      checklistData,
      notes,
      status,
      templateId,
      completedAt,
      completedBy,
    }, item.organizationId, current.updated_at);

    if (!updated) {
      // Distinguish a concurrent change from a transient failure against the
      // same reviewed sign-off. Only the latter can be retried automatically.
      const concurrentConflict = checkRevision(await readCurrent());
      if (concurrentConflict) return concurrentConflict;
      throw new Error(`Sync failed: PM update returned null for ${resolvedPmId}`);
    }

    return { success: true, revision: updated.updated_at };
  }) as QueueItemHandler<never>,

  pm_delete: (async (item: OfflineQueuePMDeleteItem, replay) => {
    await requireAuthClaims('Session expired — please sign in again');

    const { pmId } = item.payload;
    const resolvedPmId = replay.resolvePmId(pmId);
    if (parseOfflinePmPlaceholder(resolvedPmId)) {
      throw new Error(
        `pm_delete depends on unsynced PM ${pmId} — parent init must sync first.`,
      );
    }

    if (!item.payload.reviewed) throw new SyncConflictError('Review the current inspection before deleting it.');
    const deleted = await deletePM(resolvedPmId, item.organizationId, item.payload.reviewed);
    if (!deleted) {
      throw new SyncConflictError('Inspection changed or unavailable. Review before removing it.');
    }

    return { success: true };
  }) as QueueItemHandler<never>,

  equipment_scan: (async (item: OfflineQueueEquipmentScanItem, replay) => {
    await insertOfflineScan({
      ...item.payload,
      equipmentId: replay.resolveEquipmentId(item.payload.equipmentId),
    });
    return { success: true };
  }) as QueueItemHandler<never>,

  team_create: (async (item: OfflineQueueTeamCreateItem) => {
    const { team, creatorId } = item.payload;

    if (creatorId !== item.userId) throw new Error('Team creator changed.');
    const { error } = await supabase.rpc('create_team_with_manager', {
      p_team: { ...team, organization_id: item.organizationId },
    });
    if (error) throw error;
    return { success: true };
  }) as QueueItemHandler<never>,

  inventory_create: (async (item: OfflineQueueInventoryCreateItem, _replay, queueService) => {
    const { itemId, formData } = item.payload;

    // From here on the item may exist on the server even if this attempt's
    // answer is lost. Deleting it while it is still queued relies on this.
    if (!item.payload.createAttempted) {
      item.payload.createAttempted = true;
      queueService.updatePayload(item.id, { createAttempted: true }, { syncBookkeeping: true });
    }

    // The server receipt includes opening stock, equipment links and rules.
    const created = await createInventoryItem(item.organizationId, formData, item.userId, itemId);
    await replayPartGroup(item);
    // The creation RPC returns the current row on retry. Only its insert
    // timestamp represents the revision the offline editor actually saw.
    return { success: true, revision: created.created_at ?? created.updated_at };
  }) as QueueItemHandler<never>,

  inventory_delete: (async (item: OfflineQueueInventoryDeleteItem) => {
    // Deleting a record that was never created is a no-op on the server.
    await deleteInventoryItem(item.organizationId, item.payload.itemId);
    return { success: true };
  }) as QueueItemHandler<never>,

  inventory_update: (async (item: OfflineQueueInventoryUpdateItem) => {
    const updated = await updateInventoryItem(item.organizationId, item.payload.itemId, item.payload.formData,
      item.payload.version, item.payload.requestId ?? item.id);
    return { success: true, revision: updated.updated_at };
  }) as QueueItemHandler<never>,

  inventory_adjust: (async (item: OfflineQueueInventoryAdjustItem, replay) => {
    const { requestId, lastMovementBeforeReplay, workOrderId, ...adjustment } = item.payload;
    if (lastMovementBeforeReplay !== undefined) throw new Error(REVIEW_LEGACY_STOCK);
    const { revision } = await adjustInventoryWithReceipt(item.organizationId, workOrderId
      ? { ...adjustment, workOrderId: replay.resolveWorkOrderId(workOrderId) }
      : adjustment, requestId ?? item.id);
    return { success: true, stock: revision };
  }) as QueueItemHandler<never>,

  work_order_part_use: replayCharge,
  work_order_labor: replayCharge,
  };
}

const HANDLER_MAP = createHandlerMap();

// ─── Processor ───────────────────────────────────────────────────────────────

export interface ProcessResult {
  succeeded: number;
  failed: number;
  remaining: number;
  conflicts: ConflictInfo[];
  /** True when the run stopped early because the connection dropped. */
  interrupted?: boolean;
}

export class OfflineQueueProcessor {
  /**
   * In-memory guard: IDs of items whose server-side handler already succeeded
   * this runtime session. If localStorage removal fails, this Set prevents
   * re-processing on subsequent processAll() calls within the same page load,
   * avoiding duplicate server-side side effects (e.g. duplicate work_order_create).
   * The Set is intentionally not persisted — on page reload the queue's own
   * item statuses and the pending filter are the authoritative guard.
   */
  private readonly _processedInSession = new Set<string>();

  constructor(
    private queueService: OfflineQueueService,
    private queryClient: QueryClient,
    private readonly currentScope: () => boolean = () => true,
  ) {}

  /**
   * Process all pending items sequentially in FIFO order.
   *
   * 1. Refreshes auth session (handles 8+ hour offline periods)
   * 2. Compacts the queue (merges duplicate updates)
   * 3. Processes up to OFFLINE_SYNC_BATCH_SIZE items with conflict detection;
   *    `remaining` tells the caller whether to run again for the next batch
   */
  async processAll(): Promise<ProcessResult> {
    if (!this.currentScope() || !(await ensureActiveOfflineSession(this.queueService.userId))) {
      return {
        succeeded: 0,
        failed: 0,
        remaining: this.queueService.getPendingCount(),
        conflicts: [],
      };
    }

    // Anything still marked `processing` was cut off by a closed tab or crash.
    this.queueService.recoverInterrupted();
    this.queueService.compact();

    const replay = new OfflineReplayContext();
    const items = this.queueService
      .getAll()
      .filter(i => i.status === 'pending')
      .slice(0, OFFLINE_SYNC_BATCH_SIZE);
    let succeeded = 0;
    let failed = 0;
    const conflicts: ConflictInfo[] = [];
    let interrupted = false;

    for (const item of items) {
      if (!this.currentScope() || item.organizationId !== this.queueService.orgId ||
          item.userId !== this.queueService.userId || !(await ensureActiveOfflineSession(item.userId)) ||
          !this.currentScope()) {
        interrupted = true;
        break;
      }
      const outcome = await this.processQueueItem(item, replay);
      if (!outcome) {
        continue;
      }
      if (outcome.outcome === 'interrupted') {
        // The connection dropped. Later items would fail the same way, and
        // running them out of order would break FIFO causality — stop here
        // and leave everything pending for the next run.
        interrupted = true;
        break;
      }
      if (outcome.conflict) conflicts.push(outcome.conflict);
      if (outcome.outcome === 'succeeded') {
        succeeded++;
      } else if (outcome.outcome === 'failed') {
        failed++;
      }
    }

    if (succeeded > 0 || conflicts.length > 0) {
      invalidateOfflineSyncQueries(this.queryClient, items);
    }

    const remaining = this.queueService.getAll().filter(i => i.status === 'pending').length;
    return { succeeded, failed, remaining, conflicts, interrupted };
  }

  /**
   * An item that still references a placeholder id depends on an earlier
   * create that has not synced. Replaying it now would send a fake id to the
   * server and burn a retry, so hold it until the parent settles.
   */
  private findUnsyncedParent(
    item: OfflineQueueItem,
    replay: OfflineReplayContext,
  ): OfflineQueueItem | undefined {
    if (item.type === 'pm_update') {
      // A retrying or rejected reset still owns the checklist its edits expect.
      for (const earlier of this.queueService.getAll()) {
        if (earlier.id === item.id) break;
        if (earlier.type === 'work_order_update' && earlier.payload.inspection?.id === item.payload.pmId) return earlier;
        if (earlier.type === 'pm_update' && earlier.payload.pmId === item.payload.pmId &&
            earlier.payload.serverUpdatedAt === item.payload.serverUpdatedAt &&
            isPMTemplateReset(earlier.payload)) return earlier;
      }
    }
    if (item.type === 'equipment_update' || item.type === 'equipment_hours') {
      for (const earlier of this.queueService.getAll()) {
        if (earlier.id === item.id) break;
        if ((earlier.type === 'equipment_hours' || earlier.type === 'equipment_update') &&
            earlier.payload.equipmentId === item.payload.equipmentId) {
          return earlier;
        }
      }
    }
    if (item.type === 'inventory_update' || item.type === 'inventory_adjust' || item.type === 'work_order_part_use') {
      // New parts already have real UUIDs, so placeholder detection alone
      // cannot keep a dependent edit or stock movement behind a failed create.
      for (const earlier of this.queueService.getAll()) {
        if (earlier.id === item.id) break;
        if (earlier.type === 'inventory_create' && earlier.payload.itemId === item.payload.itemId) return earlier;
        if (item.type !== 'inventory_update' || !item.payload.version) continue;
        if ((earlier.type === 'inventory_adjust' || earlier.type === 'work_order_part_use') &&
            earlier.payload.itemId === item.payload.itemId) return earlier;
        if (earlier.type === 'inventory_update' && earlier.payload.itemId === item.payload.itemId &&
            earlier.payload.version === item.payload.version) return earlier;
      }
    }
    // Keep edits and status changes in order on the same baseline, in either direction.
    if (item.type === 'work_order_update' || (item.type === 'work_order_status' && !item.payload.acceptance)) {
      for (const earlier of this.queueService.getAll()) {
        if (earlier.id === item.id) break;
        if (item.type === 'work_order_update' && earlier.type === 'pm_update' &&
            item.payload.inspection?.id === earlier.payload.pmId) return earlier;
        if ((earlier.type === 'work_order_status' || earlier.type === 'work_order_update') &&
            earlier.payload.workOrderId === item.payload.workOrderId &&
            earlier.payload.serverUpdatedAt === item.payload.serverUpdatedAt) return earlier;
      }
    }
    // A close locks charges. Don't let it jump a rejected part or labor line.
    if (item.type === 'work_order_status' &&
        (item.payload.newStatus === 'completed' || item.payload.newStatus === 'cancelled')) {
      const charge = this.queueService.getAll().find(entry =>
        (entry.type === 'work_order_part_use' || entry.type === 'work_order_labor') &&
        replay.resolveWorkOrderId(entry.payload.workOrderId) === replay.resolveWorkOrderId(item.payload.workOrderId),
      );
      if (charge) return charge;
    }
    const parentIds = collectUnresolvedParentIds(item.payload, replay);
    if (parentIds.size === 0) return undefined;
    return this.queueService.getAll().find(
      candidate =>
        candidate.id !== item.id &&
        (parentIds.has(candidate.id) ||
          (candidate.type === 'pm_init' &&
            candidate.payload.placeholderParentId !== undefined &&
            parentIds.has(candidate.payload.placeholderParentId))),
    );
  }

  private async processQueueItem(
    listed: OfflineQueueItem,
    replay: OfflineReplayContext,
  ): Promise<{
    outcome: 'succeeded' | 'failed' | 'retry' | 'interrupted';
    conflict?: ConflictInfo;
  } | null> {
    if (this._processedInSession.has(listed.id)) {
      return null;
    }

    // The run works through a list taken when it started. While earlier
    // items were being sent, the user may have changed this one or removed
    // it (for example, a pending part). Send
    // what is stored now, and nothing if it is gone.
    const item = this.queueService.getById(listed.id);
    if (!item || item.status !== 'pending') {
      return null;
    }

    const unsyncedParent = this.findUnsyncedParent(item, replay);
    if (unsyncedParent) {
      if (unsyncedParent.status !== 'failed') {
        return null; // parent is still retrying — try again next run
      }
      this.queueService.updateStatus(item.id, 'failed', BLOCKED_BY_FAILED_PARENT_MESSAGE);
      return { outcome: 'failed' };
    }

    this.queueService.updateStatus(item.id, 'processing');

    const handler = HANDLER_MAP[item.type];
    if (!handler) {
      logger.error(`No handler for queue item type: ${item.type}`);
      this.queueService.updateStatus(item.id, 'failed', 'Unknown item type');
      return { outcome: 'failed' };
    }

    try {
      const result = await handler(item as never, replay, this.queueService);
      if (!result.success && result.conflict) {
        this.queueService.updateStatus(item.id, 'failed', result.conflict.details);
        return { outcome: 'failed', conflict: result.conflict };
      }
      if (result.stock && (item.type === 'inventory_adjust' || item.type === 'work_order_part_use')) {
        this.queueService.acknowledgeRevision(item, result.stock.savedRevision, result.stock);
      } else if (result.meter && item.type === 'equipment_hours') {
        this.queueService.acknowledgeMeter(item, result.meter);
      } else if (result.revision &&
          (item.type === 'pm_update' || item.type === 'work_order_status' ||
           item.type === 'work_order_update' || item.type === 'inventory_create' ||
           item.type === 'inventory_update' || item.type === 'equipment_update')) {
        this.queueService.acknowledgeRevision(item, result.revision, result.inspection);
      } else if (result.followUpItems?.length) {
        // Never acknowledge or evict the only durable copy when storage is full.
        this.queueService.replaceWithFollowUps(item.id, result.followUpItems);
      } else {
        this.queueService.remove(item.id);
      }

      this._processedInSession.add(item.id);
      await cleanupQueueItemBlobs(
        item.userId,
        item.organizationId,
        this.queueService.getById(item.id) ?? item,
      );

      return { outcome: 'succeeded', conflict: result.conflict };
    } catch (error) {
      if (isConnectivityFailure(error)) {
        // No signal is not the item's fault: keep it pending without using
        // up one of its retries.
        try {
          this.queueService.releaseToPending(item.id);
        } catch (persistErr) {
          logger.error('Failed to release queue item after connection loss', persistErr);
        }
        return { outcome: 'interrupted' };
      }

      const newRetryCount = item.retryCount + 1;
      if (error instanceof SyncConflictError || newRetryCount >= item.maxRetries || getErrorMessage(error) === REVIEW_LEGACY_STOCK) {
        try {
          this.queueService.updateStatus(item.id, 'failed', getErrorMessage(error));
        } catch (persistErr) {
          logger.error('Failed to persist failed status for queue item', persistErr);
        }
        return { outcome: 'failed' };
      }

      try {
        this.queueService.updateRetry(item.id, newRetryCount, getErrorMessage(error));
      } catch (persistErr) {
        logger.error('Failed to persist retry state for queue item', persistErr);
      }
      return { outcome: 'retry' };
    }
  }
}
