import { z } from 'zod';
import { equipmentFormSchema, quickEquipmentSchema } from '@/features/equipment/types/equipment';
import { inventoryItemFormSchema, inventoryItemUpdateSchema } from '@/features/inventory/schemas/inventorySchema';
import { workOrderFormSchema } from '@/features/work-orders/schemas/workOrderSchema';
import type { OfflineQueueItem, OfflineQueueItemType } from './offlineQueueService';

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const text = z.string().max(51200);
const record = z.record(z.string(), z.unknown());
const photo = z.object({ blobKey: text.min(1), fileName: text, mimeType: text, sizeBytes: z.int().nonnegative() });
const common = z.object({
  id, userId: id, organizationId: id, type: z.string(), timestamp: z.int().nonnegative(),
  status: z.enum(['pending', 'processing', 'failed']), maxRetries: z.int().min(1).max(20),
  retryCount: z.int().nonnegative(), payloadSizeBytes: z.int().nonnegative(),
  syncedEquipmentId: id.optional(), syncedEquipmentRevision: text.optional(),
  lastError: text.optional(), interruptedWrite: z.boolean().optional(), payload: z.looseObject({
    imageRefs: z.array(photo).max(100).optional(), uploadedBlobKeys: z.array(text).optional(),
    changedFields: z.array(id).optional(), serverUpdatedAt: text.optional(),
    creationRevision: text.optional(), syncedWorkOrderId: id.optional(), syncedEquipmentId: id.optional(), syncedNoteId: id.optional(),
  }),
});
const note = { content: text, hoursWorked: z.number().optional(), machineHours: z.number().optional(),
  isPrivate: z.boolean().optional() };
const charge = { costId: id, workOrderId: id, description: text, quantity: z.number().positive(),
  unitPriceCents: z.int().nonnegative(), submitted: z.boolean().optional() };
const pm = { checklistData: z.array(record).optional(), templateId: id.nullish(), notes: text.nullish() };
// Share field bounds while preserving optional fields in older serialized items.
const order = workOrderFormSchema.shape;
const equipmentDelta = z.object({
  ownership_type: equipmentFormSchema.shape.ownership_type,
  asset_classification: equipmentFormSchema.shape.asset_classification,
  equipment_kind: equipmentFormSchema.shape.equipment_kind,
  name: equipmentFormSchema.shape.name.optional(),
  working_hours: equipmentFormSchema.shape.working_hours,
  team_id: id.nullish(), default_pm_template_id: id.nullish(),
  custom_attributes: equipmentFormSchema.shape.custom_attributes.nullish(),
});
// An offline equipment create can precede the part. Replay replaces this
// temporary reference with the committed equipment UUID before writing.
const equipmentLinks = z.array(z.union([z.uuid(), z.string().regex(/^offline-equip-[a-zA-Z0-9_-]{1,128}$/)]));
const operations = {
  work_order_create: z.object({
    requestId: id.optional(),
    title: order.title, equipmentId: id, description: order.description, priority: order.priority.optional(),
    estimatedHours: order.estimatedHours, equipmentWorkingHours: order.equipmentWorkingHours,
  }),
  work_order_status: z.object({ workOrderId: id, requestId: id.optional(),
    occurredAt: z.number().int().min(0).max(8640000000000000).optional(), newStatus: z.enum([
    'submitted', 'accepted', 'assigned', 'in_progress', 'on_hold', 'completed', 'cancelled',
  ]), assigneeId: id.nullish(), acceptance: z.object({ expectedAssigneeId: id.nullable() }).optional() }),
  work_order_update: z.object({ workOrderId: id, data: z.strictObject({
    title: order.title.optional(), description: order.description.optional(), priority: order.priority.optional(),
    dueDate: text.nullish(), dueDateHasTime: z.boolean().optional(), estimatedHours: order.estimatedHours,
    hasPM: z.boolean().optional(),
  }), serverSnapshot: record.optional(), inspection: z.object({
    action: z.enum(['create','replace','remove']), items: z.array(record).optional(),
    version: text.optional(), id: id.optional(), status: text.optional(),
  }).optional() }),
  work_order_note: z.object({ workOrderId: id, ...note }),
  equipment_create: quickEquipmentSchema,
  equipment_create_full: equipmentDelta.required({ name: true }),
  equipment_update: z.object({ equipmentId: id, data: equipmentDelta }),
  equipment_hours: z.object({ equipmentId: id, newHours: z.number().nonnegative() }),
  equipment_note: z.object({ equipmentId: id, ...note }),
  equipment_scan: z.object({ equipmentId: id, scanId: id, scannedAt: text }),
  pm_init: z.object({ ...pm, workOrderId: id, equipmentId: id, placeholderParentId: id.optional() }),
  pm_update: z.object({ ...pm, pmId: id, status: z.enum(['pending','in_progress','completed','cancelled']).optional() }),
  pm_delete: z.object({ pmId: id, reviewed: z.object({ version: text, status: text }).optional() }),
  team_create: z.object({ team: z.object({ id, name: text }), creatorId: id }),
  inventory_create: z.object({
    itemId: id, pendingGroupId: z.uuid().optional(),
    formData: inventoryItemFormSchema.safeExtend({ compatibleEquipmentIds: equipmentLinks.default([]) }),
  }),
  inventory_update: z.object({ itemId: id, formData: inventoryItemUpdateSchema.safeExtend({ compatibleEquipmentIds: equipmentLinks.optional() }) }),
  inventory_delete: z.object({ itemId: id }),
  inventory_adjust: z.object({ itemId: id, delta: z.int().refine(n => n !== 0), reason: text,
    workOrderId: id.nullish(), requestId: id.optional(), lastMovementBeforeReplay: text.optional() }),
  work_order_part_use: z.object({
    ...charge, itemId: id, quantity: z.int().positive(),
    sources: z.array(z.object({
      lot: id.nullable(), bin: text.min(1), qty: z.int().positive(), copy: z.int().positive().optional(),
    })).min(1).max(250).optional(),
  }),
  work_order_labor: z.object(charge),
} satisfies Record<OfflineQueueItemType, z.ZodType>;

