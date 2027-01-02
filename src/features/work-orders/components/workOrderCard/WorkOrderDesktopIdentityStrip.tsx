import { useCanViewWorkOrderCostsForWorkOrder } from '../../hooks/useCanViewWorkOrderCosts';
import { serviceText } from '../../utils/fieldService';
import React from 'react';
import { CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { additionalEquipmentModel, formatWorkOrderMachineHours, formatWorkOrderPriorityLabel } from '@/features/work-orders/utils/workOrderEquipmentVisuals';
import { cn } from '@/lib/utils';
import { getWorkOrderStatusColor, formatStatus } from '@/features/work-orders/utils/workOrderHelpers';
import { getPriorityBadgeClass } from '@/lib/status-colors';
import { WorkOrderQuickActions } from '../WorkOrderQuickActions';
import QuickBooksInvoiceStatusBadge from '../QuickBooksInvoiceStatusBadge';
import { PendingSyncBadge } from '@/features/offline-queue/components/PendingSyncBadge';
import type { MergedWorkOrder } from '@/features/work-orders/hooks/useOfflineMergedWorkOrders';
import type { WorkOrder } from '@/features/work-orders/types/workOrder';
import { WorkOrderEquipmentThumbnail } from './WorkOrderEquipmentThumbnail';

type WorkOrderDesktopIdentityStripProps = {
  workOrder: WorkOrder;
  isAboveTheFold?: boolean;
};

export const WorkOrderDesktopIdentityStrip: React.FC<WorkOrderDesktopIdentityStripProps> = ({
  workOrder,
  isAboveTheFold,
}) => {
  const machineHours = formatWorkOrderMachineHours(workOrder.equipmentWorkingHours);
  const canViewCosts = useCanViewWorkOrderCostsForWorkOrder(workOrder);
  const showDescription = workOrder.description && workOrder.description !== workOrder.title;
  const model = additionalEquipmentModel(workOrder.equipmentName, workOrder.equipmentModel);

  return (
    <div className="flex flex-wrap items-start gap-3">
      <WorkOrderEquipmentThumbnail
        imageUrl={workOrder.equipmentImageUrl}
        equipmentName={workOrder.equipmentName}
        equipmentAltContext={workOrder.title}
        className="h-16 w-16 rounded-lg shrink-0"
        iconClassName="h-10 w-10"
        isAboveTheFold={isAboveTheFold}
      />
      <div className="min-w-0 flex-1 basis-36 break-words">
        <CardTitle className="text-lg font-semibold leading-tight">
          {workOrder.title}
        </CardTitle>
        {showDescription && (
          <p className="text-sm text-muted-foreground mt-0.5 truncate">
            {canViewCosts ? workOrder.description : serviceText(workOrder.description ?? '')}
          </p>
        )}
        {workOrder.equipmentName && (
          <p className="text-sm text-muted-foreground mt-1">
            {workOrder.equipmentName}
            {model && <span className="ml-1.5 text-xs">{model}</span>}
            {machineHours && (
              <span className="ml-1.5 inline-block whitespace-nowrap text-xs">
                <span aria-hidden="true">• </span>{machineHours}
              </span>
            )}
          </p>
        )}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <WorkOrderQuickActions
          workOrderId={workOrder.id}
          identity={workOrder}
          createdBy={workOrder.created_by}
          workOrderStatus={workOrder.status}
          equipmentTeamId={workOrder.equipmentTeamId}
        />
        <Badge className={getWorkOrderStatusColor(workOrder.status)}>
          {formatStatus(workOrder.status)}
        </Badge>
        <Badge
          variant="outline"
          className={cn('capitalize', getPriorityBadgeClass(workOrder.priority))}
        >
          {formatWorkOrderPriorityLabel(workOrder.priority)}
        </Badge>
        {canViewCosts && (<QuickBooksInvoiceStatusBadge
          status={workOrder.invoiceStatus ?? workOrder.invoice_status}
          invoiceNumber={workOrder.quickbooksInvoiceNumber ?? workOrder.quickbooks_invoice_number}
          balanceCents={workOrder.invoiceBalanceCents ?? workOrder.invoice_balance_cents}
          paidAt={workOrder.invoicePaidAt ?? workOrder.invoice_paid_at}
        />)}
        {(workOrder as MergedWorkOrder)._isPendingSync && <PendingSyncBadge />}
      </div>
    </div>
  );
};
