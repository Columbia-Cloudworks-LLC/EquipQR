import React from 'react';
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';

interface AutoAssignmentBannerProps {
  unassignedCount: number;
  orders: { id: string; title: string }[];
  onAssignAll: () => void;
  isAssigning: boolean;
}

export const AutoAssignmentBanner: React.FC<AutoAssignmentBannerProps> = ({
  unassignedCount,
  orders,
  onAssignAll,
  isAssigning
}) => {
  const batchSize = orders.length;
  if (!batchSize || !unassignedCount) return null;

  return (
    <Card className="border-info/30 bg-info/10 dark:border-info/40 dark:bg-info/15">
      <CardContent className="pt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-medium text-info dark:text-info">
              {unassignedCount} unassigned work order{unassignedCount !== 1 ? 's' : ''} found
            </h3>
            <p className="text-sm text-info dark:text-info mt-1">
              Submitted orders without an assignee across all teams. Search, dates and list filters don’t apply.
              {batchSize < unassignedCount && ` This will assign the oldest ${batchSize} first.`}
            </p>
          </div>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button disabled={isAssigning}>
                {isAssigning ? 'Assigning…' : 'Review assignments'}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent className="max-h-[90dvh] overflow-y-auto">
              <AlertDialogHeader>
                <AlertDialogTitle>Assign {batchSize} work order{batchSize === 1 ? '' : 's'} to yourself?</AlertDialogTitle>
                <AlertDialogDescription>
                  These orders come from all teams, regardless of your search, dates or filters.
                  Orders taken by someone else or no longer submitted will be skipped.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <ol className="max-h-[40dvh] list-decimal space-y-1 overflow-y-auto pl-6 text-sm">
                {orders.map(order => (
                  <li key={order.id} className="wrap-anywhere">
                    {order.title} <span className="text-muted-foreground">#{order.id.slice(0, 8)}</span>
                  </li>
                ))}
              </ol>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={onAssignAll} disabled={isAssigning}>
                  {batchSize < unassignedCount ? `Assign ${batchSize} to Me` : 'Assign All to Me'}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </CardContent>
    </Card>
  );
};


