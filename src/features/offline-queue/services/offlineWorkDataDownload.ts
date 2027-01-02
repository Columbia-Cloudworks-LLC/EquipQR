import { pricingQuery } from '@/features/work-orders/commercial/api';
/**
 * Background download of work orders and inventory for offline use. Called
 * together with the equipment download (useOfflineEquipmentDownload).
 *
 * Everything is fetched through the same services the screens use, with the
 * signed-in user's own access (RLS and the team scope), and written to the
 * query cache; the offline read cache then saves it per user and
 * organization. Nothing here reaches data the user could not open online.
 */
import type { QueryClient } from '@tanstack/react-query';
import { getFilteredList } from '@/features/work-orders/services/workOrderListService';
import { WorkOrderService } from '@/features/work-orders/services/workOrderService';
import { getWorkOrderCostsByWorkOrder } from '@/features/work-orders/services/workOrderCostsService';
import { DEFAULT_WORK_ORDER_FILTERS } from '@/features/work-orders/hooks/workOrderFilterUtils';
import {
  parseWorkOrderListContract,
  type TeamBasedWorkOrder,
} from '@/features/work-orders/utils/workOrderListContract';
import { MAX_LIST_PAGE_SIZE } from '@/features/work-orders/utils/workOrderListPagination';
import { workOrders as workOrderKeys, inventory as inventoryKeys, queryKeys } from '@/lib/queryKeys';
import type { PreventativeMaintenance } from '@/features/pm-templates/services/preventativeMaintenanceService';
import { supabase } from '@/integrations/supabase/client';
import {
  getInventoryItems,
  getInventoryListMetadata,
} from '@/features/inventory/services/inventoryService';
import { isUserPartsManager } from '@/features/inventory/services/partsManagersService';
import { isUserPartsConsumer } from '@/features/inventory/services/partsConsumersService';
import { partsRoles } from '@/lib/queryKeys/misc';
import { teamAccessQueryScope } from '@/features/teams/utils/teamAccessScope';
import { offlineSavedKeys } from '@/features/offline-queue/utils/offlineSavedData';
import TeamRepository from '@/features/teams/services/repositories/TeamRepository';
import { fetchOrgAdminAssignees } from '@/features/work-orders/services/workOrderAssigneeService';
import { logger } from '@/utils/logger';

export interface OfflineDownloadScope {
  userTeamIds?: string[];
  isOrgAdmin?: boolean;
}

/** Newest work orders kept for the offline list. */
export const OFFLINE_WORK_ORDER_LIST_LIMIT = 1000;

/**
 * Open work orders whose full record (and PM checklist) is saved so they can
 * be opened and worked on offline. Closed ones stay in the list only.
 */
export const OFFLINE_WORK_ORDER_DETAIL_LIMIT = 150;

const DETAIL_BATCH_SIZE = 50;

/** Work orders per cost request; keeps the id list well inside URL length limits. */
const COST_REQUEST_WORK_ORDERS = 50;

const CLOSED_STATUSES: ReadonlySet<string> = new Set(['completed', 'cancelled']);

async function fetchChecklists(ids: string[], org: string) {
  const rows = new Map<string, PreventativeMaintenance>();
  if (!ids.length) return rows;
  for (let start = 0; ; start += 500) {
    const { data, error } = await supabase.from('preventative_maintenance').select('*')
      .eq('organization_id', org).in('work_order_id', ids)
      .order('created_at', { ascending: false }).order('id').range(start, start + 499);
    if (error) throw error;
    for (const row of data) {
      const key = row.work_order_id + ':' + row.equipment_id;
      if (!rows.has(key)) rows.set(key, row);
    }
    if (data.length < 500) return rows;
  }
}

/**
 * Saves the work order list, plus the full record and PM checklist of each
 * open work order. Returns false when the list could not be fetched or the
 * results are no longer wanted.
 */
