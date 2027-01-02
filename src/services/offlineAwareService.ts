import { beginSubmission } from '@/utils/replayKey';
import type { InspectionChange } from './offlineQueueService';
import { editOrderInspection, writeOrderStatus, writeWorkOrderDetails } from './offlineQueueWorkOrderUpdate';
/**
 * Offline-Aware Service
 *
 * Wraps WorkOrderService, EquipmentService, and notes services with a two-tier
 * offline strategy:
 *  1. FAST PRE-CHECK: If navigator.onLine is false, queue immediately (instant feedback)
 *  2. FALLBACK CATCH: If the Supabase call throws a network error, queue as backup
 *
 * Supports: work orders, equipment create/update, working hours, equipment notes,
 * work order notes (text only — no images).
 *
 * @see https://github.com/Columbia-Cloudworks-LLC/EquipQR/issues/536
 */

import { recordCharge } from './workOrderCharge';
import { supabase } from '@/integrations/supabase/client';
import { WorkOrderService } from '@/features/work-orders/services/workOrderService';
import { EquipmentService } from '@/features/equipment/services/EquipmentService';
import { updateEquipmentWorkingHours } from '@/features/equipment/services/equipmentWorkingHoursService';
import { createEquipmentNoteWithImages } from '@/features/equipment/services/equipmentNotesService';
import { createWorkOrderNoteWithImages, type WorkOrderNote } from '@/features/work-orders/services/workOrderNotesService';
import { logger } from '@/utils/logger';
import { getErrorMessage, isNetworkError } from '@/utils/errorHandling';
import type { CreateWorkOrderData } from '@/features/work-orders/hooks/useWorkOrderCreation';
import type { UpdateWorkOrderData } from '@/features/work-orders/hooks/useWorkOrderUpdate';
import {
  buildWorkOrderStatusUpdatePayload,
  buildWorkOrderUpdatePayload,
} from '@/features/work-orders/utils/workOrderUpdatePayload';
import type { WorkOrder, WorkOrderStatus } from '@/features/work-orders/types/workOrder';
import type { EquipmentNote } from '@/features/equipment/types/equipmentNotes';
import type {
  Equipment,
  QuickEquipmentCreateData,
  EquipmentCreateData,
  EquipmentUpdateData,
} from '@/features/equipment/services/EquipmentService';
import type { UpdateWorkingHoursData } from '@/features/equipment/services/equipmentWorkingHoursService';
import { OfflineQueueService, OfflineQueuePayloadError } from './offlineQueueService';
import type {
  OfflineCharge,
  OfflineQueueEnqueueInput,
  WorkOrderServerSnapshot,
  OfflineQueueImageRef,
} from './offlineQueueService';
import { stageQueueImageRefs } from './offlineQueueImageRefs';
import { isOfflinePlaceholderId } from './offlineQueuePlaceholders';
import type {
  PMChecklistItem,
  PreventativeMaintenance,
  UpdatePMData,
} from '@/features/pm-templates/services/preventativeMaintenanceService';
import {
  createPM,
  updatePM,
  deletePM,
  type ReviewedInspection,
} from '@/features/pm-templates/services/preventativeMaintenanceService';

import TeamRepository from '@/features/teams/services/repositories/TeamRepository';
import type { TeamInsert, TeamWithMembers } from '@/features/teams/types/team';
import {
  adjustInventoryQuantity,
  createInventoryItem,
  updateInventoryItem,
} from '@/features/inventory/services/inventoryService';
import type { InventoryItem, InventoryQuantityAdjustment } from '@/features/inventory/types/inventory';
import type { InventoryItemFormData } from '@/features/inventory/schemas/inventorySchema';

// ─── Result type ─────────────────────────────────────────────────────────────

export interface OfflineAwareResult<T> {
  data: T | null;
  queuedOffline: boolean;
  queueItemId?: string;
  /** The exact timestamp used to display a newly queued record. */
  queuedAt?: number;
}

// ─── Queue helpers ───────────────────────────────────────────────────────────

const OFFLINE_SAVE_FAILED_MESSAGE = 'Cannot save offline — please try again when connected.';

