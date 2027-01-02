import { SyncConflictError } from './SyncConflictError';
import { supabase } from '@/integrations/supabase/client';
import {
  buildWorkOrderUpdatePayload,
  type WorkOrderTableUpdate,
} from '@/features/work-orders/utils/workOrderUpdatePayload';
import type { UpdateWorkOrderData } from '@/features/work-orders/hooks/useWorkOrderUpdate';
import { logger } from '@/utils/logger';
import type { WorkOrderServerSnapshot, InspectionChange } from './offlineQueueService';

/** The event timestamp is fixed on the device. The server owns the revision. */
export async function writeOrderStatus(
  org: string, job: string, version: string, key: string,
  fields: WorkOrderTableUpdate, acceptance?: { expectedAssigneeId: string | null },
) {
  const patch = { ...fields };
  delete patch.updated_at;
  const { data: saved, error } = await supabase.rpc('change_order_status_once', {
    p_org: org, p_key: key, p_body: { job, version, patch, ...(acceptance ? { acceptance } : {}) },
  });
  if (error?.code === 'P0001') throw new SyncConflictError(error.message);
  if (error) throw error;
  if (saved === null) return null;
  if (!saved || typeof saved !== 'object' || Array.isArray(saved) ||
      saved.id !== job || typeof saved.updated_at !== 'string') {
    throw new Error('Missing work order status receipt.');
  }
  return { id: job, status: fields.status, updated_at: saved.updated_at };
}

export async function editOrderInspection(org: string, job: string, data: UpdateWorkOrderData,
  version: string | undefined, pm: InspectionChange, key: string) {
  if (!version) throw new SyncConflictError('Review the latest work order before editing its inspection.');
  const patch = buildWorkOrderUpdatePayload(data);
  delete patch.updated_at;
  const { data: receipt, error } = await supabase.rpc('edit_order_inspection', {
    p_org: org, p_key: key, p_body: JSON.parse(JSON.stringify({ job, version, pm, patch })),
  });
  if (error?.code === 'P0001') throw new SyncConflictError(error.message);
  if (error) throw error;
  if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt) || receipt.id !== job) {
    throw new Error('Missing inspection receipt');
  }
  return {
    id: job,
    updated_at: typeof receipt.updated_at === 'string' ? receipt.updated_at : undefined,
    pmId: typeof receipt.pmId === 'string' ? receipt.pmId : undefined,
    pmRevision: typeof receipt.pmRevision === 'string' ? receipt.pmRevision : undefined,
  };
}

export const WORK_ORDER_UPDATE_FIELD_MAP: Record<string, keyof WorkOrderServerSnapshot> = {
  title: 'title',
  description: 'description',
  priority: 'priority',
  dueDate: 'due_date',
  dueDateHasTime: 'due_date_has_time',
  estimatedHours: 'estimated_hours',
  hasPM: 'has_pm',
};

type WorkOrderMergeRow = {
  updated_at: string;
  title: string | null;
  description: string | null;
  priority: string | null;
  due_date: string | null;
  due_date_has_time: boolean | null;
  estimated_hours: number | null;
  has_pm: boolean | null;
};

export interface WorkOrderUpdateConflictInfo {
  workOrderId: string;
  type: 'field_conflict';
  details: string;
}

export interface WorkOrderUpdateSyncResult {
  success: boolean;
  conflict?: WorkOrderUpdateConflictInfo;
  revision?: string;
}

export function serverChangedWorkOrderField(
  current: WorkOrderMergeRow,
  dbCol: keyof WorkOrderServerSnapshot,
  serverSnapshot?: WorkOrderServerSnapshot,
): boolean {
  if (serverSnapshot && dbCol in serverSnapshot) {
    return String(current[dbCol] ?? '') !== String(serverSnapshot[dbCol] ?? '');
  }

  return true;
}

export function normalizeOfflineFieldValue(field: string, ourValue: unknown): unknown {
  if (field === 'estimatedHours') return ourValue ?? null;
  return field === 'dueDate' ? (ourValue || null) : ourValue;
}

function applyMergedSnapshotValue(
  target: WorkOrderTableUpdate,
  dbCol: keyof WorkOrderServerSnapshot,
  value: unknown,
): void {
  switch (dbCol) {
    case 'title':
      target.title = value as WorkOrderTableUpdate['title'];
      return;
    case 'description':
      target.description = value as WorkOrderTableUpdate['description'];
      return;
    case 'priority':
      target.priority = value as WorkOrderTableUpdate['priority'];
      return;
    case 'due_date':
      target.due_date = value as WorkOrderTableUpdate['due_date'];
      return;
    case 'due_date_has_time':
      target.due_date_has_time = value as WorkOrderTableUpdate['due_date_has_time'];
      return;
    case 'estimated_hours':
      target.estimated_hours = value as WorkOrderTableUpdate['estimated_hours'];
      return;
    case 'has_pm':
      target.has_pm = value as WorkOrderTableUpdate['has_pm'];
      return;
    default: {
      const _exhaustive: never = dbCol;
      return _exhaustive;
    }
  }
}

