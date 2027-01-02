import React from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { ArrowLeft, MoreHorizontal } from 'lucide-react';

interface WorkOrderDetailsMobileHeaderProps {
  workOrder: {
    title: string;
  };
  showExports?: boolean;
  /** Opens unified overflow/actions sheet */
  onOpenActionSheet: () => void;
}

export const WorkOrderDetailsMobileHeader: React.FC<WorkOrderDetailsMobileHeaderProps> = ({
  workOrder,
  showExports = false,
  onOpenActionSheet,
}) => {
  return (
    <>
      <div
        data-sticky-workspace=""
        className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-background px-3 py-2 md:hidden"
      >
        <Button
          variant="ghost"
          asChild
          className="-ml-2 min-h-11 gap-1.5 px-2 text-muted-foreground hover:text-foreground touch-manipulation"
        >
          <Link to="/dashboard/work-orders">
            <ArrowLeft className="h-4 w-4" aria-hidden />
            <span className="text-sm font-medium">Work Orders</span>
          </Link>
        </Button>
        <Button
          variant="outline"
          onClick={() => void onOpenActionSheet()}
          className="min-h-11 min-w-11 touch-manipulation"
          aria-label={showExports ? 'Open work order quick actions and exports' : 'Open work order quick actions'}
          title={showExports ? 'Actions and exports' : 'Open actions and settings'}
        >
          <MoreHorizontal className="size-5" aria-hidden />
          Actions
        </Button>
      </div>
      <h1
        className="break-words border-b px-3 pb-3 text-xl font-bold leading-tight md:hidden"
        data-route-heading="true"
        tabIndex={-1}
      >
        {workOrder.title}
      </h1>
    </>
  );
};
