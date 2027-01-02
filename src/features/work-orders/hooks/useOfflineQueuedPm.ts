/**
 * Synthetic PM record for offline-created work orders pending sync.
 */

import { useMemo } from 'react';
import { useSavedCopy } from '@/features/offline-queue/utils/offlineSavedData';
import type { PMTemplate } from '@/features/pm-templates/services/pmChecklistTemplatesService';
import { queryKeys } from '@/lib/queryKeys';
import { useOfflineQueueOptional } from '@/contexts/OfflineQueueContext';
import { offlinePmPlaceholder } from '@/services/offlineQueuePlaceholders';
import { parseOfflineQueueItemId } from '@/features/work-orders/hooks/useOfflineQueuedWorkOrder';
import { applyQueuedPmUpdates } from '@/features/offline-queue/utils/queuedPm';
import type { PreventativeMaintenance } from '@/features/pm-templates/services/preventativeMaintenanceService';
import { defaultForkliftChecklist } from '@/features/pm-templates/services/preventativeMaintenanceService';
import type { Json } from '@/integrations/supabase/types';

export function useOfflineQueuedPm(
  workOrderId: string | undefined,
  equipmentId: string | undefined,
): PreventativeMaintenance | null {
  const offlineCtx = useOfflineQueueOptional();

  const queueItemId = workOrderId ? parseOfflineQueueItemId(workOrderId) : null;
  const parent = queueItemId ? offlineCtx?.queuedItems.find(item =>
    item.type === 'work_order_create' && item.id === queueItemId) : undefined;
  const templates = useSavedCopy<PMTemplate[]>(parent?.type === 'work_order_create' && parent.payload.pmTemplateId
    ? queryKeys.pmTemplates.list(parent.organizationId) : undefined);

  return useMemo(() => {
    if (!workOrderId || !equipmentId || !offlineCtx || !queueItemId || parent?.type !== 'work_order_create') return null;
    if (!parent.payload.hasPM) return applyQueuedPmUpdates(null, offlineCtx.queuedItems, workOrderId, equipmentId);
    const pmPlaceholderId = offlinePmPlaceholder(queueItemId);
    const templateId = parent.payload.pmTemplateId;
    const template = templates?.find(entry => entry.id === templateId &&
      (!entry.organization_id || entry.organization_id === parent.organizationId));
    const items = templateId ? template?.template_data ?? [] : defaultForkliftChecklist;
    const checklistData = items.map(item => ({ ...item, condition: null, notes: '' }));
    const timestamp = new Date(parent.timestamp).toISOString();

    return applyQueuedPmUpdates({
      id: pmPlaceholderId,
      work_order_id: workOrderId,
      equipment_id: equipmentId,
      organization_id: parent.organizationId,
      status: 'pending',
      checklist_data: checklistData as unknown as Json,
      notes: 'PM checklist pending sync.',
      template_id: parent.payload.pmTemplateId ?? null,
      created_at: timestamp,
      updated_at: timestamp,
      created_by: parent.userId,
      created_by_name: null,
      completed_at: null,
      completed_by: null,
      completed_by_name: null,
      equipment_working_hours_at_completion: null,
      historical_completion_date: null,
      historical_notes: null,
      is_historical: false,
    }, offlineCtx.queuedItems);
  }, [workOrderId, equipmentId, offlineCtx, queueItemId, parent, templates]);
}
