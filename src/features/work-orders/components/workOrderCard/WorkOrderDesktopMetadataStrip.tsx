import { useCanViewWorkOrderCostsForWorkOrder } from '@/features/work-orders/hooks/useCanViewWorkOrderCosts';
import { workOrderRecordDateLabel } from '@/features/work-orders/utils/workOrderHelpers';
import { resolveWorkOrderAssignment } from '@/features/work-orders/utils/resolveWorkOrderAssignment';
import React from 'react';
import { AlertTriangle, Calendar, Clock, MapPin, User, Users, UserX } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import ClickableAddress from '@/components/ui/ClickableAddress';
import { cn } from '@/lib/utils';
import { WorkOrderAssignmentHover } from '../WorkOrderAssignmentHover';
import WorkOrderCostSubtotal from '../WorkOrderCostSubtotal';
import { formatDueDisplay, parseDue } from '@/features/work-orders/calendar';
import type { WorkOrder } from '@/features/work-orders/types/workOrder';
import type { AssignmentWorkOrderContext } from '@/features/work-orders/hooks/useWorkOrderContextualAssignment';

type WorkOrderDesktopMetadataStripProps = {
  workOrder: WorkOrder;
  assignmentContext: AssignmentWorkOrderContext;
  fmtDate: (value?: string | null) => string;
  formatDay: (value: Date) => string;
  formatDateTime: (value: Date) => string;
  isWorkOrderOverdue: boolean;
  canEditAssignment: boolean;
  canEdit: boolean;
};

export const WorkOrderDesktopMetadataStrip: React.FC<WorkOrderDesktopMetadataStripProps> = ({
  workOrder,
  assignmentContext,
  fmtDate,
  formatDay,
  formatDateTime,
  isWorkOrderOverdue,
  canEditAssignment,
  canEdit,
}) => {
  const assignment = resolveWorkOrderAssignment(workOrder);
  const equipmentTeamName = workOrder.equipmentTeamName ?? workOrder.teamName;
  const createdDateValue = workOrder.created_date;
  const due = parseDue(workOrder);
  const dueLabel = formatDueDisplay(due, {
    formatDay,
    formatTimed: formatDateTime,
  });
  const canViewLabor = useCanViewWorkOrderCostsForWorkOrder(workOrder);
  const estimatedHoursValue = workOrder.estimated_hours;
  const completedDateValue = workOrder.completed_date;

  const assigneeLabel = assignment.id ? (
    <>
      <User className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate max-w-40">{assignment.name}</span>
    </>
  ) : (
    <>
      <UserX className="h-3.5 w-3.5 shrink-0" />
      Unassigned
    </>
  );

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground mt-3 pt-3 border-t">
      <span className="inline-flex items-center gap-1">
        <Calendar className="h-3.5 w-3.5 shrink-0" />
        {workOrderRecordDateLabel(workOrder)} {fmtDate(createdDateValue)}
      </span>

      {dueLabel && (
        <span className={cn('inline-flex items-center gap-1', isWorkOrderOverdue && 'text-destructive font-medium')}>
          <Clock className="h-3.5 w-3.5 shrink-0" />
          Due {dueLabel}
          {isWorkOrderOverdue && (
            <Tooltip>
              <TooltipTrigger asChild>
                <AlertTriangle className="h-3 w-3" />
              </TooltipTrigger>
              <TooltipContent>Overdue &mdash; due date has passed</TooltipContent>
            </Tooltip>
          )}
        </span>
      )}

      {equipmentTeamName && (
        <span className="inline-flex items-center gap-1">
          <Users className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate max-w-48">{equipmentTeamName}</span>
        </span>
      )}

      <WorkOrderAssignmentHover workOrder={assignmentContext} disabled={!canEditAssignment}>
        {canEditAssignment ? (
          <button
            type="button"
            className="inline-flex items-center gap-1 cursor-pointer hover:text-foreground rounded px-1 -mx-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {assigneeLabel}
          </button>
        ) : (
          <span className="inline-flex items-center gap-1">{assigneeLabel}</span>
        )}
      </WorkOrderAssignmentHover>

      {workOrder.effectiveLocation && (
        <span className="inline-flex min-w-0 max-w-full items-center gap-1">
          <MapPin className="h-3.5 w-3.5 shrink-0" />
          <ClickableAddress
            address={workOrder.effectiveLocation.formattedAddress}
            lat={workOrder.effectiveLocation.lat}
            lng={workOrder.effectiveLocation.lng}
            className="text-sm truncate"
            showIcon={false}
            compact
          />
        </span>
      )}

      {estimatedHoursValue != null && (
        <span className="inline-flex items-center gap-1">
          <Clock className="h-3.5 w-3.5 shrink-0" />
          Est. {estimatedHoursValue}h
        </span>
      )}

      {completedDateValue && (
        <span className="inline-flex items-center gap-1 text-success">
          Completed {fmtDate(completedDateValue)}
        </span>
      )}

      {canViewLabor && canEdit && (
        <WorkOrderCostSubtotal workOrderId={workOrder.id} className="text-sm" hideWhenEmpty />
      )}
    </div>
  );
};