/** Log lines for one queued mutation. */
interface QueueLog {
  /** `logger.info` message once the item is in the queue. */
  queued: string;
  /** `logger.error` message when queueing fails for any reason other than payload validation. */
  failed: string;
  /** Extra fields for the `queued` log line (the queue item id is always included). */
  context?: Record<string, unknown>;
}

/**
 * Payload validation errors pass through unchanged (the data cannot be saved
 * offline either). Anything else is logged and replaced by a generic
 * "cannot save offline" error that keeps the original as `cause`.
 */
function toEnqueueFailure(err: unknown, failedMessage: string): Error {
  if (err instanceof OfflineQueuePayloadError) return err;
  logger.error(failedMessage, err);
  return Object.assign(new Error(OFFLINE_SAVE_FAILED_MESSAGE), { cause: err });
}

/** Names of the fields the caller actually set, for field-level conflict resolution on replay. */
function definedFieldNames(data: object): string[] {
  return Object.entries(data)
    .filter(([, value]) => value !== undefined)
    .map(([key]) => key);
}

/** Stand-in `serverUpdatedAt` for a queued status change made without knowing the work order's version. */
export const UNKNOWN_SERVER_VERSION = 'unknown';

/** Supabase reports a failed request as a plain object, not an Error, so check its message too. */
function isConnectionFailure(error: unknown): boolean {
  return isNetworkError(error) || isNetworkError(getErrorMessage(error));
}

// ─── Service ─────────────────────────────────────────────────────────────────

export class OfflineAwareWorkOrderService {
  private service: WorkOrderService;
  private queueService: OfflineQueueService;

  /**
   * @param orgId - Organization ID (always available inside dashboard)
   * @param userId - User ID (always available inside ProtectedRoute)
   *
   * The queue service is created internally using userId + orgId.
   * It writes to the same localStorage key as the context's instance,
   * so the PendingSyncBanner will see the queued items after a refresh().
   */
  constructor(
    private orgId: string,
    private userId: string,
  ) {
    this.service = new WorkOrderService(orgId);
    this.queueService = new OfflineQueueService(userId, orgId);
  }

  /**
   * True when a change must wait in the queue instead of being sent now:
   *
   * - there is no connection;
   * - it targets a record created offline, which has only a placeholder id
   *   (`offline-…`) until its own create syncs;
   * - earlier changes are still waiting to sync. That is the moment right
   *   after the signal returns. Sent straight away, a new change would reach
   *   the server before the older ones it follows or depends on: an older
   *   queued edit would then overwrite it, and a record it points at (a team
   *   or equipment created offline) would not exist yet. Joining the queue
   *   keeps everything in the order it was made; sync starts within seconds.
   */
  shouldQueue(recordId?: string): boolean {
    if (!navigator.onLine) return true;
    if (recordId && isOfflinePlaceholderId(recordId)) return true;
    return this.queueService
      .getAll()
      .some(item => item.status === 'pending' || item.status === 'processing');
  }

  // ── Create ─────────────────────────────────────────────────────────────

  async createWorkOrder(
    data: CreateWorkOrderData,
    resolvedAssigneeId?: string,
  ): Promise<OfflineAwareResult<WorkOrder>> {
    const submission = beginSubmission(['offline-work-order', this.orgId, this.userId, data, resolvedAssigneeId]);
    data = { ...data, requestId: data.requestId ?? submission.requestId };
    const enqueue = async () => {
      const queued = await this.queueCreate(data, resolvedAssigneeId);
      submission.acknowledge();
      return queued;
    };
    // ── TIER 1: Fast pre-check — skip network entirely when offline ──
    if (this.shouldQueue(data.equipmentId)) {
      return enqueue();
    }

    // ── TIER 2: Attempt real call, catch network errors as fallback ──
    try {
      const assigneeId = resolvedAssigneeId ?? data.assigneeId;
      let status: 'submitted' | 'assigned' = 'submitted';
      if (assigneeId) status = 'assigned';

      const response = await this.service.create({
        id: data.requestId,
        title: data.title,
        description: data.description,
        equipment_id: data.equipmentId,
        priority: data.priority,
        due_date: data.dueDate,
        due_date_has_time: data.dueDateHasTime ?? false,
        estimated_hours: data.estimatedHours,
        assignee_id: assigneeId,
        status,
        created_by: this.userId,
        has_pm: data.hasPM || false,
      });

      if (!response.success || !response.data) {
        throw new Error(response.error || 'Failed to create work order');
      }

      submission.acknowledge();
      return { data: response.data, queuedOffline: false };
    } catch (error) {
      // Fallback: if it's a network error, queue locally
      if (isNetworkError(error)) {
        return enqueue();
      }
      throw error;
    }
  }

