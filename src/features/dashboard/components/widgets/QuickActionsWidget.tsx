import React from 'react';
import { Link } from 'react-router-dom';
import { Plus, Forklift, ClipboardList } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

import { useUnifiedPermissions } from '@/hooks/useUnifiedPermissions';
import { openNewWorkOrder } from '@/features/work-orders/launcher/newWorkOrderLauncher';

const QuickActionsWidget: React.FC = () => {
  const { workOrders, equipment } = useUnifiedPermissions();
  const linkStyle = 'h-auto min-h-11 justify-start whitespace-normal text-left';
  return (
    <Card className="h-full">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Quick Actions</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-2">
        {workOrders.getPermissions().canCreate && (
          <Button className={linkStyle} onClick={() => openNewWorkOrder()}>
            <Plus aria-hidden /> New Work Order
          </Button>
        )}
        {(equipment.canCreateAny || equipment.canCreateForAnyTeam) && (
          <Button className={linkStyle} variant="outline" asChild>
            <Link to="/dashboard/equipment?create=true"><Forklift aria-hidden /> Add Equipment</Link>
          </Button>
        )}
        <Button className={linkStyle} variant="outline" asChild>
          <Link to="/dashboard/work-orders"><ClipboardList aria-hidden /> All Work Orders</Link>
        </Button>
      </CardContent>
    </Card>
  );
};

export default QuickActionsWidget;
