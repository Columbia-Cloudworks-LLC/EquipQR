import { SyncConflictError } from './SyncConflictError';
import { supabase } from '@/integrations/supabase/client';
import {
  buildWorkOrderUpdatePayload,
  type WorkOrderTableUpdate,
} from '@/features/work-orders/utils/workOrderUpdatePayload';
import type { UpdateWorkOrderData } from '@/features/work-orders/hooks/useWorkOrderUpdate';
import { logger } from '@/utils/logger';
import type { WorkOrderServerSnapshot, InspectionChange } from './offlineQueueService';

export async function editOrderInspection(org: string, job: string, data: UpdateWorkOrderData,
  version: string | undefined, pm: InspectionChange, key: string) {
  if (!version) throw new SyncConflictError('Review the latest work order before editing its inspection.');
  const patch = buildWorkOrderUpdatePayload(data);
  delete patch.updated_at;
  const { error } = await supabase.rpc('edit_order_pm', {
    p_org: org, p_key: key, p_body: JSON.parse(JSON.stringify({ job, version, pm, patch })),
  });
  if (error?.code === 'P0001') throw new SyncConflictError(error.message);
  if (error) throw error;
  return { id: job };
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

export async function syncWorkOrderOfflineUpdate(
  organizationId: string,
  workOrderId: string,
  data: UpdateWorkOrderData,
  options?: {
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

  // A second writer can win after the merge read. Re-read once, and only
  // reapply fields that still match the original snapshot.
  for (let attempt = 0; attempt < 2; attempt++) {
    let patch = buildWorkOrderUpdatePayload(data);
    let revision = serverUpdatedAt;
    if (changedFields?.length) {
      const { data: current, error: fetchErr } = await supabase
        .from('work_orders')
        .select('updated_at, title, description, priority, due_date, due_date_has_time, estimated_hours, has_pm')
        .eq('id', workOrderId)
        .eq('organization_id', organizationId)
        .single();
      if (fetchErr) throw fetchErr;
      if (!current?.updated_at) return conflict('Work order unavailable. Review this edit.');
      if (current.updated_at !== serverUpdatedAt) {
        const { safeUpdate, conflictingFields } = buildFieldLevelWorkOrderMerge(
          current, data, changedFields, serverSnapshot, workOrderId,
        );
        if (conflictingFields.length) return conflict('Review changes to ' + conflictingFields.join(', '));
        if (!Object.keys(safeUpdate).length) return { success: true };
        patch = safeUpdate;
        revision = current.updated_at;
      }
    }
    const { data: saved, error } = await supabase.from('work_orders').update(patch)
      .eq('id', workOrderId).eq('organization_id', organizationId)
      .eq('updated_at', revision).select('id, updated_at').maybeSingle();
    if (error) throw error;
    if (saved) {
      // A field merge can preserve an intervening dispatch change. A later
      // status must still check the original revision in that case.
      if (revision !== serverUpdatedAt) return { success: true };
      return { success: true, revision: saved.updated_at };
    }
    if (!changedFields?.length || !serverSnapshot) break;
  }
  return conflict('Work order changed during sync. Review this edit.');
}