  // ── Update ─────────────────────────────────────────────────────────────

  async updateWorkOrder(
    workOrderId: string,
    data: UpdateWorkOrderData,
    serverUpdatedAt?: string,
    serverSnapshot?: WorkOrderServerSnapshot,
    inspection?: InspectionChange,
  ): Promise<OfflineAwareResult<Record<string, unknown>>> {
    const submission = beginSubmission([
      inspection ? 'inspection' : 'order-details', this.orgId, this.userId, workOrderId, serverUpdatedAt, data, inspection,
    ]);
    const result = await this.runOrQueue<Record<string, unknown>>(async () => {
      if (inspection) {
        return editOrderInspection(this.orgId, workOrderId, data, serverUpdatedAt, inspection, submission.requestId);
      }
      if (serverUpdatedAt) {
        const saved = await writeWorkOrderDetails(this.orgId, workOrderId, data, serverUpdatedAt, submission.requestId);
        if (!saved) throw new Error('Work order changed. Review the latest details.');
        return saved;
      }
      const write = supabase.from('work_orders').update(buildWorkOrderUpdatePayload(data))
        .eq('id', workOrderId).eq('organization_id', this.orgId);
      const { data: saved, error } = await write.select().single();
      if (error) throw error;
      return saved;
    }, () => this.queueUpdate(workOrderId, data, serverUpdatedAt, serverSnapshot, inspection, submission.requestId));
    submission.acknowledge();
    return result;
  }

  // ── Status Change ──────────────────────────────────────────────────────

  /**
   * @param assigneeId - `undefined` leaves the assignee unchanged, `null`
   *   unassigns, a user id assigns ("Assign & Start").
   */
  async updateStatus(
    workOrderId: string,
    newStatus: WorkOrderStatus,
    serverUpdatedAt?: string,
    assigneeId?: string | null,
    acceptance?: { expectedAssigneeId: string | null },
  ): Promise<OfflineAwareResult<Record<string, unknown>>> {
    const event = { requestId: crypto.randomUUID(), occurredAt: Date.now() };
    const queue = () => this.queueStatus(workOrderId, newStatus, event, serverUpdatedAt, assigneeId, acceptance);
    if (this.shouldQueue(workOrderId)) return queue();
    return this.runOrQueue<Record<string, unknown>>(async () => {
      const fields = buildWorkOrderStatusUpdatePayload(newStatus, assigneeId, {
        queuedAt: event.occurredAt, acceptingRequest: !!acceptance,
      });
      if (serverUpdatedAt) {
        const saved = await writeOrderStatus(this.orgId, workOrderId, serverUpdatedAt, event.requestId, fields, acceptance);
        if (!saved) throw new Error('Work order already changed. Review the status and assignment.');
        return saved;
      }
      const write = supabase.from('work_orders').update(fields)
        .eq('id', workOrderId).eq('organization_id', this.orgId);
      if (acceptance) {
        write.eq('status', 'submitted');
        if (acceptance.expectedAssigneeId) write.eq('assignee_id', acceptance.expectedAssigneeId);
        else write.is('assignee_id', null);
      }
      const { data, error } = await write.select().single();

      if (error) throw error;
      return data;
    }, queue);
  }

  // ── Private queue helpers ──────────────────────────────────────────────

  /** Adds one mutation to the offline queue for this user and organization. */
  private enqueueOffline<T>(
    entry: Pick<OfflineQueueEnqueueInput, 'type' | 'payload'>,
    log: QueueLog,
  ): OfflineAwareResult<T> {
    try {
      const item = this.queueService.enqueue({
        ...entry,
        organizationId: this.orgId,
        userId: this.userId,
      });
      logger.info(log.queued, { queueItemId: item.id, ...log.context });
      return { data: null, queuedOffline: true, queueItemId: item.id,
        ...(item.type === 'inventory_create' ? { queuedAt: item.timestamp } : {}) };
    } catch (err) {
      throw toEnqueueFailure(err, log.failed);
    }
  }