export function buildFieldLevelWorkOrderMerge(
  current: WorkOrderMergeRow,
  data: UpdateWorkOrderData,
  changedFields: string[],
  serverSnapshot: WorkOrderServerSnapshot | undefined,
  workOrderId: string,
): { safeUpdate: WorkOrderTableUpdate; conflictingFields: string[] } {
  const safeUpdate: WorkOrderTableUpdate = {};
  const conflictingFields: string[] = [];

  for (const field of changedFields) {
    const dbCol = WORK_ORDER_UPDATE_FIELD_MAP[field];
    if (!dbCol) {
      conflictingFields.push(field);
      continue;
    }

    const ourValue = (data as Record<string, unknown>)[field];
    if (ourValue === undefined) continue;

    if (serverChangedWorkOrderField(current, dbCol, serverSnapshot)) {
      conflictingFields.push(field);
      logger.info(`Work order ${workOrderId}.${field} changed during sync. Retaining offline edit.`);
      continue;
    }

    applyMergedSnapshotValue(safeUpdate, dbCol, normalizeOfflineFieldValue(field, ourValue));
  }

  return { safeUpdate, conflictingFields };
}

/** The initial version and patch identify the intent across fallback and field merges. */
export async function writeWorkOrderDetails(
  org: string, job: string, data: UpdateWorkOrderData, version: string, key: string,
  merge?: { version: string; patch: WorkOrderTableUpdate },
) {
  const patch = buildWorkOrderUpdatePayload(data);
  delete patch.updated_at;
  const { data: saved, error } = await supabase.rpc('edit_work_order_once', {
    p_org: org, p_key: key, p_body: { job, version, patch },
    ...(merge ? { p_merge: merge } : {}),
  });
  if (error?.code === 'P0001') throw new SyncConflictError(error.message);
  if (error) throw error;
  if (saved === null) return null;
  if (typeof saved !== 'object' || Array.isArray(saved) || saved.id !== job ||
      typeof saved.updated_at !== 'string' || typeof saved.advance !== 'boolean') {
    throw new Error('Missing work order edit receipt.');
  }
  return { id: job, updated_at: saved.updated_at, advance: saved.advance };
}

export async function syncWorkOrderOfflineUpdate(
  organizationId: string,
  workOrderId: string,
  data: UpdateWorkOrderData,
  options?: {
    requestId?: string;
    changedFields?: string[];
    serverUpdatedAt?: string;
    serverSnapshot?: WorkOrderServerSnapshot;
  },
): Promise<WorkOrderUpdateSyncResult> {
  if (!organizationId) {
    throw new Error('Organization ID required');
  }

  const { changedFields, serverUpdatedAt, serverSnapshot } = options ?? {};
  const conflict = (details: string): WorkOrderUpdateSyncResult => ({
    success: false, conflict: { workOrderId, type: 'field_conflict', details },
  });
  if (!serverUpdatedAt) return conflict('Missing work order revision. Review this edit.');

  // Check the durable receipt before treating a changed revision as another writer.
  const key = options?.requestId ?? crypto.randomUUID();
  const save = (merge?: { version: string; patch: WorkOrderTableUpdate }) =>
    writeWorkOrderDetails(organizationId, workOrderId, data, serverUpdatedAt, key, merge);
  let saved = await save();
  // A second writer can win between a merge read and its guarded write.
  // Re-read once, and reapply only fields still matching the original snapshot.
  if (!saved && changedFields?.length) {
    for (let attempt = 0; attempt < 2 && !saved; attempt++) {
      const { data: current, error: fetchErr } = await supabase
        .from('work_orders')
        .select('updated_at, title, description, priority, due_date, due_date_has_time, estimated_hours, has_pm')
        .eq('id', workOrderId)
        .eq('organization_id', organizationId)
        .single();
      if (fetchErr) throw fetchErr;
      if (!current?.updated_at) return conflict('Work order unavailable. Review this edit.');
      const { safeUpdate, conflictingFields } = buildFieldLevelWorkOrderMerge(
        current, data, changedFields, serverSnapshot, workOrderId,
      );
      if (conflictingFields.length) return conflict('Review changes to ' + conflictingFields.join(', '));
      if (!Object.keys(safeUpdate).length) return { success: true };
      saved = await save({ version: current.updated_at, patch: safeUpdate });
    }
  }
  if (!saved) return conflict('Work order changed during sync. Review this edit.');
  // A disjoint merge must not advance Start past an unrelated dispatcher edit.
  return saved.advance ? { success: true, revision: saved.updated_at } : { success: true };
}
