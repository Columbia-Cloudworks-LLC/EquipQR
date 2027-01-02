import type { PickSource } from '@/features/inventory/receiving/model';
/**
 * Offline Queue Service
 *
 * Persists failed work order mutations to localStorage so they can be
 * retried when the device comes back online.
 *
 * Scope: work order create, update, and status-change operations.
 * Images / binary data are explicitly excluded (see containsBinaryData guard).
 *
 * @see https://github.com/Columbia-Cloudworks-LLC/EquipQR/issues/536
 */

import { isSealed, openText, sealText } from '@/lib/offlineCipher';
import { decodeOfflineQueue } from './offlineQueueDecoder';
import { logger } from '@/utils/logger';
import { toast } from 'sonner';
import type { CreateWorkOrderData } from '@/features/work-orders/hooks/useWorkOrderCreation';
import type { UpdateWorkOrderData } from '@/features/work-orders/hooks/useWorkOrderUpdate';
import type { WorkOrderStatus } from '@/features/work-orders/types/workOrder';
import type {
  QuickEquipmentCreateData,
  EquipmentCreateData,
  EquipmentUpdateData,
} from '@/features/equipment/services/EquipmentService';
import type { UpdateWorkingHoursData } from '@/features/equipment/services/equipmentWorkingHoursService';
import type { PMChecklistItem, ReviewedInspection } from '@/features/pm-templates/services/preventativeMaintenanceService';
import type { TeamInsert } from '@/features/teams/types/team';
import type { InventoryItemFormData } from '@/features/inventory/schemas/inventorySchema';
import type { InventoryQuantityAdjustment } from '@/features/inventory/types/inventory';
import {
  offlinePmPlaceholder,
  rewriteQueueItemsPlaceholders,
  type PlaceholderRemap,
} from './offlineQueuePlaceholders';
import { collectImageRefIds } from './offlineQueueImageRefs';

// ─── Constants ───────────────────────────────────────────────────────────────

const STORAGE_KEY_PREFIX = 'equipqr_offline_queue';
const MAX_ITEM_SIZE_BYTES = 50 * 1024; // 50 KB per item
const MAX_QUEUE_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB total budget

// ─── Custom Error ────────────────────────────────────────────────────────────

export class OfflineQueuePayloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OfflineQueuePayloadError';
  }
}

/** Fired on `window` whenever a queue is written, from any service instance in this tab. */
export const OFFLINE_QUEUE_CHANGED_EVENT = 'equipqr:offline-queue-changed';

function queueStorageKey(userId: string, orgId: string): string {
  return `${STORAGE_KEY_PREFIX}_${userId}_${orgId}`;
}