  /** Stores photos in the offline blob store so a queued item can reference them. */
  private async stageImages(images: File[], failedMessage: string): Promise<OfflineQueueImageRef[]> {
    try {
      return await stageQueueImageRefs(this.userId, this.orgId, images);
    } catch (err) {
      throw toEnqueueFailure(err, failedMessage);
    }
  }

  private async queueCreate(
    data: CreateWorkOrderData,
    resolvedAssigneeId?: string,
  ): Promise<OfflineAwareResult<WorkOrder>> {
    const failed = 'Failed to enqueue offline create';
    const { images, ...payloadWithoutImages } = data;
    const imageRefs = images?.length ? await this.stageImages(images, failed) : undefined;

    return this.enqueueOffline(
      {
        type: 'work_order_create',
        payload: {
          ...payloadWithoutImages,
          assigneeId: resolvedAssigneeId ?? data.assigneeId,
          imageRefs,
        },
      },
      { queued: 'Work order create queued offline', failed },
    );
  }

  private queueUpdate(
    workOrderId: string,
    data: UpdateWorkOrderData,
    serverUpdatedAt?: string,
    serverSnapshot?: WorkOrderServerSnapshot,
    inspection?: InspectionChange,
    requestId?: string,
  ): OfflineAwareResult<Record<string, unknown>> {
    return this.enqueueOffline(
      {
        type: 'work_order_update',
        payload: {
          workOrderId,
          data,
          changedFields: definedFieldNames(data),
          serverUpdatedAt,
          serverSnapshot,
          requestId,
          ...(inspection ? { inspection } : {}),
        },
      },
      {
        queued: 'Work order update queued offline',
        failed: 'Failed to enqueue offline update',
        context: { workOrderId },
      },
    );
  }

  private queueStatus(
    workOrderId: string,
    newStatus: WorkOrderStatus,
    event: { requestId: string; occurredAt: number },
    serverUpdatedAt?: string,
    assigneeId?: string | null,
    acceptance?: { expectedAssigneeId: string | null },
  ): OfflineAwareResult<Record<string, unknown>> {
    return this.enqueueOffline(
      {
        type: 'work_order_status',
        payload: {
          ...event,
          workOrderId,
          newStatus,
          serverUpdatedAt,
          ...(acceptance ? { acceptance } : {}),
          ...(assigneeId !== undefined ? { assigneeId } : {}),
        },
      },
      {
        queued: 'Work order status queued offline',
        failed: 'Failed to enqueue offline status update',
        context: { workOrderId, newStatus },
      },
    );
  }

  // ── Equipment Create (Quick) ─────────────────────────────────────────────

  async createEquipmentQuick(
    data: QuickEquipmentCreateData,
  ): Promise<OfflineAwareResult<{ id: string; [key: string]: unknown }>> {
    const submission = beginSubmission(['quick', this.orgId, this.userId, data]);
    const result = await this.createEquipment(
      () => EquipmentService.createQuick(this.orgId, data, submission.requestId),
      () => this.queueEquipmentCreateQuick({ ...data, requestId: submission.requestId }),
    );
    submission.acknowledge();
    return result;
  }

  // ── Equipment Create (Full) ──────────────────────────────────────────────

  async createEquipmentFull(
    data: EquipmentCreateData,
  ): Promise<OfflineAwareResult<{ id: string; [key: string]: unknown }>> {
    const submission = beginSubmission(['equipment', this.orgId, this.userId, data]);
    const result = await this.createEquipment(
      () => EquipmentService.create(this.orgId, data, submission.requestId),
      () => this.queueEquipmentCreateFull({ ...data, requestId: submission.requestId }),
    );
    submission.acknowledge();
    return result;
  }

  /** Shared online/offline flow for the quick and full equipment create forms. */
  private async createEquipment(
    create: () => ReturnType<typeof EquipmentService.create>,
    queue: () => OfflineAwareResult<{ id: string; [key: string]: unknown }>,
  ): Promise<OfflineAwareResult<{ id: string; [key: string]: unknown }>> {
    if (this.shouldQueue()) return queue();
    try {
      const result = await create();
      if (!result.success || !result.data) throw new Error(result.error || 'Failed to create equipment');
      return { data: result.data, queuedOffline: false };
    } catch (error) {
      if (isNetworkError(error)) return queue();
      throw error;
    }
  }

