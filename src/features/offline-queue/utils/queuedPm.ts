import { offlinePmPlaceholder } from '@/services/offlineQueuePlaceholders';
import type { OfflineQueueItem } from '@/services/offlineQueueService';
import type { PreventativeMaintenance } from '@/features/pm-templates/services/preventativeMaintenanceService';
import type { Json } from '@/integrations/supabase/types';
import { isLiveQueueItem } from '@/features/offline-queue/utils/queuedWorkOrderChanges';

/** Checklist items are plain data; a JSON round trip gives them the column's type. */
function toJson(value: unknown): Json {
  return JSON.parse(JSON.stringify(value));
}

/**
 * A PM checklist with the edits still waiting in the offline queue applied,
 * oldest first. Without this a checklist completed with no connection reads
 * as unfinished after a reload, and its work order cannot be completed.
 * Returns the same object when nothing is queued for it.
 */
export function applyQueuedPmUpdates(
  pm: PreventativeMaintenance | null,
  queuedItems: readonly OfflineQueueItem[],
  workOrderId = pm?.work_order_id,
  equipmentId = pm?.equipment_id,
): PreventativeMaintenance | null {
  let next = pm;
  for (const item of queuedItems) {
    if (!isLiveQueueItem(item)) continue;
    if (item.type === 'work_order_update' && workOrderId && item.payload.workOrderId === workOrderId) {
      const change = item.payload.inspection;
      if (!change || (equipmentId && change.equipmentId && change.equipmentId !== equipmentId)) continue;
      if (change.action === 'remove') {
        if (next?.id === change.id) next = null;
      } else if (change.action === 'replace' && next && next.id === change.id) {
        next = {
          ...next, template_id: change.templateId ?? null, checklist_data: toJson(change.items ?? []),
          status: 'pending', completed_at: null, completed_by: null, completed_by_name: null,
        };
      } else if (change.action === 'create' && change.equipmentId && !next) {
        const timestamp = new Date(item.timestamp).toISOString();
        next = {
          id: offlinePmPlaceholder(item.id), work_order_id: workOrderId, equipment_id: change.equipmentId,
          organization_id: item.organizationId, created_by: item.userId, created_by_name: null,
          created_at: timestamp, updated_at: timestamp, status: 'pending', notes: null,
          template_id: change.templateId ?? null, checklist_data: toJson(change.items ?? []),
          completed_at: null, completed_by: null, completed_by_name: null,
          equipment_working_hours_at_completion: null, historical_completion_date: null,
          historical_notes: null, is_historical: false,
        };
      }
      continue;
    }
    if (item.type !== 'pm_update' || !next || item.payload.pmId !== next.id) continue;
    const { checklistData, notes, status, completedAt, completedBy, templateId } = item.payload;
    next = {
      ...next,
      ...(checklistData !== undefined ? { checklist_data: toJson(checklistData) } : {}),
      ...(notes !== undefined ? { notes } : {}),
      ...(status !== undefined ? { status } : {}),
      ...(completedAt !== undefined ? { completed_at: completedAt } : {}),
      ...(completedBy !== undefined ? { completed_by: completedBy } : {}),
      ...(templateId !== undefined ? { template_id: templateId } : {}),
    };
  }
  return next;
}