export async function downloadWorkOrdersForOffline(
  queryClient: QueryClient,
  organizationId: string,
  userId: string,
  scope: OfflineDownloadScope,
  isStillWanted: () => boolean = () => true,
): Promise<boolean> {
  const isOrgAdmin = scope.isOrgAdmin === true;
  const userTeamIds = scope.userTeamIds ?? [];
  const contract = parseWorkOrderListContract({
    organizationId,
    filters: DEFAULT_WORK_ORDER_FILTERS,
    selectedTeamId: null,
    currentUserId: userId,
    isOrgAdmin,
    userTeamIds,
  });

  const rows: TeamBasedWorkOrder[] = [];
  let cursor: { date: string; id: string; total: number } | undefined;
  try {
    for (let page = 1; rows.length < OFFLINE_WORK_ORDER_LIST_LIMIT; page += 1) {
      const result = await getFilteredList(contract, {
        page,
        pageSize: MAX_LIST_PAGE_SIZE,
        sortField: 'created',
        sortDirection: 'desc',
      }, cursor);
      rows.push(...result.data);
      if (result.data.length < MAX_LIST_PAGE_SIZE || rows.length >= result.count) break;
      const last = rows.at(-1);
      if (last?.createdDate) cursor = { date: last.createdDate, id: last.id, total: result.count };
    }
  } catch (error) {
    logger.error('Failed to save work orders for offline use', error);
    return false;
  }

  if (!isStillWanted()) return false;

  const teamScope = teamAccessQueryScope(isOrgAdmin, scope.userTeamIds);
  queryClient.setQueryData(
    offlineSavedKeys.workOrderList(organizationId, teamScope),
    rows.slice(0, OFFLINE_WORK_ORDER_LIST_LIMIT),
  );

  const open = rows
    .filter((row) => !CLOSED_STATUSES.has(row.status))
    .slice(0, OFFLINE_WORK_ORDER_DETAIL_LIMIT);
  const service = new WorkOrderService(organizationId);
  let allDetailsSaved = true;

  for (let start = 0; start < open.length; start += DETAIL_BATCH_SIZE) {
    if (!isStillWanted()) return false;
    const batch = open.slice(start, start + DETAIL_BATCH_SIZE);
    try {
      const details = await service.getOfflineDetails(batch.map(row => row.id),
        { userTeamIds: scope.userTeamIds, isOrgAdmin });
      if (details.length !== batch.length) allDetailsSaved = false;
      if (!isStillWanted()) return false;
      for (const detail of details) {
        queryClient.setQueryData(workOrderKeys.detailScoped(organizationId, detail.id, teamScope), detail);
      }
      const visible = new Set(details.map(detail => detail.id));
      const needed = batch.filter(row => row.has_pm && row.equipment_id && visible.has(row.id));
      const checklists = await fetchChecklists(needed.map(row => row.id), organizationId);
      if (!isStillWanted()) return false;
      for (const row of needed) {
        const pm = checklists.get(row.id + ':' + row.equipment_id);
        if (pm && row.equipment_id) {
          queryClient.setQueryData(queryKeys.preventiveMaintenance.byWorkOrderAndEquipment(
            row.id, row.equipment_id, organizationId), pm);
        }
      }
    } catch (error) {
      allDetailsSaved = false;
      logger.error('Failed to save a work order batch for offline use', error);
    }
  }

  // The costs of each open work order, so the cost list opens with no signal
  // and a part can be added to it offline. A few requests for all of them.
  try {
    for (let start = 0; start < open.length; start += COST_REQUEST_WORK_ORDERS) {
      const ids = open.slice(start, start + COST_REQUEST_WORK_ORDERS).map((row) => row.id);
      const costs = await getWorkOrderCostsByWorkOrder(ids);
      if (!isStillWanted()) return false;
      for (const [workOrderId, list] of costs) {
        queryClient.setQueryData(['work-order-costs', workOrderId], list);
      }
    }
  } catch (error) {
    allDetailsSaved = false;
    logger.error('Failed to save work order costs for offline use', error);
  }

  return allDetailsSaved && isStillWanted();
}

/**
 * Saves every inventory item (the list and each item's own record) and the
 * list's summary counts, for users who can open inventory. Also saves the
 * user's own parts-role answers the inventory screens check first, so the
 * screens open offline for a Parts Manager or Parts Consumer. Users without
 * inventory access have nothing to save and count as done.
 * Returns false when it could not be fetched.
 */
export async function downloadInventoryForOffline(
  queryClient: QueryClient,
  organizationId: string,
  userId: string,
  scope: OfflineDownloadScope,
  isStillWanted: () => boolean = () => true,
): Promise<boolean> {
  try {
    const [isManager, isConsumer] = await Promise.all([
      isUserPartsManager(organizationId, userId),
      isUserPartsConsumer(organizationId, userId),
    ]);
    if (!isStillWanted()) return false;
    queryClient.setQueryData(partsRoles.isManager(organizationId, userId), isManager);
    queryClient.setQueryData(partsRoles.isConsumer(organizationId, userId), isConsumer);

    if (!scope.isOrgAdmin && !isManager && !isConsumer) return true;

    const [items, metadata] = await Promise.all([
      getInventoryItems(organizationId, {}),
      getInventoryListMetadata(organizationId),
    ]);
    if (!isStillWanted()) return false;

    // A missing pricing response must not discard a successful inventory download.
    void queryClient.prefetchQuery(pricingQuery(organizationId));
    queryClient.setQueryData(offlineSavedKeys.inventoryList(organizationId), items);
    queryClient.setQueryData(inventoryKeys.metadata(organizationId), metadata);
    for (const item of items) {
      queryClient.setQueryData(['inventory-item', organizationId, item.id], item);
    }
    return true;
  } catch (error) {
    logger.error('Failed to save inventory for offline use', error);
    return false;
  }
}

/**
 * Saves the teams the user can see (with their members) and the
 * organization's owners and admins. The Teams screen, every team picker and
 * the work order assignee list are built from these with no signal.
 * Returns false when it could not be fetched.
 */
export async function downloadTeamsForOffline(
  queryClient: QueryClient,
  organizationId: string,
  isStillWanted: () => boolean = () => true,
): Promise<boolean> {
  try {
    const [teams, admins] = await Promise.all([
      // Strict: a failed request must not replace a good saved copy with "no teams".
      TeamRepository.getTeamsByOrgStrict(organizationId),
      fetchOrgAdminAssignees(organizationId),
    ]);
    if (!isStillWanted()) return false;
    queryClient.setQueryData(offlineSavedKeys.teamList(organizationId), teams);
    queryClient.setQueryData(offlineSavedKeys.orgAdmins(organizationId), admins);
    return true;
  } catch (error) {
    logger.error('Failed to save teams for offline use', error);
    return false;
  }
}