  // ── Equipment Update ────────────────────────────────────────────────────

  async updateEquipment(
    equipmentId: string,
    data: EquipmentUpdateData,
    serverUpdatedAt?: string,
  ): Promise<OfflineAwareResult<Equipment>> {
    const submission = beginSubmission(['equipment-edit', this.orgId, this.userId, equipmentId, serverUpdatedAt, data]);
    const queue = () => this.queueEquipmentUpdate(equipmentId, data, serverUpdatedAt, submission.requestId);
    const result = this.shouldQueue(equipmentId) ? queue() : await this.runOrQueue(async () => {
      const saved = await EquipmentService.update(this.orgId, equipmentId, data, serverUpdatedAt, submission.requestId);
      if (!saved.success || !saved.data) throw new Error(saved.error || 'Failed to update equipment');
      return saved.data;
    }, queue);
    submission.acknowledge();
    return result;
  }

  // ── Teams ────────────────────────────────────────────────────────────────

  /**
   * `team.id` is generated by the caller, so the team can be picked for
   * equipment straight away and a replayed create cannot make a second team.
   */
  async createTeam(
    team: TeamInsert & { id: string },
    creatorId: string,
  ): Promise<OfflineAwareResult<TeamWithMembers>> {
    const queue = () =>
      this.enqueueOffline<TeamWithMembers>(
        { type: 'team_create', payload: { team, creatorId } },
        {
          queued: 'Team create queued offline',
          failed: 'Failed to enqueue offline team create',
          context: { teamId: team.id },
        },
      );
    return this.runOrQueue(() => TeamRepository.createTeamWithCreator(team, creatorId), queue);
  }

  // ── Inventory ────────────────────────────────────────────────────────────

  /** `itemId` is generated by the caller (see `createTeam`). */
  async createInventoryItem(
    itemId: string,
    formData: InventoryItemFormData,
  ): Promise<OfflineAwareResult<InventoryItem>> {
    const queue = (createAttempted: boolean) =>
      this.enqueueOffline<InventoryItem>(
        {
          type: 'inventory_create',
          // Always stated, `false` included: a queued create without the
          // marker predates it and has to be treated as possibly sent.
          payload: {
            itemId, formData, createAttempted,
            pendingGroupId: formData.alternateGroupMode === 'new'
              ? crypto.randomUUID()
              : formData.alternateGroupMode === 'existing' ? formData.alternateGroupId ?? undefined : undefined,
          },
        },
        {
          queued: 'Inventory item create queued offline',
          failed: 'Failed to enqueue offline inventory item create',
          context: { itemId },
        },
      );
    if (this.shouldQueue()) return queue(false);
    try {
      return { data: await createInventoryItem(this.orgId, formData, this.userId, itemId), queuedOffline: false };
    } catch (error) {
      // The request went out and its answer was lost, so the item may exist
      // on the server already. Queue it marked as such.
      if (isConnectionFailure(error)) return queue(true);
      throw error;
    }
  }

  /**
   * Queues deleting an inventory item on the server. For an item created
   * offline that is deleted before its create is known to have failed: the
   * create is taken out of the queue by the caller, and this removes any
   * copy an earlier attempt left on the server.
   */
  queueInventoryDelete(itemId: string): OfflineAwareResult<null> {
    return this.enqueueOffline(
      { type: 'inventory_delete', payload: { itemId } },
      {
        queued: 'Inventory item delete queued offline',
        failed: 'Failed to enqueue offline inventory item delete',
        context: { itemId },
      },
    );
  }

  async updateInventoryItem(
    itemId: string,
    formData: Partial<InventoryItemFormData>,
    version?: string,
  ): Promise<OfflineAwareResult<InventoryItem>> {
    const submission = beginSubmission(['inventory-edit', this.orgId, this.userId, itemId, version, formData]);
    const { requestId } = submission;
    const queue = () =>
      this.enqueueOffline<InventoryItem>(
        { type: 'inventory_update', payload: { itemId, formData, version, requestId } },
        {
          queued: 'Inventory item update queued offline',
          failed: 'Failed to enqueue offline inventory item update',
          context: { itemId },
        },
      );
    const result = await this.runOrQueue(() => updateInventoryItem(this.orgId, itemId, formData, version, requestId), queue);
    submission.acknowledge();
    return result;
  }

