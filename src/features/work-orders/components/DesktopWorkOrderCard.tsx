import React from 'react';
import type { WorkOrder } from '@/features/work-orders/types/workOrder';
import WorkOrderCard from './WorkOrderCard';

interface DesktopWorkOrderCardProps {
  workOrder: WorkOrder;
  onNavigate: (id: string) => void;
}

const DesktopWorkOrderCard: React.FC<DesktopWorkOrderCardProps> = ({ 
  workOrder, 
  onNavigate,
}) => {
  return (
    <WorkOrderCard
      workOrder={workOrder}
      variant="desktop"
      onNavigate={onNavigate}
    />
  );
};

export default DesktopWorkOrderCard;

