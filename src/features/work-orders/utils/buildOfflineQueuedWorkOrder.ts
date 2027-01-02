import type { EquipmentSummary } from '@/features/equipment/services/EquipmentService';
import type { MergedWorkOrder } from '@/features/work-orders/types/offlineMergedWorkOrder';
import { OFFLINE_ID_PREFIX } from '@/features/work-orders/types/offlineMergedWorkOrder';
import type { OfflineQueueCreateItem } from '@/services/offlineQueueService';

interface BuildOfflineQueuedWorkOrderOptions {
  item: OfflineQueueCreateItem;
  allEquipment: EquipmentSummary[];
  userDisplayName?: string | null;
  workOrderId?: string;
}

export function buildOfflineQueuedWorkOrder({
  item,
  allEquipment,
  userDisplayName,
  workOrderId,
}: BuildOfflineQueuedWorkOrderOptions): MergedWorkOrder {
  const { payload } = item;
  const equipment = allEquipment.find((entry) => entry.id === payload.equipmentId);
  const equipmentTeamId = equipment?.team_id ?? equipment?.team?.id ?? null;
  const equipmentTeamName = equipment?.team?.name ?? equipment?.team_name;

  return {
    id: workOrderId ?? `${OFFLINE_ID_PREFIX}${item.id}`,
    organization_id: item.organizationId,
    equipment_id: payload.equipmentId,
    title: payload.title,
    description: payload.description,
    priority: payload.priority,
    // Sync creates it as `assigned` when an assignee was chosen.
    status: payload.assigneeId ? 'assigned' : 'submitted',
    assignee_id: payload.assigneeId ?? null,
    assignee_name: null,
    teamId: equipmentTeamId ?? undefined,
    created_by: item.userId,
    created_by_admin: null,
    created_by_name: userDisplayName ?? null,
    created_date: new Date(item.timestamp).toISOString(),
    due_date: payload.dueDate ?? null,
    due_date_has_time: payload.dueDateHasTime ?? false,
    estimated_hours: payload.estimatedHours ?? null,
    completed_date: null,
    acceptance_date: null,
    updated_at: new Date(item.timestamp).toISOString(),
    has_pm: payload.hasPM ?? false,
    pm_required: false,
    is_historical: false,
    historical_start_date: null,
    historical_notes: null,
    equipment_working_hours_at_creation: payload.equipmentWorkingHours ?? null,
    primary_image_id: null,
    invoice_balance_cents: null,
    invoice_due_date: null,
    invoice_last_attempt_at: null,
    invoice_last_checked_at: null,
    invoice_last_synced_at: null,
    invoice_paid_at: null,
    invoice_sent_at: null,
    invoice_status: null,
    invoice_sync_error: null,
    quickbooks_invoice_environment: null,
    quickbooks_invoice_id: null,
    quickbooks_invoice_number: null,
    quickbooks_realm_id: null,
    equipmentName: equipment?.name ?? 'Unknown Equipment',
    equipmentManufacturer: equipment?.manufacturer ?? undefined,
    equipmentModel: equipment?.model ?? undefined,
    equipmentSerialNumber: equipment?.serial_number ?? undefined,
    equipmentWorkingHours: equipment?.working_hours ?? null,
    equipmentImageUrl: equipment?.image_url ?? null,
    equipmentTeamId: equipmentTeamId ?? undefined,
    equipmentTeamName,
    assigneeName: undefined,
    createdByName: userDisplayName ?? undefined,
    _isPendingSync: true,
    _queueItemId: item.id,
  } satisfies MergedWorkOrder;
}
