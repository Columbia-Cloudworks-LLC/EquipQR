import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ClipboardList } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getPMActionLabel, getPMChecklistStats } from '../utils/pmChecklistStats';
import { buildWorkOrderStatusActions } from '@/features/work-orders/utils/buildWorkOrderStatusActions';
import { useId } from 'react';
import { useSimpleOrganizationSafe } from '@/hooks/useSimpleOrganization';
import { WorkOrderCompleteConfirmDialog } from './WorkOrderCompleteConfirmDialog';
import type { WorkOrderLike } from '@/features/work-orders/utils/workOrderTypeConversion';
import { useWorkOrderStatusChangeHandlers } from '@/features/work-orders/hooks/useWorkOrderStatusChangeHandlers';
import WorkOrderAcceptanceModal from './WorkOrderAcceptanceModal';

interface WorkOrderPrimaryActionButtonProps {
  workOrder: WorkOrderLike & { title: string; description: string; equipment_id: string; updated_at?: string | null };
  organizationId?: string; // Optional for backward compatibility, but will use context if not provided
}

export const WorkOrderPrimaryActionButton: React.FC<WorkOrderPrimaryActionButtonProps> = ({
  workOrder,
  organizationId: propOrganizationId
}) => {
  const descriptionId = useId();
  const context = useSimpleOrganizationSafe();
  const contextOrganizationId = context?.organizationId ?? null;
  const organizationId = propOrganizationId || contextOrganizationId || '';
  const [showAcceptanceModal, setShowAcceptanceModal] = useState(false);
  const [showCompleteDialog, setShowCompleteDialog] = useState(false);

  const {
    updateStatusMutation,
    acceptanceMutation,
    isManager,
    isTechnician,
    canPerformStatusActions,
    canCompleteWorkOrder,
    pmData,
    handleStatusChange,
    handleAcceptanceComplete,
  } = useWorkOrderStatusChangeHandlers(
    workOrder,
    organizationId,
    () => setShowAcceptanceModal(true),
    undefined,
    () => setShowCompleteDialog(true),
  );
  
  if (!organizationId) {
    return null;
  }

  const primaryAction = buildWorkOrderStatusActions({
    status: workOrder.status,
    assigneeId: workOrder.assignee_id,
    canPerformStatusActions: canPerformStatusActions(),
    isManager,
    isTechnician,
    canComplete: canCompleteWorkOrder(),
    onStatusChange: handleStatusChange,
  }).find(action => action.label !== 'Cancel' && action.label !== 'Put on Hold');

  if (!primaryAction) {
    return null;
  }

  if (primaryAction.disabled && workOrder.has_pm && workOrder.status === 'in_progress') {
    return (
      <Button asChild size="sm" onClick={event => event.stopPropagation()}>
        <Link to={'/dashboard/work-orders/' + workOrder.id + '?action=pm'}>
          <ClipboardList aria-hidden />
          {getPMActionLabel(getPMChecklistStats(pmData?.checklist_data))}
        </Link>
      </Button>
    );
  }

  const IconComponent = primaryAction.icon;

  return (
    <>
      <div className="relative">
        <Button
          variant={primaryAction.variant}
          size="sm"
          onClick={(e) => {
            e.stopPropagation();
            primaryAction.action();
          }}
          disabled={updateStatusMutation.isPending || acceptanceMutation.isPending || primaryAction.disabled}
          className="font-medium"
          title={primaryAction.description}
          aria-describedby={primaryAction.disabled ? descriptionId : undefined}
        >
          <IconComponent className="h-4 w-4 mr-2" />
          {primaryAction.label}
        </Button>
        
        {primaryAction.disabled && (
          <p id={descriptionId} className="mt-1 max-w-64 text-xs text-muted-foreground">
            {primaryAction.description}
          </p>
        )}
      </div>

      {showAcceptanceModal && (
        <WorkOrderAcceptanceModal
          open
          onClose={() => setShowAcceptanceModal(false)}
          workOrder={workOrder}
          organizationId={organizationId}
          onAccept={handleAcceptanceComplete}
        />
      )}
      {showCompleteDialog && (
        <WorkOrderCompleteConfirmDialog
          open
          onOpenChange={setShowCompleteDialog}
          isPending={updateStatusMutation.isPending}
          onConfirm={() => updateStatusMutation.mutate({
            workOrderId: workOrder.id,
            newStatus: 'completed',
            serverUpdatedAt: workOrder.updated_at ?? undefined,
          })}
        />
      )}
    </>
  );
};