function bounded(value: unknown, org: string, user: string, depth = 0): boolean {
  if (depth > 12) return false;
  if (value === null || typeof value !== 'object') return typeof value !== 'number' || Number.isFinite(value);
  return Object.entries(value).every(([key, field]) =>
    !['__proto__', 'prototype', 'constructor'].includes(key) &&
    (!['organizationId', 'organization_id'].includes(key) || field === org) &&
    (!['creatorId', 'userId', 'created_by'].includes(key) || field === user) &&
    bounded(field, org, user, depth + 1));
}

const envelope = z.object({ version: z.literal(1), items: z.array(z.unknown()).max(20000),
  quarantined: z.array(z.unknown()).default([]) });

export function decodeOfflineQueue(raw: string | null, user: string, org: string, itemLimit: number, queueLimit: number) {
  const items: OfflineQueueItem[] = [];
  if (raw && raw.length > 2 * queueLimit) throw new Error('Queue exceeds storage limit');
  const data: unknown = raw === null ? [] : JSON.parse(raw);
  const decoded = envelope.parse(Array.isArray(data) ? { version: 1, items: data } : data);
  const seen = new Set<string>();
  const encoder = new TextEncoder();
  let total = 0;
  function valid(value: unknown): value is OfflineQueueItem {
    if (!bounded(value, org, user)) return false;
    const entry = common.safeParse(value);
    if (!entry.success) return false;
    const item = entry.data;
    if (item.userId !== user || item.organizationId !== org || seen.has(item.id) ||
        !Object.hasOwn(operations, item.type)) return false;
    const payload = operations[item.type as OfflineQueueItemType];
    if (!payload.safeParse(item.payload).success) return false;
    const bytes = encoder.encode(JSON.stringify(item.payload)).length;
    // Replay bookkeeping can grow an item after the offline write was accepted.
    // Only exempt bounded progress fields from the original payload budget.
    if (bytes > itemLimit + 8192) return false;
    const payloadOnly = { ...item.payload };
    for (const key of ['uploadedBlobKeys', 'syncedNoteId', 'syncedWorkOrderId', 'syncedEquipmentId',
      'creationImagesSynced', 'creationPrimaryImageId', 'creationRevision', 'submitted']) delete payloadOnly[key];
    const contentBytes = encoder.encode(JSON.stringify(payloadOnly)).length;
    if (contentBytes > itemLimit || total + contentBytes > queueLimit) return false;
    seen.add(item.id);
    total += contentBytes;
    return true;
  }
  for (const entry of decoded.items) {
    if (valid(entry)) items.push(entry);
    else decoded.quarantined.push(entry);
  }
  return { items, quarantined: decoded.quarantined };
}