  /**
   * Resolves to the new quantity when sent, or null when queued.
   *
   * Never infer a successful adjustment from another user's similar movement.
   */
  async adjustInventoryQuantity(
    adjustment: InventoryQuantityAdjustment,
  ): Promise<OfflineAwareResult<number>> {
    const requestId = crypto.randomUUID();
    const queue = (attempted: boolean) => this.enqueueOffline<number>(
      { type: 'inventory_adjust', payload: attempted ? { ...adjustment, requestId } : adjustment },
      {
        queued: 'Inventory adjustment queued offline',
        failed: 'Failed to enqueue offline inventory adjustment',
        context: { itemId: adjustment.itemId, delta: adjustment.delta },
      },
    );
    // Offline-only writes already have a stable queue item id.
    if (this.shouldQueue()) return queue(false);
    try {
      return { data: await adjustInventoryQuantity(this.orgId, adjustment, requestId), queuedOffline: false };
    } catch (error) {
      if (isConnectionFailure(error)) return queue(true);
      throw error;
    }
  }

  async saveCharge(charge: OfflineCharge['payload']): Promise<OfflineAwareResult<null>> {
    const submitted = !this.shouldQueue(charge.workOrderId);
    if (submitted) {
      try {
        await recordCharge(this.orgId, charge);
        return { data: null, queuedOffline: false };
      } catch (error) {
        if (!isConnectionFailure(error)) throw error;
      }
    }
    return this.enqueueOffline(
      {
        type: 'itemId' in charge ? 'work_order_part_use' : 'work_order_labor',
        payload: { ...charge, submitted },
      },
      {
        queued: 'Work order charge queued offline',
        failed: 'Failed to enqueue offline charge',
        context: { workOrderId: charge.workOrderId },
      },
    );
  }


  /** Send now when connected; queue when offline or when the request never reached the server. */
  private async runOrQueue<T>(
    run: () => Promise<T>,
    queue: () => OfflineAwareResult<T>,
  ): Promise<OfflineAwareResult<T>> {
    if (this.shouldQueue()) return queue();
    try {
      return { data: await run(), queuedOffline: false };
    } catch (error) {
      if (isConnectionFailure(error)) return queue();
      throw error;
    }
  }

  // ── Working Hours ────────────────────────────────────────────────────────

  async updateWorkingHours(
    data: UpdateWorkingHoursData,
  ): Promise<OfflineAwareResult<unknown>> {
    const submission = beginSubmission(['meter', this.orgId, this.userId, data]);
    const reading = { ...data, requestId: data.requestId ?? submission.requestId };
    const queue = () => this.queueEquipmentHours(reading);
    const result = this.shouldQueue(data.equipmentId) ? queue() : await this.runOrQueue<unknown>(
      async () => { await updateEquipmentWorkingHours(reading, this.orgId); return null; }, queue);
    submission.acknowledge();
    return result;
  }

  // ── Equipment Note (text only) ──────────────────────────────────────────

  async createEquipmentNote(
    equipmentId: string,
    content: string,
    hoursWorked: number = 0,
    isPrivate: boolean = false,
    machineHours?: number,
    images: File[] = [],
  ): Promise<OfflineAwareResult<EquipmentNote>> {
    const noteRequestId = crypto.randomUUID();
    const photoIds = images.map(() => crypto.randomUUID());
    const enqueue = () => this.queueEquipmentNote(equipmentId, content, hoursWorked, isPrivate,
      machineHours, images, noteRequestId, photoIds);
    if (this.shouldQueue(equipmentId)) return enqueue();
    try {
      const note = await createEquipmentNoteWithImages(equipmentId, content, hoursWorked,
        isPrivate, images, this.orgId, machineHours, noteRequestId, photoIds);
      return { data: note, queuedOffline: false };
    } catch (error) {
      if (isConnectionFailure(error)) return enqueue();
      throw error;
    }
  }

  // ── Work Order Note (text only) ──────────────────────────────────────────

