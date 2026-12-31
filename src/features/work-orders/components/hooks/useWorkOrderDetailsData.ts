import { useMemo } from 'react';
import { useApplyQueuedWorkOrderChanges } from '@/features/offline-queue/hooks/useQueuedWorkOrderChanges';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useAuth } from '@/hooks/useAuth';
import { useWorkOrderById } from '@/features/work-orders/hooks/useWorkOrders';
import { useOfflineQueuedWorkOrder } from '@/features/work-orders/hooks/useOfflineQueuedWorkOrder';
import { useOfflineQueuedPm } from '@/features/work-orders/hooks/useOfflineQueuedPm';
import { isOfflineId } from '@/features/work-orders/hooks/useOfflineMergedWorkOrders';
import { useEquipmentById } from '@/features/equipment/hooks/useEquipment';
import { usePMByWorkOrderAndEquipment } from '@/features/pm-templates/hooks/usePMData';
import { useWorkOrderPermissionLevels } from '@/features/work-orders/hooks/useWorkOrderPermissionLevels';
import { useTeamMembership } from '@/features/teams/hooks/useTeamMembership';
import { areRecordsOnAccessibleTeam, isOrgAdminRole } from '@/features/teams/utils/teamAccessScope';
import {
  canAddWorkOrderNotes,
  canUsePrivateWorkOrderNotes,
  isWorkOrderEditLocked,
} from '@/features/work-orders/utils/workOrderNotePermissions';
import { fieldWorkOrder } from '../../utils/fieldService';
import { canLogWorkOrderUsage, canViewWorkOrderCostsForWorkOrder } from '@/features/work-orders/utils/canViewWorkOrderCostsAccess';
import type { Tables } from '@/integrations/supabase/types';

/**
 * Pull together the data the work-order detail page needs.
 *
 * `equipment` is sourced from a dedicated `useEquipmentById` query so that
 * equipment mutations (status changes, name edits, location updates) that
 * invalidate `['equipment', orgId, equipmentId]` propagate to this view
 * immediately. The embedded join on the work-order is used as the initial
 * value while `useEquipmentById` is loading.
 */
export const useWorkOrderDetailsData = (workOrderId: string, selectedEquipmentId?: string) => {
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  const { teamMemberships, getUserTeamIds, isLoading: teamsLoading } = useTeamMembership();
  const viewingOfflinePlaceholder = isOfflineId(workOrderId || '');
  const isOrgAdmin = isOrgAdminRole(currentOrganization?.userRole);

  const teamsReady = isOrgAdmin || !teamsLoading;
  const { data: serverWorkOrder, isLoading: workOrderLoading, isError, refetch } = useWorkOrderById(
    currentOrganization?.id || '',
    viewingOfflinePlaceholder ? '' : workOrderId || '',
    {
      userTeamIds: isOrgAdmin ? undefined : getUserTeamIds(),
      isOrgAdmin,
      enabled: teamsReady,
    },
  );
  const offlineWorkOrder = useOfflineQueuedWorkOrder(workOrderId);
  // Show status changes, assignments and edits still waiting in the offline
  // queue, so the next step (pause, complete) is offered without a connection.
  const applyQueuedChanges = useApplyQueuedWorkOrderChanges();
  const fetchedWorkOrder = useMemo(() => {
    const base = serverWorkOrder ?? offlineWorkOrder ?? undefined;
    return base ? applyQueuedChanges(base) : undefined;
  }, [serverWorkOrder, offlineWorkOrder, applyQueuedChanges]);
  const workOrderAccessible = areRecordsOnAccessibleTeam(
    isOrgAdmin,
    getUserTeamIds(),
    fetchedWorkOrder?.equipmentTeamId,
  );
  const workOrder = useMemo(() => {
    if (!workOrderAccessible || !fetchedWorkOrder) return undefined;
    return isOrgAdmin ? fetchedWorkOrder : fieldWorkOrder(fetchedWorkOrder);
  }, [workOrderAccessible, fetchedWorkOrder, isOrgAdmin]);

  const { data: freshEquipment } = useEquipmentById(
    currentOrganization?.id,
    workOrder?.equipment_id,
    {
      userTeamIds: isOrgAdmin ? undefined : getUserTeamIds(),
      isOrgAdmin,
      enabled: teamsReady,
    },
  );
  const equipment = freshEquipment ?? workOrder?.equipment ?? undefined;

  // Fetch PM data for specific equipment if work order has PM enabled
  const {
    data: serverPmData,
    isLoading: pmLoading,
    isFetching: pmFetching,
    isError: pmError,
    refetch: refetchPM,
  } = usePMByWorkOrderAndEquipment(
    viewingOfflinePlaceholder ? '' : workOrderId || '',
    selectedEquipmentId || workOrder?.equipment_id || ''
  );
  const offlinePmData = useOfflineQueuedPm(
    viewingOfflinePlaceholder ? workOrderId : undefined,
    selectedEquipmentId || workOrder?.equipment_id || undefined,
  );
  const pmData = serverPmData ?? offlinePmData ?? undefined;

  const permissionLevels = useWorkOrderPermissionLevels();

  // Calculate derived state
  const createdByCurrentUser = workOrder?.created_by === user?.id;
  const formMode = workOrder ? permissionLevels.getFormMode(workOrder as Tables<'work_orders'>, createdByCurrentUser) : 'viewer';
  const isWorkOrderLocked = workOrder ? isWorkOrderEditLocked(workOrder.status) : false;

  const notePermissionInput = {
    status: workOrder?.status ?? 'submitted',
    teamId: workOrder?.equipmentTeamId,
    createdBy: workOrder?.created_by,
    userId: user?.id,
    isOrgAdmin: permissionLevels.isManager,
    teamMemberships,
  };

  const canAddNotes = canAddWorkOrderNotes(notePermissionInput);
  const canUsePrivateNotes = canUsePrivateWorkOrderNotes(notePermissionInput);

  const costContext = { userId: user?.id, isOrgAdmin, teamMemberships };
  const canViewWorkOrderCosts = canViewWorkOrderCostsForWorkOrder(workOrder, costContext);
  const canAddCosts = canLogWorkOrderUsage(workOrder, costContext);
  const canEditCosts = canViewWorkOrderCosts;
  const baseCanAddNotes = canAddNotes;
  const baseCanUpload = permissionLevels.isManager || createdByCurrentUser;
  const canUpload = baseCanUpload && !isWorkOrderLocked;
  const canEdit = formMode === 'manager' || (formMode === 'requestor' && createdByCurrentUser);

  return {
    workOrder,
    equipment,
    pmData,
    retryWorkOrder: isError ? () => { void refetch(); } : undefined,
    workOrderLoading: workOrderLoading || (!isOrgAdmin && teamsLoading),
    pmLoading: pmLoading || (!pmData && pmFetching),
    retryPM: () => { void refetchPM(); },
    pmError, // Expose PM query error state
    permissionLevels,
    formMode,
    isWorkOrderLocked,
    canAddCosts: canAddCosts && !isWorkOrderLocked,
    canEditCosts: canEditCosts && !isWorkOrderLocked,
    canViewWorkOrderCosts,
    canAddNotes,
    canUsePrivateNotes,
    canUpload,
    canEdit,
    baseCanAddNotes,
    createdByCurrentUser,
    currentOrganization
  };
};
