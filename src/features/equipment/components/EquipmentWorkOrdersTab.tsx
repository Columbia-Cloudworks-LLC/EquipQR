import { LoadError } from '@/components/common/LoadError';
import React, { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Plus, Clock } from 'lucide-react';
import { Tables } from '@/integrations/supabase/types';
import { useEquipmentWorkOrders } from '@/features/equipment/hooks/useEquipment';
import { useIsMobile } from '@/hooks/use-mobile';
import { useUnifiedPermissions } from '@/hooks/useUnifiedPermissions';
import WorkOrderForm from '@/features/work-orders/components/WorkOrderForm';
import MobileWorkOrderCard from './MobileWorkOrderCard';
import DesktopWorkOrderCard from '@/features/work-orders/components/DesktopWorkOrderCard';
import { HistoricalWorkOrderBadge } from '@/features/work-orders/components/HistoricalWorkOrderBadge';
import EquipmentPMInfo from './EquipmentPMInfo';

interface EquipmentWorkOrdersTabProps {
  archived?: boolean;
  equipmentId: string;
  organizationId: string;
  onCreateWorkOrder?: () => void;
  equipmentManufacturer?: string;
  equipmentModel?: string;
  equipmentSerialNumber?: string;
  /** Full equipment record; enables PM controls at the top of the tab (#1212). */
  equipment?: Tables<'equipment'>;
  assignedTeamName?: string | null;
}

const EquipmentWorkOrdersTab: React.FC<EquipmentWorkOrdersTabProps> = ({
  archived = false,
  equipmentId,
  organizationId,
  onCreateWorkOrder,
  equipmentManufacturer,
  equipmentModel,
  equipmentSerialNumber,
  equipment,
  assignedTeamName,
}) => {
  const navigate = useNavigate();
  const [showWorkOrderForm, setShowWorkOrderForm] = useState(false);
  const { data, isLoading, isError, isPaused, refetch } = useEquipmentWorkOrders(organizationId, equipmentId);
  const workOrders = data ?? [];
  const isMobile = useIsMobile();
  const permissions = useUnifiedPermissions();
  const canCreateOrder = !archived && permissions.workOrders.canCreateForTeam(equipment?.team_id);
  const canEdit = equipment
    ? permissions.equipment.getPermissions(equipment.team_id || undefined).canEdit
    : false;

  const getCurrentTeamDisplay = useCallback(() => {
    if (assignedTeamName) {
      return assignedTeamName;
    }
    if (!equipment?.team_id) {
      return 'Unassigned';
    }
    return 'Unknown Team';
  }, [assignedTeamName, equipment?.team_id]);

  const handleCreateWorkOrder = () => {
    if (onCreateWorkOrder) {
      onCreateWorkOrder();
    } else {
      setShowWorkOrderForm(true);
    }
  };

  if (isError || (isPaused && !data)) return <LoadError label="work order history" retry={refetch} />;

  if (isLoading) {
    return (
      <div className="space-y-4">
        {[...Array(3)].map((_, i) => (
          <Card key={i}>
            <CardContent className={isMobile ? "p-4" : "pt-6"}>
              <div className={`bg-muted animate-pulse rounded ${isMobile ? 'h-20' : 'h-24'}`} />
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {equipment && !archived ? (
        <EquipmentPMInfo
          equipment={equipment}
          canEdit={canEdit}
          getCurrentTeamDisplay={getCurrentTeamDisplay}
        />
      ) : null}

      {/* Header */}
      <div className={`flex items-center justify-between ${isMobile ? 'flex-col gap-3' : ''}`}>
        <div className={isMobile ? 'text-center' : ''}>
          <h3 className={`font-semibold ${isMobile ? 'text-base' : 'text-lg'}`}>Work Orders</h3>
          <p className="text-sm text-muted-foreground">
            {workOrders.length} {workOrders.length === 1 ? 'work order' : 'work orders'}
          </p>
        </div>
        {canCreateOrder && workOrders.length > 0 && <Button onClick={handleCreateWorkOrder} size={isMobile ? 'sm' : 'default'} className={isMobile ? 'w-full' : ''}>
          <Plus className="h-4 w-4 mr-2" />
          {isMobile ? 'Create' : 'Create Work Order'}
        </Button>}
      </div>

      {/* Work Orders List */}
      <div className="space-y-4">
        {workOrders.length === 0 ? (
          <Card>
            <CardContent className="text-center py-12">
              <Clock className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
              <h3 className="text-lg font-semibold mb-2">No work orders</h3>
              <p className="text-muted-foreground mb-4">
                No work orders have been created for this equipment yet.
              </p>
              {canCreateOrder && <Button onClick={handleCreateWorkOrder}>
                <Plus className="h-4 w-4 mr-2" />
                Create First Work Order
              </Button>}
            </CardContent>
          </Card>
        ) : (
          workOrders.map((workOrder) => {
            // Type adapter for work order data
            const adaptedWorkOrder = {
              ...workOrder,
              equipmentId: workOrder.equipment_id || '',
              createdDate: workOrder.created_date,
              dueDate: workOrder.due_date,
              estimatedHours: workOrder.estimated_hours,
              completedDate: workOrder.completed_date,
              assigneeId: workOrder.assignee_id,
              // A work order's team is its equipment's team (#1729). Without it,
              // team managers fail the workorder.edit/assign checks on the cards.
              equipmentTeamId: equipment?.team_id ?? undefined,
              equipmentManufacturer,
              equipmentModel,
              equipmentSerialNumber,
            };

            return (
              <div key={workOrder.id} className="space-y-2">
                {workOrder.is_historical && (
                  <HistoricalWorkOrderBadge
                    workOrder={{
                      is_historical: workOrder.is_historical,
                      historical_start_date: workOrder.historical_start_date ?? undefined,
                      historical_notes: workOrder.historical_notes ?? undefined,
                    }}
                  />
                )}
                {isMobile ? (
                  <MobileWorkOrderCard 
                    workOrder={adaptedWorkOrder} 
                  />
                ) : (
                  <DesktopWorkOrderCard 
                    workOrder={adaptedWorkOrder}
                    onNavigate={(id) => navigate(`/dashboard/work-orders/${id}`)}
                  />
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Enhanced Work Order Form */}
      <WorkOrderForm
        open={showWorkOrderForm}
        onClose={() => setShowWorkOrderForm(false)}
        equipmentId={equipmentId}
      />
    </div>
  );
};

export default EquipmentWorkOrdersTab;