  async createWorkOrderNote(
    workOrderId: string,
    content: string,
    hoursWorked: number = 0,
    isPrivate: boolean = false,
    machineHours?: number,
    images: File[] = [],
  ): Promise<OfflineAwareResult<WorkOrderNote>> {
    const noteRequestId = crypto.randomUUID();
    const photoIds = images.map(() => crypto.randomUUID());
    const enqueue = () => this.queueWorkOrderNote(workOrderId, content, hoursWorked, isPrivate,
      machineHours, images, noteRequestId, photoIds);
    if (this.shouldQueue(workOrderId)) return enqueue();
    try {
      const note = await createWorkOrderNoteWithImages(workOrderId, content, hoursWorked,
        isPrivate, images, this.orgId, machineHours, noteRequestId, photoIds);
      return { data: note, queuedOffline: false };
    } catch (error) {
      if (isConnectionFailure(error)) return enqueue();
      throw error;
    }
  }

  // ── Private queue helpers (equipment & notes) ─────────────────────────────

  private queueEquipmentCreateQuick(
    data: QuickEquipmentCreateData & { requestId: string },
  ): OfflineAwareResult<{ id: string; [key: string]: unknown }> {
    return this.enqueueOffline(
      { type: 'equipment_create', payload: data },
      {
        queued: 'Equipment create (quick) queued offline',
        failed: 'Failed to enqueue offline equipment create',
      },
    );
  }

  private queueEquipmentCreateFull(
    data: EquipmentCreateData & { requestId: string },
  ): OfflineAwareResult<{ id: string; [key: string]: unknown }> {
    return this.enqueueOffline(
      { type: 'equipment_create_full', payload: data },
      {
        queued: 'Equipment create (full) queued offline',
        failed: 'Failed to enqueue offline equipment create',
      },
    );
  }

  private queueEquipmentUpdate(
    equipmentId: string,
    data: EquipmentUpdateData,
    serverUpdatedAt: string | undefined,
    requestId: string,
  ): OfflineAwareResult<Equipment> {
    return this.enqueueOffline(
      {
        type: 'equipment_update',
        payload: {
          equipmentId,
          requestId,
          data,
          changedFields: definedFieldNames(data),
          serverUpdatedAt,
        },
      },
      {
        queued: 'Equipment update queued offline',
        failed: 'Failed to enqueue offline equipment update',
        context: { equipmentId },
      },
    );
  }

  private queueEquipmentHours(data: UpdateWorkingHoursData): OfflineAwareResult<unknown> {
    return this.enqueueOffline(
      { type: 'equipment_hours', payload: data },
      {
        queued: 'Equipment hours queued offline',
        failed: 'Failed to enqueue offline equipment hours',
        context: { equipmentId: data.equipmentId },
      },
    );
  }

  private async queueEquipmentNote(
    equipmentId: string,
    content: string,
    hoursWorked: number,
    isPrivate: boolean,
    machineHours?: number,
    images: File[] = [],
    noteRequestId?: string,
    photoIds?: string[],
  ): Promise<OfflineAwareResult<EquipmentNote>> {
    const failed = 'Failed to enqueue offline equipment note';
    const imageRefs = images.length ? await this.stageImages(images, failed) : undefined;

    return this.enqueueOffline(
      {
        type: 'equipment_note',
        payload: {
          noteRequestId, photoIds,
          equipmentId,
          content,
          hoursWorked,
          isPrivate,
          ...(machineHours !== undefined ? { machineHours } : {}),
          ...(imageRefs?.length ? { imageRefs } : {}),
        },
      },
      { queued: 'Equipment note queued offline', failed, context: { equipmentId } },
    );
  }

  private async queueWorkOrderNote(
    workOrderId: string,
    content: string,
    hoursWorked: number,
    isPrivate: boolean,
    machineHours?: number,
    images: File[] = [],
    noteRequestId?: string,
    photoIds?: string[],
  ): Promise<OfflineAwareResult<WorkOrderNote>> {
    const failed = 'Failed to enqueue offline work order note';
    const imageRefs = images.length ? await this.stageImages(images, failed) : undefined;

    return this.enqueueOffline(
      {
        type: 'work_order_note',
        payload: {
          noteRequestId, photoIds,
          workOrderId,
          content,
          hoursWorked,
          isPrivate,
          ...(machineHours !== undefined ? { machineHours } : {}),
          ...(imageRefs?.length ? { imageRefs } : {}),
        },
      },
      { queued: 'Work order note queued offline', failed, context: { workOrderId } },
    );
  }