/** The browser sends storage events only to the other tabs sharing this queue. */
export function subscribeToQueueStorage(userId: string, orgId: string, onChange: () => void) {
  const key = queueStorageKey(userId, orgId);
  const onStorage = (event: StorageEvent) => {
    if (event.storageArea && event.storageArea !== window.localStorage) return;
    // A null key means localStorage.clear().
    if (event.key === key || event.key === null) onChange();
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}

// ─── Types ───────────────────────────────────────────────────────────────────

export type OfflineQueueItemType =
  | 'work_order_create'
  | 'work_order_update'
  | 'work_order_status'
  | 'work_order_note'
  | 'equipment_create'
  | 'equipment_create_full'
  | 'equipment_update'
  | 'equipment_hours'
  | 'equipment_note'
  | 'pm_init'
  | 'pm_update'
  | 'pm_delete'
  | 'equipment_scan'
  | 'team_create'
  | 'inventory_create'
  | 'inventory_update'
  | 'inventory_adjust'
  | 'work_order_part_use'
  | 'work_order_labor'
  | 'inventory_delete';

export type OfflineQueueItemStatus = 'pending' | 'processing' | 'failed';

/** Metadata pointer to a blob in offlineBlobStore — never embed binary in JSON. */
export interface OfflineQueueImageRef {
  blobKey: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

interface OfflineQueueItemBase {
  id: string;
  type: OfflineQueueItemType;
  organizationId: string;
  userId: string;
  timestamp: number;
  retryCount: number;
  maxRetries: number;
  status: OfflineQueueItemStatus;
  payloadSizeBytes: number;
  lastError?: string;
  /**
   * Server equipment id after a successful equipment_create* replay. Stored
   * outside payload so persistence is not subject to payload size limits.
   */
  syncedEquipmentId?: string;
  syncedEquipmentRevision?: string;
}

/**
 * Replay progress for an item with photos, saved after every step so a sync
 * cut off by a lost connection resumes where it stopped instead of creating
 * the note again or re-uploading photos that already made it.
 */
export type OfflineQueuePhotoSyncProgress = {
  noteRequestId?: string;
  photoIds?: string[];
  /** Server id of the note the photos attach to, once it has been created. */
  syncedNoteId?: string;
  /** `blobKey`s of photos confirmed uploaded. */
  uploadedBlobKeys?: string[];
};

/** Queued work-order create payload — images stored as blob refs, not File[]. */
export type OfflineQueuedWorkOrderCreatePayload = Omit<CreateWorkOrderData, 'images'> & {
  imageRefs?: OfflineQueueImageRef[];
  /** Set after server create succeeds so retries skip duplicate creates. */
  syncedWorkOrderId?: string;
  /** Last confirmed version before remapping children, including the first photo. */
  creationRevision?: string;
  /** Set after creation photos upload succeeds during replay. */
  creationImagesSynced?: boolean;
} & OfflineQueuePhotoSyncProgress & {
    /** Server id of the first creation photo, used as the work order's main image. */
    creationPrimaryImageId?: string;
  };

export interface OfflineQueueCreateItem extends OfflineQueueItemBase {
  type: 'work_order_create';
  payload: OfflineQueuedWorkOrderCreatePayload;
}

/** Field values captured from the server at the moment the user opened the edit form. */
export interface WorkOrderServerSnapshot {
  title?: string | null;
  description?: string | null;
  priority?: string | null;
  due_date?: string | null;
  due_date_has_time?: boolean | null;
  estimated_hours?: number | null;
  has_pm?: boolean | null;
}

export interface InspectionChange {
  action: 'replace' | 'remove' | 'create';
  id?: string;
  status?: string;
  version?: string;
  equipmentId?: string;
  templateId?: string;
  items?: PMChecklistItem[];
}

export interface OfflineQueueUpdateItem extends OfflineQueueItemBase {
  type: 'work_order_update';
  /** Legacy edits use the queue item ID as a receipt key once attempted. */
  interruptedWrite?: boolean;
  payload: {
    workOrderId: string;
    data: UpdateWorkOrderData;
    /** Which fields the user changed — used for field-level conflict resolution. */
    changedFields?: string[];
    /** Snapshot of the work order's updated_at when the edit was made. */
    serverUpdatedAt?: string;
    /**
     * Field values at the moment the user began editing (the "base" in a 3-way merge).
     * Required for true field-level conflict detection: if a field's current server value
     * differs from serverSnapshot[field], the server changed it while we were offline.
     */
    serverSnapshot?: WorkOrderServerSnapshot;
    inspection?: InspectionChange;
    requestId?: string;
  };
}

export interface OfflineQueueStatusItem extends OfflineQueueItemBase {
  type: 'work_order_status';
  /** A previous sync ended before the server response reached this device. */
  interruptedWrite?: boolean;
  payload: {
    workOrderId: string;
    newStatus: WorkOrderStatus;
    requestId?: string;
    occurredAt?: number;
    /**
     * Assignee to set with the status ("Assign & Start"). `undefined` leaves
     * the assignee unchanged; `null` unassigns.
     */
    assigneeId?: string | null;
    acceptance?: { expectedAssigneeId: string | null };
    /** Snapshot of the work order's updated_at when the status change was made. */
    serverUpdatedAt?: string;
  };
}

export interface OfflineQueueWorkOrderNoteItem extends OfflineQueueItemBase {
  type: 'work_order_note';
  payload: {
    workOrderId: string;
    content: string;
    hoursWorked?: number;
    machineHours?: number;
    isPrivate?: boolean;
    imageRefs?: OfflineQueueImageRef[];
  } & OfflineQueuePhotoSyncProgress;
}

export interface OfflineQueueEquipmentCreateItem extends OfflineQueueItemBase {
  type: 'equipment_create';
  payload: QuickEquipmentCreateData & { requestId?: string };
}

export interface OfflineQueueEquipmentCreateFullItem extends OfflineQueueItemBase {
  type: 'equipment_create_full';
  payload: EquipmentCreateData & { requestId?: string };
}

export interface OfflineQueueEquipmentUpdateItem extends OfflineQueueItemBase {
  type: 'equipment_update';
  payload: {
    equipmentId: string;
    data: EquipmentUpdateData;
    requestId?: string;
    /** Which fields the user changed — used for field-level conflict resolution. */
    changedFields?: string[];
    /** Snapshot of equipment updated_at when the edit was made. */
    serverUpdatedAt?: string;
  };
}

export interface MeterReceipt {
  previousRevision: string;
  savedRevision: string;
  previousHours: number | null;
  savedHours: number;
}

export interface OfflineQueueEquipmentHoursItem extends OfflineQueueItemBase {
  type: 'equipment_hours';
  payload: UpdateWorkingHoursData;
}

export interface OfflineQueueEquipmentNoteItem extends OfflineQueueItemBase {
  type: 'equipment_note';
  payload: {
    equipmentId: string;
    content: string;
    hoursWorked?: number;
    machineHours?: number;
    isPrivate?: boolean;
    imageRefs?: OfflineQueueImageRef[];
  } & OfflineQueuePhotoSyncProgress;
}

/**
 * Initialize a PM record on the server when a queued work order with
 * `hasPM: true` finally syncs OR when the user opens an existing online
 * work order while offline and we need to seed a PM stub locally.
 *
 * `workOrderId` must be a server UUID. Placeholder IDs (`offline-*`) are
 * rejected by the offline-aware layer because the `work_order_create`
 * handler is responsible for PM init when the parent work order syncs.
 */
export interface OfflineQueuePMInitItem extends OfflineQueueItemBase {
  type: 'pm_init';
  payload: {
    requestId?: string;
    workOrderId: string;
    equipmentId: string;
    /** Optional template id to seed checklist data from. */
    templateId?: string;
    /** Optional explicit checklist data; falls back to template / default. */
    checklistData?: PMChecklistItem[];
    notes?: string;
    /**
     * Id of the `work_order_create` queue item this init was split off from.
     * Queued PM edits use `offline-pm-<that id>`, so the init resolves the
     * placeholder under the original id rather than its own.
     */
    placeholderParentId?: string;
  };
}

/**
 * Update a PM record offline. Carries the full latest checklist + notes the
 * user has so the processor can replay the change once online. A replacement
 * and its dependent edits must be replayed in order against the reviewed
 * revision, then the revision returned by each acknowledged write.
 *
 * `pmId` may be `offline-<queue-item-id>` if the PM was queued for
 * initialisation in the same offline session — the processor resolves the
 * placeholder before applying the update.
 */
export interface OfflineQueuePMUpdateItem extends OfflineQueueItemBase {
  type: 'pm_update';
  payload: {
    pmId: string;
    /**
     * Snapshot of `pm.updated_at` when the user began editing offline.
     * Used by the processor to detect a server-side change while we were
     * offline and choose the appropriate merge strategy.
     */
    serverUpdatedAt?: string;
    checklistData?: PMChecklistItem[];
    notes?: string;
    status?: 'pending' | 'in_progress' | 'completed' | 'cancelled';
    /** When set, replay updates `preventative_maintenance.template_id` (e.g. template swap). */
    templateId?: string;
    /** Set when status transitions to/from completed. */
    completedAt?: string | null;
    completedBy?: string | null;
  };
}

/**
 * Delete a PM record while offline. Used when a user disables PM on a work
 * order and the mutation must replay later in FIFO order after the queued
 * work_order_update.
 */
export interface OfflineQueuePMDeleteItem extends OfflineQueueItemBase {
  type: 'pm_delete';
  payload: {
    reviewed?: ReviewedInspection;
    pmId: string;
  };
}

/**
 * A QR scan made with no connection. Scans are the record of who was at a
 * machine and when, so they are kept and replayed with the time the scan
 * actually happened.
 */
export interface OfflineQueueEquipmentScanItem extends OfflineQueueItemBase {
  type: 'equipment_scan';
  payload: {
    /** Generated on the device so a retried insert cannot create a second scan. */
    scanId: string;
    equipmentId: string;
    /** Device time of the scan (ISO). */
    scannedAt: string;
    /** "lat, lng" when the organization collects scan locations and the device provided one. */
    location?: string | null;
  };
}

/**
 * A team created with no connection. The team's id is generated on the
 * device, so equipment queued afterwards can already point at it and a
 * retried replay cannot create the team twice.
 */
export interface OfflineQueueTeamCreateItem extends OfflineQueueItemBase {
  type: 'team_create';
  payload: {
    team: TeamInsert & { id: string };
    /** Becomes the team's first manager, as when created online. */
    creatorId: string;
  };
}

/** An inventory item created with no connection. Its id is generated on the device. */
export interface OfflineQueueInventoryCreateItem extends OfflineQueueItemBase {
  type: 'inventory_create';
  payload: {
    itemId: string;
    formData: InventoryItemFormData;
    /**
     * Set once the create has been sent at least once (by sync, or while
     * connected before it was queued). From then on the item may exist on
     * the server even though the create is still queued, because the answer
     * can be lost. Deleting the item then has to delete it there too.
     * `false` means it was never sent; absent means queued before this
     * marker existed, which is treated like `true`.
     */
    createAttempted?: boolean;
    /** Only new queues defer group membership. Older clients attempted it separately. */
    pendingGroupId?: string;
  };
}

/**
 * Deletes an inventory item on the server once there is a connection. Queued
 * when an item created offline is deleted while offline but its create may
 * already have reached the server: taking the create out of the queue is not
 * enough then, or the item would reappear.
 */
export interface OfflineQueueInventoryDeleteItem extends OfflineQueueItemBase {
  type: 'inventory_delete';
  payload: {
    itemId: string;
  };
}

export interface OfflineQueueInventoryUpdateItem extends OfflineQueueItemBase {
  type: 'inventory_update';
  payload: {
    version?: string;
    requestId?: string;
    itemId: string;
    /** Only the fields the user changed. */
    formData: Partial<InventoryItemFormData>;
  };
}

/** Stock added or removed with no connection. Replayed as the same change, not as a final count. */
export interface OfflineQueueInventoryAdjustItem extends OfflineQueueItemBase {
  type: 'inventory_adjust';
  payload: InventoryQuantityAdjustment & {
    requestId?: string;
    /** Pre-upgrade replay marker. Reconcile these movements manually. */
    lastMovementBeforeReplay?: string;
  };
}

/**
 * A part taken from inventory for a work order with no connection: the cost
 * line on the work order and the stock deduction, kept together as one item
 * so neither can sync without the other.
 */
export interface OfflineQueuePartUseItem extends OfflineQueueItemBase {
  type: 'work_order_part_use';
  payload: {
    /** Id of the cost line, generated on the device so a retried sync cannot add it twice. */
    costId: string;
    /** May be an `offline-…` placeholder for a work order created offline. */
    workOrderId: string;
    itemId: string;
    sources?: PickSource[];
    /** The part's name, used as the cost line's description. */
    description: string;
    quantity: number;
    unitPriceCents: number;
    submitted?: boolean;
    /** See `OfflineQueueInventoryAdjustItem`. */
    lastMovementBeforeReplay?: string;
    /** Legacy partial deduction. Review it before attempting a new charge. */
    stockDeducted?: boolean;
  };
}

export interface OfflineQueueLaborItem extends OfflineQueueItemBase {
  type: 'work_order_labor';
  payload: Pick<OfflineQueuePartUseItem['payload'],
    'workOrderId' | 'costId' | 'description' | 'quantity' | 'unitPriceCents' | 'submitted'>;
}

export type OfflineCharge = OfflineQueuePartUseItem | OfflineQueueLaborItem;

export type OfflineQueueItem =
  | OfflineQueueCreateItem
  | OfflineQueueUpdateItem
  | OfflineQueueStatusItem
  | OfflineQueueWorkOrderNoteItem
  | OfflineQueueEquipmentCreateItem
  | OfflineQueueEquipmentCreateFullItem
  | OfflineQueueEquipmentUpdateItem
  | OfflineQueueEquipmentHoursItem
  | OfflineQueueEquipmentNoteItem
  | OfflineQueuePMInitItem
  | OfflineQueuePMUpdateItem
  | OfflineQueuePMDeleteItem
  | OfflineQueueEquipmentScanItem
  | OfflineQueueTeamCreateItem
  | OfflineQueueInventoryCreateItem
  | OfflineQueueInventoryUpdateItem
  | OfflineQueueInventoryAdjustItem
  | OfflineCharge
  | OfflineQueueInventoryDeleteItem;

/** The shape callers pass to enqueue — id, retryCount, status etc. are generated. */
export type OfflineQueueEnqueueInput = {
  type: OfflineQueueItemType;
  payload: OfflineQueueItem['payload'];
  organizationId: string;
  userId: string;
};

interface OfflineQueueCompactionState {
  compacted: OfflineQueueItem[];
  updateMap: Map<string, OfflineQueueUpdateItem>;
  statusMap: Map<string, OfflineQueueStatusItem>;
  equipmentUpdateMap: Map<string, OfflineQueueEquipmentUpdateItem>;
  equipmentHoursMap: Map<string, OfflineQueueEquipmentHoursItem>;
  pmUpdateMap: Map<string, OfflineQueuePMUpdateItem>;
  inventoryUpdateMap: Map<string, OfflineQueueInventoryUpdateItem>;
}

function createCompactionState(): OfflineQueueCompactionState {
  return {
    compacted: [],
    updateMap: new Map(),
    statusMap: new Map(),
    equipmentUpdateMap: new Map(),
    equipmentHoursMap: new Map(),
    pmUpdateMap: new Map(),
    inventoryUpdateMap: new Map(),
  };
}

function cloneQueueItem<TItem extends OfflineQueueItem>(item: TItem): TItem {
  return JSON.parse(JSON.stringify(item)) as TItem;
}

function mergeChangedFields(
  existingFields: string[] | undefined,
  incomingFields: string[] | undefined,
): string[] {
  return [...new Set([...(existingFields || []), ...(incomingFields || [])])];
}

function compactWorkOrderUpdate(
  updateMap: Map<string, OfflineQueueUpdateItem>,
  updateItem: OfflineQueueUpdateItem,
): void {
  const existing = updateMap.get(updateItem.payload.workOrderId);

  if (!existing) {
    updateMap.set(updateItem.payload.workOrderId, cloneQueueItem(updateItem));
    return;
  }

  // Keep the earliest serverUpdatedAt: it is the true 3-way merge baseline.
  const serverSnapshot = {
    ...(updateItem.payload.serverSnapshot ?? {}),
    ...(existing.payload.serverSnapshot ?? {}),
  };

  existing.payload = {
    ...existing.payload,
    data: { ...existing.payload.data, ...updateItem.payload.data },
    changedFields: mergeChangedFields(
      existing.payload.changedFields,
      updateItem.payload.changedFields,
    ),
    serverUpdatedAt: existing.payload.serverUpdatedAt ?? updateItem.payload.serverUpdatedAt,
    serverSnapshot: Object.keys(serverSnapshot).length > 0 ? serverSnapshot : undefined,
  };
  existing.timestamp = updateItem.timestamp;
}

function compactEquipmentUpdate(
  equipmentUpdateMap: Map<string, OfflineQueueEquipmentUpdateItem>,
  eqUpdateItem: OfflineQueueEquipmentUpdateItem,
): void {
  const existing = equipmentUpdateMap.get(eqUpdateItem.payload.equipmentId);

  if (!existing) {
    equipmentUpdateMap.set(eqUpdateItem.payload.equipmentId, cloneQueueItem(eqUpdateItem));
    return;
  }

  existing.payload = {
    ...existing.payload,
    data: { ...existing.payload.data, ...eqUpdateItem.payload.data },
    changedFields: mergeChangedFields(
      existing.payload.changedFields,
      eqUpdateItem.payload.changedFields,
    ),
  };
  existing.timestamp = eqUpdateItem.timestamp;
}

function compactInventoryUpdate(
  inventoryUpdateMap: Map<string, OfflineQueueInventoryUpdateItem>,
  updateItem: OfflineQueueInventoryUpdateItem,
): void {
  const existing = inventoryUpdateMap.get(updateItem.payload.itemId);
  if (!existing) {
    inventoryUpdateMap.set(updateItem.payload.itemId, cloneQueueItem(updateItem));
    return;
  }
  existing.payload = {
    ...existing.payload,
    formData: { ...existing.payload.formData, ...updateItem.payload.formData },
  };
  existing.timestamp = updateItem.timestamp;
}

function preferDefined<TValue>(
  incoming: TValue | undefined,
  existing: TValue | undefined,
): TValue | undefined {
  return incoming !== undefined ? incoming : existing;
}

function compactPmUpdate(
  pmUpdateMap: Map<string, OfflineQueuePMUpdateItem>,
  pmUpdateItem: OfflineQueuePMUpdateItem,
): void {
  const existing = pmUpdateMap.get(pmUpdateItem.payload.pmId);

  if (!existing) {
    pmUpdateMap.set(pmUpdateItem.payload.pmId, cloneQueueItem(pmUpdateItem));
    return;
  }

  existing.payload = {
    ...existing.payload,
    checklistData: preferDefined(
      pmUpdateItem.payload.checklistData,
      existing.payload.checklistData,
    ),
    notes: preferDefined(pmUpdateItem.payload.notes, existing.payload.notes),
    status: preferDefined(pmUpdateItem.payload.status, existing.payload.status),
    templateId: preferDefined(pmUpdateItem.payload.templateId, existing.payload.templateId),
    completedAt: preferDefined(pmUpdateItem.payload.completedAt, existing.payload.completedAt),
    completedBy: preferDefined(pmUpdateItem.payload.completedBy, existing.payload.completedBy),
    serverUpdatedAt: existing.payload.serverUpdatedAt ?? pmUpdateItem.payload.serverUpdatedAt,
  };
  existing.timestamp = pmUpdateItem.timestamp;
}

/**
 * The latest status change for a work order wins, except that a superseded
 * change which set an assignee ("Assign & Start") is kept so its assignee and
 * acceptance date still reach the server.
 */
function compactWorkOrderStatus(
  state: OfflineQueueCompactionState,
  statusItem: OfflineQueueStatusItem,
): void {
  const existing = state.statusMap.get(statusItem.payload.workOrderId);
  if (existing && existing.payload.assigneeId !== undefined && statusItem.payload.assigneeId === undefined) {
    state.compacted.push(existing);
  }
  state.statusMap.set(statusItem.payload.workOrderId, statusItem);
}

function compactQueueItem(item: OfflineQueueItem, state: OfflineQueueCompactionState): void {
  switch (item.type) {
    case 'work_order_create':
      state.compacted.push(item);
      break;
    case 'work_order_update':
      if (item.payload.requestId || item.payload.inspection || item.interruptedWrite) state.compacted.push(item);
      else compactWorkOrderUpdate(state.updateMap, item);
      break;
    case 'work_order_status':
      if (item.payload.acceptance || item.payload.requestId || item.interruptedWrite) state.compacted.push(item);
      else compactWorkOrderStatus(state, item);
      break;
    case 'equipment_update':
      if (item.payload.requestId) state.compacted.push(item);
      else compactEquipmentUpdate(state.equipmentUpdateMap, item);
      break;
    case 'equipment_hours':
      if (item.payload.requestId) state.compacted.push(item);
      else state.equipmentHoursMap.set(item.payload.equipmentId, item);
      break;
    case 'pm_update':
      compactPmUpdate(state.pmUpdateMap, item);
      break;
    case 'inventory_update':
      if (item.payload.requestId) state.compacted.push(item);
      else compactInventoryUpdate(state.inventoryUpdateMap, item);
      break;
    default:
      state.compacted.push(item);
      break;
  }
}

function buildCompactedQueue(
  state: OfflineQueueCompactionState, order: ReadonlyMap<string, number>,
): OfflineQueueItem[] {
  return [
    ...state.compacted,
    ...state.updateMap.values(),
    ...state.statusMap.values(),
    ...state.equipmentUpdateMap.values(),
    ...state.equipmentHoursMap.values(),
    ...state.pmUpdateMap.values(),
    ...state.inventoryUpdateMap.values(),
  ].sort((a, b) => a.timestamp - b.timestamp || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}

function payloadSizeBytes(item: OfflineQueueItem): number {
  return new Blob([JSON.stringify(item.payload)]).size;
}

function queueSizeBytes(queue: OfflineQueueItem[]): number {
  return queue.reduce((sum, qi) => sum + qi.payloadSizeBytes, 0);
}

function compactItems(queue: OfflineQueueItem[]): OfflineQueueItem[] {
  // Different writes can share a millisecond. Preserve their original order across maps.
  const order = new Map(queue.map((item, index) => [item.id, index]));
  let state = createCompactionState();
  const result: OfflineQueueItem[] = [];
  for (const item of queue) {
    // A replacement must clear both sign-off fields before any later edit or
    // completion. Folding them together changes the meaning of the reset.
    const replacement = (item.type === 'pm_update' && item.payload.templateId && item.payload.status === 'pending') ||
      (item.type === 'work_order_update' && item.payload.inspection);
    if (item.status === 'pending' && !replacement) {
      compactQueueItem(item, state);
    } else {
      // An in-flight or failed write owns its payload and retry history.
      // Never fold later edits into it or move them ahead of it.
      result.push(...buildCompactedQueue(state, order), item);
      state = createCompactionState();
    }
  }
  return result.concat(buildCompactedQueue(state, order));
}

// ─── Service ─────────────────────────────────────────────────────────────────

/** Only the last status for a job can be discarded. An earlier assignment may still have a dependent Start. */
export function reviewableStatus(items: readonly OfflineQueueItem[]): OfflineQueueStatusItem | undefined {
  const seen = new Set<string>();
  for (let index = items.length - 1; index >= 0; index--) {
    const item = items[index];
    if (item.type !== 'work_order_status' || seen.has(item.payload.workOrderId)) continue;
    if (item.status === 'failed') return item;
    seen.add(item.payload.workOrderId);
  }
}

function resumeInterrupted(item: OfflineQueueItem): OfflineQueueItem {
  return item.type === 'work_order_status' || item.type === 'work_order_update'
    ? { ...item, status: 'pending', interruptedWrite: true }
    : { ...item, status: 'pending' };
}

export class OfflineQueueService {
  private storageKey: string;

  private unreadable = false;
  private quarantined: unknown[] = [];

  constructor(readonly userId: string, readonly orgId: string) {
    this.storageKey = queueStorageKey(userId, orgId);
  }

  // ── Read operations ──────────────────────────────────────────────────────

  get recoveryRequired(): boolean {
    return this.unreadable || this.quarantined.length > 0;
  }

  /** Return all queue items (any status). */
  getAll(): OfflineQueueItem[] {
    try {
      const raw = localStorage.getItem(this.storageKey);
      const sealed = raw !== null && isSealed(raw);
      const plain = raw !== null && sealed ? openText(this.userId, this.storageKey, raw) : raw;
      const decoded = decodeOfflineQueue(plain, this.userId, this.orgId, MAX_ITEM_SIZE_BYTES, MAX_QUEUE_SIZE_BYTES);
      if (plain !== null && !sealed) {
        localStorage.setItem(this.storageKey, sealText(this.userId, this.storageKey, plain));
      }
      this.unreadable = false;
      this.quarantined = decoded.quarantined;
      return decoded.items;
    } catch {
      this.unreadable = true;
      logger.error('Offline changes cannot be read. Original data retained.');
      return [];
    }
  }

  /**
   * Pending, failed, and total counts from a single localStorage read.
   * Prefer this when a caller needs more than one count.
   */
  getCounts(): { pending: number; failed: number; total: number } {
    const queue = this.getAll();
    let pending = 0;
    let failed = 0;
    for (const item of queue) {
      if (item.status === 'pending') pending += 1;
      else if (item.status === 'failed') failed += 1;
    }
    return { pending, failed, total: queue.length };
  }

  /** Number of items with status === 'pending'. */
  getPendingCount(): number {
    return this.getCounts().pending;
  }

  /** Total item count regardless of status. */
  getCount(): number {
    return this.getCounts().total;
  }

  // ── Write operations ─────────────────────────────────────────────────────

  /** Add an item to the queue. Throws OfflineQueuePayloadError on validation failure. */
  enqueue(input: OfflineQueueEnqueueInput): OfflineQueueItem {
    const serialized = JSON.stringify(input.payload);
    const sizeBytes = new Blob([serialized]).size;

    // Guard: binary / base64 data
    if (OfflineQueueService.containsBinaryData(serialized)) {
      logger.warn('Blocked offline queue item containing binary data');
      toast.error('Cannot save offline', {
        description: 'This item contains file data that cannot be saved locally.',
      });
      throw new OfflineQueuePayloadError('Payload contains binary data');
    }

    // Guard: single-item size
    if (sizeBytes > MAX_ITEM_SIZE_BYTES) {
      logger.warn(`Offline queue item too large: ${sizeBytes} bytes (limit: ${MAX_ITEM_SIZE_BYTES})`);
      toast.error('Cannot save offline', {
        description: 'This item is too large to save locally. Try again when online.',
      });
      throw new OfflineQueuePayloadError(`Payload exceeds ${MAX_ITEM_SIZE_BYTES / 1024}KB limit`);
    }

    const currentQueue = this.getAll();

    // Dedupe: an accidental double-submit of the same equipment create (same
    // type + identical payload) while offline should not queue two rows. We
    // match on the serialized payload so a deliberately different second record
    // (even one sharing a serial number) is still queued — serials are not
    // unique. Only pending/processing items are considered.
    if (input.type === 'equipment_create' || input.type === 'equipment_create_full') {
      const existingDuplicate = currentQueue.find(
        qi =>
          qi.type === input.type &&
          (qi.status === 'pending' || qi.status === 'processing') &&
          JSON.stringify({ ...qi.payload, requestId: undefined }) ===
            JSON.stringify({ ...input.payload, requestId: undefined }),
      );
      if (existingDuplicate) {
        logger.info('Skipping duplicate offline equipment create enqueue', {
          queueItemId: existingDuplicate.id,
          type: input.type,
        });
        return existingDuplicate;
      }
    }

    // Guard: total queue storage budget. There is no item-count limit — a
    // crew can be without signal for days — so when the budget is hit, first
    // fold repeat edits to the same record together (what sync does anyway).
    // An older item is never dropped to make room: that would lose work the
    // user was told is saved and could remove a create later items depend on.
    let queue = [...currentQueue];
    if (queueSizeBytes(queue) + sizeBytes > MAX_QUEUE_SIZE_BYTES) {
      if (!queue.some(qi => qi.status === 'processing')) {
        queue = compactItems(queue).map(qi => ({ ...qi, payloadSizeBytes: payloadSizeBytes(qi) }));
      }
      if (queueSizeBytes(queue) + sizeBytes > MAX_QUEUE_SIZE_BYTES) {
        logger.warn('Offline queue storage budget exceeded');
        toast.error('Offline queue full', {
          description: 'This change was not saved. Reconnect to sync your queued changes, then try again.',
        });
        throw new OfflineQueuePayloadError('Queue storage budget exceeded');
      }
    }

    const fullItem: OfflineQueueItem = {
      ...input,
      id: crypto.randomUUID(),
      retryCount: 0,
      maxRetries: 5,
      status: 'pending',
      payloadSizeBytes: sizeBytes,
      timestamp: Date.now(),
    } as OfflineQueueItem;

    queue.push(fullItem);
    this.persist(queue);

    return fullItem;
  }

  /** Another tab may have retried the change while the confirmation was open. */
  discardFailedStatus(id: string): void {
    const queue = this.getAll();
    const current = reviewableStatus(queue);
    if (current?.id !== id) return;
    this.persist(queue.filter(item => item !== current));
  }

  /** Remove a single item by id. */
  remove(id: string): void {
    const queue = this.getAll().filter(i => i.id !== id);
    this.persist(queue);
  }

  /** Remove one completed write and advance its dependents in the same storage update. */
  private acknowledge(id: string, advance: (entry: OfflineQueueItem) => boolean): void {
    const queue = this.getAll();
    const index = queue.findIndex(entry => entry.id === id);
    if (index < 0) return;
    queue.splice(index, 1);
    for (const entry of queue.slice(index)) {
      if (entry.status === 'pending' && advance(entry)) entry.payloadSizeBytes = payloadSizeBytes(entry);
    }
    this.persist(queue);
  }

  /** Advance only dependent reads of the exact values locked by this meter operation. */
  acknowledgeMeter(item: OfflineQueueEquipmentHoursItem, receipt: MeterReceipt): void {
    this.acknowledge(item.id, entry => {
      if ((entry.type !== 'equipment_update' && entry.type !== 'equipment_hours') ||
          entry.payload.equipmentId !== item.payload.equipmentId) return false;
      if (entry.type === 'equipment_update' && entry.payload.serverUpdatedAt === receipt.previousRevision) {
        entry.payload.serverUpdatedAt = receipt.savedRevision;
      } else if (entry.type === 'equipment_hours' && entry.payload.expectedHours === receipt.previousHours) {
        entry.payload.expectedHours = receipt.savedHours;
      } else return false;
      return true;
    });
  }

  acknowledgeRevision(
    item: OfflineQueuePMUpdateItem | OfflineQueueStatusItem | OfflineQueueUpdateItem |
      OfflineQueueInventoryCreateItem | OfflineQueueInventoryUpdateItem | OfflineQueueInventoryAdjustItem |
      OfflineQueueEquipmentUpdateItem | OfflineQueuePartUseItem,
    revision: string,
    receipt?: { previousRevision?: string; pmId?: string; pmRevision?: string },
  ): void {
    this.acknowledge(item.id, entry => {
      if (item.type === 'equipment_update') {
        if (entry.type !== 'equipment_update' || entry.payload.equipmentId !== item.payload.equipmentId ||
            entry.payload.serverUpdatedAt !== item.payload.serverUpdatedAt) return false;
        entry.payload.serverUpdatedAt = revision;
        return true;
      }
      if (item.type === 'inventory_create' || item.type === 'inventory_update' ||
          item.type === 'inventory_adjust' || item.type === 'work_order_part_use') {
        const baseline = item.type === 'inventory_create' ? new Date(item.timestamp).toISOString()
          : item.type === 'inventory_update' ? item.payload.version : receipt?.previousRevision;
        if (entry.type !== 'inventory_update' || !baseline ||
            entry.payload.itemId !== item.payload.itemId || entry.payload.version !== baseline) return false;
        entry.payload.version = revision;
        return true;
      }
      // A checklist and its order can change together. Save both new baselines
      // in the same queue write, before either dependent edit can run.
      if (entry.type === 'work_order_update' && item.type === 'pm_update') {
        const change = entry.payload.inspection;
        if (!change || change.id !== item.payload.pmId || change.version !== item.payload.serverUpdatedAt) return false;
        change.version = revision;
        return true;
      }
      if (item.type === 'work_order_update' && item.payload.inspection && receipt?.pmRevision && receipt.pmId) {
        const source = item.payload.inspection;
        const created = source.action === 'create';
        const id = created ? offlinePmPlaceholder(item.id) : source.id;
        if (entry.type === 'pm_update' && entry.payload.pmId === id &&
            (created || entry.payload.serverUpdatedAt === source.version)) {
          entry.payload.pmId = receipt.pmId;
          entry.payload.serverUpdatedAt = receipt.pmRevision;
          return true;
        }
        if (entry.type === 'work_order_update' && entry.payload.workOrderId === item.payload.workOrderId &&
            entry.payload.serverUpdatedAt === item.payload.serverUpdatedAt && entry.payload.inspection &&
            entry.payload.inspection.id === id && (created || entry.payload.inspection.version === source.version)) {
          entry.payload.inspection.id = receipt.pmId;
          entry.payload.inspection.version = receipt.pmRevision;
        }
      }
      if (entry.type === 'pm_update') {
        if (item.type !== 'pm_update' || entry.payload.pmId !== item.payload.pmId) return false;
      } else if (entry.type === 'work_order_status' || entry.type === 'work_order_update') {
        // Explicit acceptance must still prove the originally reviewed state.
        if (item.type === 'pm_update' || (entry.type === 'work_order_status' && entry.payload.acceptance) ||
            entry.payload.workOrderId !== item.payload.workOrderId) return false;
      } else return false;
      if (entry.payload.serverUpdatedAt !== item.payload.serverUpdatedAt) return false;
      entry.payload.serverUpdatedAt = revision;
      return true;
    });
  }

  /**
   * Atomically remove a processed item and append follow-up items in the same
   * localStorage write. This prevents a race where the original item is gone
   * but the follow-ups were never persisted (e.g. quota exceeded between two
   * separate calls). If any follow-up fails validation the entire operation is
   * aborted and the original item stays in the queue so the processor can
   * retry on the next sync cycle.
   */
  replaceWithFollowUps(removeId: string, followUps: OfflineQueueEnqueueInput[]): OfflineQueueItem[] {
    const current = this.getAll();
    const position = current.findIndex(i => i.id === removeId);
    // Follow-ups keep the replaced item's place in line so items queued after
    // it (which may depend on the follow-up) still replay in causal order.
    const followUpTimestamp = current[position]?.timestamp ?? Date.now();

    // Build and validate each follow-up item before touching storage.
    const followUpItems: OfflineQueueItem[] = [];
    for (const input of followUps) {
      const serialized = JSON.stringify(input.payload);
      const sizeBytes = new Blob([serialized]).size;

      if (OfflineQueueService.containsBinaryData(serialized)) {
        throw new OfflineQueuePayloadError('Follow-up payload contains binary data');
      }
      if (sizeBytes > MAX_ITEM_SIZE_BYTES) {
        throw new OfflineQueuePayloadError(`Follow-up payload exceeds ${MAX_ITEM_SIZE_BYTES / 1024}KB limit`);
      }

      followUpItems.push({
        ...input,
        id: crypto.randomUUID(),
        retryCount: 0,
        maxRetries: 5,
        status: 'pending' as const,
        payloadSizeBytes: sizeBytes,
        timestamp: followUpTimestamp,
      } as OfflineQueueItem);
    }

    current.splice(position < 0 ? current.length : position, position < 0 ? 0 : 1, ...followUpItems);
    this.persist(current);
    return followUpItems;
  }

  /** Remove all items. */
  clear(): void {
    try {
      localStorage.removeItem(this.storageKey);
    } catch {
      logger.error('Failed to clear offline queue');
    }
  }

  /** Mark an item as processing / pending / failed. */
  updateStatus(id: string, status: OfflineQueueItemStatus, lastError?: string): void {
    const queue = this.getAll().map(i => {
      if (i.id !== id) return i;
      return { ...i, status, lastError: lastError ?? i.lastError };
    });
    this.persist(queue);
  }

  /** Increment retryCount and keep status as 'pending' for the next sync attempt. */
  updateRetry(id: string, retryCount: number, lastError?: string): void {
    const queue = this.getAll().map(i => {
      if (i.id !== id) return i;
      return { ...i, retryCount, status: 'pending' as const, lastError: lastError ?? i.lastError };
    });
    this.persist(queue);
  }

  /**
   * Update the payload of an existing queue item (e.g. editing a queued create before sync).
   * Merges `updates` into the existing payload — does NOT replace it entirely.
   * Returns true if the item was found and updated.
   */
  /**
   * Persist the server equipment id for an equipment create queue item without
   * touching payload bytes (avoids MAX_ITEM_SIZE_BYTES failures).
   */
  updateSyncedEquipmentId(id: string, serverEquipmentId: string, revision?: string): boolean {
    const queue = this.getAll();
    const idx = queue.findIndex(i => i.id === id);
    if (idx === -1) return false;

    queue[idx] = {
      ...queue[idx],
      syncedEquipmentId: serverEquipmentId,
      syncedEquipmentRevision: revision,
    };
    this.persist(queue);
    return true;
  }

  updatePayload(
    id: string,
    updates: Record<string, unknown>,
    options: { syncBookkeeping?: boolean } = {},
  ): boolean {
    const queue = this.getAll();
    const idx = queue.findIndex(i => i.id === id);
    if (idx === -1) return false;

    const item = queue[idx];
    const mergedPayload = { ...item.payload, ...updates };
    const serialized = JSON.stringify(mergedPayload);
    const sizeBytes = new Blob([serialized]).size;

    // The size cap guards what users can queue. Replay progress markers
    // (server ids, uploaded photo keys) must always be saved, even on an item
    // accepted right at the cap — losing one means a duplicate on resume.
    if (sizeBytes > MAX_ITEM_SIZE_BYTES && !options.syncBookkeeping) {
      logger.warn(`updatePayload: merged payload too large (${sizeBytes} bytes)`);
      return false;
    }

    queue[idx] = {
      ...item,
      payload: mergedPayload,
      payloadSizeBytes: sizeBytes,
      // A user edit bumps the timestamp so it re-sorts on next compact. Sync
      // bookkeeping keeps it so the item stays ahead of items that depend on it.
      timestamp: options.syncBookkeeping ? item.timestamp : Date.now(),
    } as OfflineQueueItem;

    this.persist(queue);
    return true;
  }

  /**
   * Get a single queue item by ID. Returns undefined if not found.
   */
  getById(id: string): OfflineQueueItem | undefined {
    return this.getAll().find(i => i.id === id);
  }

  /**
   * Compact the queue for efficient syncing.
   * - Multiple updates to the same workOrderId are merged into one (latest values per field).
   * - Updates to a queued create (same equipmentId + title match) are folded into the create payload.
   * - Multiple status changes to the same workOrderId keep only the latest.
   *
   * Call this before processAll() to reduce network round-trips after an all-day offline session.
   */
  compact(): void {
    const queue = this.getAll();
    if (queue.length <= 1) return;

    // PM updates collapse by pmId so a 50-item checklist edit session yields
    // one network call. PM inits are NOT compacted because each binds to a
    // distinct work-order/equipment pair.
    this.persist(compactItems(queue));
  }

  /**
   * Return items left in `processing` to `pending`. An item stays `processing`
   * only while a sync run is handling it, so any found outside a run were
   * interrupted (tab closed, app killed, crash) and would otherwise never be
   * picked up again. Returns how many items were recovered.
   */
  recoverInterrupted(): number {
    const queue = this.getAll();
    const interrupted = queue.filter(i => i.status === 'processing').length;
    if (interrupted === 0) return 0;
    this.persist(
      queue.map(i => (i.status === 'processing' ? resumeInterrupted(i) : i)),
    );
    return interrupted;
  }

  /** Put an item back to `pending` without counting a retry (network dropped mid-sync). */
  releaseToPending(id: string): void {
    this.persist(
      this.getAll().map(i => (i.id === id ? resumeInterrupted(i) : i)),
    );
  }

  /** Reset all failed items back to pending so they can be retried. */
  retryFailedItems(): void {
    const queue = this.getAll().map(i => {
      if (i.status !== 'failed') return i;
      return { ...i, status: 'pending' as const, retryCount: 0, lastError: undefined };
    });
    this.persist(queue);
  }

  /**
   * Rewrite placeholder ids in all pending/processing/failed queue items after
   * a parent create syncs. Persists immediately so remaps survive tab close.
   */
  applyPlaceholderRemap(remap: PlaceholderRemap, createdRevision?: string): void {
    const queue = this.getAll();
    if (queue.length === 0) return;
    const rewritten = rewriteQueueItemsPlaceholders(queue, remap);
    if (createdRevision) {
      for (const [index, entry] of rewritten.entries()) {
        const original = queue[index];
        // An order edit can reference both an offline job and its checklist.
        // Resolve each version only when its own placeholder becomes real.
        if (entry.type === 'work_order_update' && original.type === 'work_order_update' &&
            entry.payload.inspection?.id && original.payload.inspection?.id &&
            entry.payload.inspection.id !== original.payload.inspection.id) {
          entry.payload.inspection.version = createdRevision;
          entry.payloadSizeBytes = payloadSizeBytes(entry);
        }
        if ((entry.type === 'pm_update' && original.type === 'pm_update' && original.payload.pmId !== entry.payload.pmId) ||
            (entry.type === 'equipment_update' && original.type === 'equipment_update' &&
              original.payload.equipmentId !== entry.payload.equipmentId) ||
            ((entry.type === 'work_order_update' || entry.type === 'work_order_status') &&
              (original.type === 'work_order_update' || original.type === 'work_order_status') &&
              original.payload.workOrderId !== entry.payload.workOrderId)) {
          // Device timestamps on placeholders are never server revisions.
          entry.payload.serverUpdatedAt = createdRevision;
          entry.payloadSizeBytes = payloadSizeBytes(entry);
        }
      }
    }
    this.persist(rewritten);
  }

  /** Collect image blob keys referenced by a queue item (for cleanup). */
  static collectImageRefsFromItem(item: OfflineQueueItem): string[] {
    const payload = item.payload as Record<string, unknown>;
    const refs = payload.imageRefs;
    if (!Array.isArray(refs)) return [];
    return collectImageRefIds(
      refs.filter((ref): ref is OfflineQueueImageRef => {
        return (
          ref !== null &&
          typeof ref === 'object' &&
          typeof (ref as OfflineQueueImageRef).blobKey === 'string'
        );
      }),
    );
  }

  // ── Internals ────────────────────────────────────────────────────────────

  private persist(queue: OfflineQueueItem[]): void {
    try {
      if (this.unreadable) throw new OfflineQueuePayloadError('Cannot overwrite unreadable changes');
      const encoded = JSON.stringify({ version: 1, items: queue, quarantined: this.quarantined });
      if (queue.length || this.quarantined.length) {
        localStorage.setItem(this.storageKey, sealText(this.userId, this.storageKey, encoded));
      } else {
        localStorage.removeItem(this.storageKey);
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event(OFFLINE_QUEUE_CHANGED_EVENT));
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'QuotaExceededError') {
        logger.error('localStorage quota exceeded during offline queue write');
        toast.error('Device storage full', {
          description: 'Cannot save offline. Free storage and try again.',
        });
        throw new OfflineQueuePayloadError('localStorage quota exceeded');
      }
      throw e;
    }
  }

  /**
   * Heuristic: detect base64 image data or data URIs.
   * Made static so it can be tested independently.
   */
  static containsBinaryData(serialized: string): boolean {
    // data URIs: data:image/..., data:application/octet-stream
    if (/data:[a-z]+\/[a-z0-9.+-]+;base64,/i.test(serialized)) return true;
    // Large contiguous base64-like blocks (>10 KB of chars)
    if (/[A-Za-z0-9+/=]{10000,}/.test(serialized)) return true;
    return false;
  }
}
