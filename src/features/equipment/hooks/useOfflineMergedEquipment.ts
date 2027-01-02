/**
 * Merges server equipment with pending offline queue items so that
 * equipment created offline appears in the list with a "Pending sync" badge,
 * and edits made offline show on the rows they belong to.
 */

import { useMemo } from 'react';
import { filterEquipmentListOffline } from '@/features/equipment/utils/offlineEquipmentList';
import type { EquipmentListFilters, EquipmentListRow } from '@/features/equipment/services/EquipmentService';
import { useQueuedItems, useQueuedTeamLookup } from '@/features/offline-queue/hooks/useQueuedLookups';
import {
  applyQueuedEquipmentUpdates,
  buildQueuedEquipmentRecord,
  isQueuedEquipmentCreate,
} from '@/features/offline-queue/utils/queuedEquipment';

// ─── Prefix used to identify offline-created items ──────────────────────────
export const OFFLINE_EQUIP_ID_PREFIX = 'offline-equip-';

/** Checks whether an equipment ID represents a pending offline item. */
export const isOfflineEquipmentId = (id: string): boolean =>
  id.startsWith(OFFLINE_EQUIP_ID_PREFIX);

// ─── Extended type ──────────────────────────────────────────────────────────

export interface MergedEquipment extends EquipmentListRow {
  /** True when the item exists only in the offline queue (not yet synced). */
  _isPendingSync?: boolean;
  /** The offline queue item ID — used for editing queued items. */
  _queueItemId?: string;
}

// ─── Hook ───────────────────────────────────────────────────────────────────

export function useOfflineMergedEquipment(
  serverEquipment: EquipmentListRow[],
  organizationId?: string,
  filters?: EquipmentListFilters,
  page = 1,
): MergedEquipment[] {
  const queuedItems = useQueuedItems();
  const teamFor = useQueuedTeamLookup();

  return useMemo(() => {
    if (queuedItems.length === 0) return serverEquipment;

    // Edits still waiting to sync (team, PM template, details) show on the rows they belong to.
    const server = serverEquipment.map((row) => applyQueuedEquipmentUpdates(row, queuedItems, teamFor));
    if (page !== 1 || filters?.status === 'archived') return server;
    const offlineEquipment: MergedEquipment[] = queuedItems
      .filter(item => !organizationId || item.organizationId === organizationId)
      .filter(isQueuedEquipmentCreate)
      .map((item) => applyQueuedEquipmentUpdates(buildQueuedEquipmentRecord(item, teamFor), queuedItems, teamFor));

    // Pending additions are pinned above the first page and counted separately.
    const visible = filters ? filterEquipmentListOffline(offlineEquipment, filters, { field: 'name', direction: 'asc' }) : offlineEquipment;
    return visible.length > 0 ? [...visible, ...server] : server;
  }, [serverEquipment, queuedItems, teamFor, organizationId, filters, page]);
}