  // ── Preventative Maintenance — init ──────────────────────────────────────

  /**
   * Initialize a PM record for a work order + equipment pair. When offline,
   * the call is queued for replay. Useful for the auto-init effect in
   * `WorkOrderDetails` when a technician opens a `has_pm = true` work
   * order on a flaky cellular link.
   */
  async initPM(input: {
    workOrderId: string;
    equipmentId: string;
    templateId?: string;
    checklistData: PMChecklistItem[];
    notes?: string;
  }): Promise<OfflineAwareResult<PreventativeMaintenance>> {
    const submission = beginSubmission(['init-pm', this.orgId, this.userId, input]);
    const result = await this.runOrQueue(async () => {
      const pm = await createPM({ ...input, organizationId: this.orgId }, submission.requestId);
      if (!pm) throw new Error('Failed to create PM');
      return pm;
    }, () => this.queuePMInit({ ...input, requestId: submission.requestId }));
    submission.acknowledge();
    return result;
  }

  // ── Preventative Maintenance — update ────────────────────────────────────

  /**
   * Update a PM record. Offline edits queue under the `pm_update` type and
   * collapse via `OfflineQueueService.compact()` so a 50-item checklist
   * session syncs as a single network call.
   *
   * Online and offline updates share the revision seen by the editor.
   */
  async updatePM(
    pmId: string,
    data: UpdatePMData,
    serverUpdatedAt?: string,
  ): Promise<OfflineAwareResult<PreventativeMaintenance>> {
    if (this.shouldQueue(pmId)) {
      return this.queuePMUpdate(pmId, data, serverUpdatedAt);
    }
    try {
      const pm = await updatePM(pmId, data, this.orgId, serverUpdatedAt);
      if (!pm) throw new Error('Failed to update PM');
      return { data: pm, queuedOffline: false };
    } catch (error) {
      if (isNetworkError(error)) return this.queuePMUpdate(pmId, data, serverUpdatedAt);
      throw error;
    }
  }

  // ── Preventative Maintenance — delete ────────────────────────────────────

  async deletePM(pmId: string, reviewed?: ReviewedInspection): Promise<OfflineAwareResult<null>> {
    if (!reviewed) throw new Error('Missing inspection revision');
    const queue = () => this.queuePMDelete(pmId, reviewed);
    if (this.shouldQueue(pmId)) return queue();
    return this.runOrQueue(async () => {
      if (!await deletePM(pmId, this.orgId, reviewed)) throw new Error('Inspection changed. Review before deleting.');
      return null;
    }, queue);
  }

  private queuePMInit(input: {
    requestId: string;
    workOrderId: string;
    equipmentId: string;
    templateId?: string;
    checklistData: PMChecklistItem[];
    notes?: string;
  }): OfflineAwareResult<PreventativeMaintenance> {
    return this.enqueueOffline(
      {
        type: 'pm_init',
        payload: {
          requestId: input.requestId,
          workOrderId: input.workOrderId,
          equipmentId: input.equipmentId,
          templateId: input.templateId,
          checklistData: input.checklistData,
          notes: input.notes,
        },
      },
      {
        queued: 'PM init queued offline',
        failed: 'Failed to enqueue offline PM init',
        context: { workOrderId: input.workOrderId },
      },
    );
  }

  private queuePMUpdate(
    pmId: string,
    data: UpdatePMData,
    serverUpdatedAt?: string,
  ): OfflineAwareResult<PreventativeMaintenance> {
    return this.enqueueOffline(
      {
        type: 'pm_update',
        payload: {
          pmId,
          serverUpdatedAt,
          checklistData: data.checklistData,
          notes: data.notes,
          status: data.status,
          templateId: data.templateId,
          completedAt: data.completedAt,
          completedBy: data.completedBy,
        },
      },
      {
        queued: 'PM update queued offline',
        failed: 'Failed to enqueue offline PM update',
        context: { pmId },
      },
    );
  }

  private queuePMDelete(pmId: string, reviewed: ReviewedInspection): OfflineAwareResult<null> {
    return this.enqueueOffline(
      { type: 'pm_delete', payload: { pmId, reviewed } },
      {
        queued: 'PM delete queued offline',
        failed: 'Failed to enqueue offline PM delete',
        context: { pmId },
      },
    );
  }
}
