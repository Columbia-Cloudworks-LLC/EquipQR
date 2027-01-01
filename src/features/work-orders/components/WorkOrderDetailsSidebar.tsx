
import React from 'react';
import { Button } from '@/components/ui/button';
import { useIsMobile } from '@/hooks/use-mobile';
import WorkOrderStatusManager from '@/features/work-orders/components/WorkOrderStatusManager';
import { WorkOrderDetailsRequestorStatus } from './WorkOrderDetailsRequestorStatus';
import { WorkOrderDetailsStatusLockWarning } from './WorkOrderDetailsStatusLockWarning';
import { WorkOrderCustomerContactsCard } from '@/features/work-orders/components/WorkOrderDetailsSharedCards';
import { WorkOrderDetailsData, EquipmentData, PMData, PermissionLevels, OrganizationData } from '@/features/work-orders/types/workOrderDetails';
import type { WorkOrderLike } from '@/features/work-orders/utils/workOrderTypeConversion';

interface WorkOrderDetailsSidebarProps {
  workOrder: WorkOrderDetailsData;
  equipment?: EquipmentData | null;
  pmData?: PMData | null;
  formMode: string;
  permissionLevels: PermissionLevels;
  currentOrganization: OrganizationData;
  showMobileSidebar: boolean;
  onCloseMobileSidebar: () => void;
  /** Full team details from equipment join */
  team?: {
    id: string;
    name: string;
    description?: string;
    location_address?: string | null;
    location_lat?: number | null;
    location_lng?: number | null;
  } | null;
  isWorkOrderLocked?: boolean;
  baseCanAddNotes?: boolean;
  onStatusUpdate?: (newStatus: WorkOrderLike['status']) => void;
  canViewWorkOrderCosts?: boolean;
}

export const WorkOrderDetailsSidebar: React.FC<WorkOrderDetailsSidebarProps> = ({
  workOrder,
  equipment,
  pmData,
  formMode,
  permissionLevels,
  currentOrganization,
  showMobileSidebar,
  onCloseMobileSidebar,
  team,
  isWorkOrderLocked = false,
  baseCanAddNotes = false,
  onStatusUpdate,
  canViewWorkOrderCosts = false,
}) => {
  const isMobile = useIsMobile();

  return (
    <div className={`
      ${isMobile ? (
        showMobileSidebar 
          ? 'fixed inset-0 z-50 bg-background p-4 overflow-y-auto' 
          : 'hidden'
      ) : 'space-y-6'}
    `}>
      {isMobile && showMobileSidebar && (
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">Work Order Info</h2>
          <Button 
            variant="ghost" 
            size="sm"
            onClick={onCloseMobileSidebar}
          >
            ✕
          </Button>
        </div>
      )}

      <div className="space-y-4 lg:space-y-6">
        {/* Status Management with Assignment - Only managers can change status */}
        {permissionLevels.isManager && (
          <WorkOrderStatusManager 
            workOrder={{
              ...workOrder,
              equipmentTeamId: equipment?.team_id
            }} 
            organizationId={currentOrganization.id}
            hideStatusActions={isMobile && showMobileSidebar}
            contextData={{
              dueDate: workOrder.due_date ?? undefined,
              dueDateHasTime: workOrder.due_date_has_time ?? false,
              estimatedHours: workOrder.estimated_hours ?? undefined,
              equipmentId: equipment?.id,
              equipmentName: equipment?.name,
              pmStatus: workOrder.has_pm && pmData ? pmData.status : undefined,
              formMode,
              team: team || null,
            }}
          />
        )}

        <WorkOrderDetailsStatusLockWarning
          workOrder={workOrder}
          pmStatus={pmData?.status}
          isWorkOrderLocked={isWorkOrderLocked}
          baseCanAddNotes={baseCanAddNotes}
          isAdmin={permissionLevels.isManager}
          onStatusUpdate={onStatusUpdate}
        />

        {/* Status Info for Requestors - now includes context data */}
        <WorkOrderDetailsRequestorStatus 
          workOrder={workOrder}
          permissionLevels={permissionLevels}
          equipment={equipment}
          pmData={pmData}
          canViewInternalLabor={canViewWorkOrderCosts}
        />

        <WorkOrderCustomerContactsCard
          customerId={equipment?.customer_id}
          canView={permissionLevels.isManager || permissionLevels.isTechnician}
        />
      </div>
    </div>
  );
};

