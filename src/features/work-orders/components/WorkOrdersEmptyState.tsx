import React from 'react';
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Wrench } from 'lucide-react';
import type { QuickFilterPreset } from '@/features/work-orders/hooks/useWorkOrderFilters';

interface WorkOrdersEmptyStateProps {
  hasActiveFilters: boolean;
  searchOnly?: boolean;
  activePresets: Set<QuickFilterPreset>;
  onClearFilters?: () => void;
  canCreate?: boolean;
}

export const WorkOrdersEmptyState: React.FC<WorkOrdersEmptyStateProps> = ({
  hasActiveFilters,
  searchOnly,
  activePresets,
  onClearFilters,
  canCreate,
}) => {
  const isMyWorkActive = activePresets.has('my-work');

  return (
    <Card>
      <CardContent className="text-center py-12">
        <Wrench className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
        <h3 className="text-lg font-semibold mb-2">No work orders found</h3>
        <p className="text-muted-foreground mb-4">
          {searchOnly
            ? 'Try another title or equipment name.'
            : hasActiveFilters
            ? isMyWorkActive
              ? 'No work orders are currently assigned to you.'
              : 'No work orders match your current filters.'
            : canCreate ? 'Create a work order to assign maintenance or repairs to your team.'
              : 'Work orders will appear here when your team creates them.'}
        </p>
        {hasActiveFilters && onClearFilters && (
          <Button variant="outline" onClick={onClearFilters}>{searchOnly ? 'Clear search' : 'Clear filters'}</Button>
        )}
      </CardContent>
    </Card>
  );
};

