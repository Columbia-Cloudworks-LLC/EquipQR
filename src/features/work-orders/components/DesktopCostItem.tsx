
import React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Trash2, Package } from 'lucide-react';
import { WorkOrderCostItem } from '@/features/work-orders/hooks/useWorkOrderCostsState';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

import {
  formatWorkOrderCostCurrency,
} from '@/features/work-orders/utils/workOrderCostFormatters';

interface DesktopCostItemProps {
  cost: WorkOrderCostItem;
  descriptionRef?: React.Ref<HTMLInputElement>;
  onRemoveCost: (id: string) => void;
  onUpdateCost: (id: string, field: keyof WorkOrderCostItem, value: string | number) => void;
  canRemove: boolean;
}

const DesktopCostItem: React.FC<DesktopCostItemProps> = React.memo(({
  cost,
  descriptionRef,
  onRemoveCost,
  onUpdateCost,
  canRemove
}) => {
  const isFromInventory = !!cost.inventory_item_id;

  return (
    <div className={`flex items-center justify-between p-3 rounded-lg ${isFromInventory ? 'bg-info/10 dark:bg-info/15 border border-info/30 dark:border-info/40' : 'bg-muted/50'}`}>
      <div className="min-w-0 flex-1 grid grid-cols-[minmax(0,1fr)_4.75rem_6.25rem_6rem_2.25rem] gap-2 items-center">
        <div className="flex min-w-0 items-center gap-2">
          {isFromInventory && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Package className="h-4 w-4 text-info shrink-0" />
              </TooltipTrigger>
              <TooltipContent>From inventory - removing will restore stock</TooltipContent>
            </Tooltip>
          )}
          <Input
            aria-label="Cost description"
            title={cost.description}
            ref={descriptionRef}
            value={cost.description}
            onChange={(e) => onUpdateCost(cost.id, 'description', e.target.value)}
            placeholder="Enter description..."
            className="h-9 min-w-0 px-2"
            readOnly={isFromInventory}
          />
        </div>
        <Input
          type="text"
          inputMode="decimal"
          aria-label="Quantity"
          value={cost.quantityDraft ?? cost.quantity}
          onChange={(e) => onUpdateCost(cost.id, 'quantityDraft', e.target.value)}
          placeholder="Qty"
          className="h-9 min-w-0 px-2"
        />
        <div className="flex items-center gap-1">
          <span className="text-sm text-muted-foreground">$</span>
          <Input
            type="text"
            inputMode="decimal"
            aria-label="Unit Price"
            value={cost.priceDraft ?? cost.unit_price_cents / 100}
            onChange={(e) => onUpdateCost(cost.id, 'priceDraft', e.target.value)}
            placeholder="0.00"
            className="h-9 min-w-0 px-2"
          />
        </div>
        <div className="contents">
          <span className="break-words text-right font-semibold text-sm">
            {formatWorkOrderCostCurrency(cost.total_price_cents)}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={'Remove '+cost.description}
            onClick={() => onRemoveCost(cost.id)}
            className="size-9 p-0 text-destructive hover:text-destructive"
            disabled={!canRemove}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
});

DesktopCostItem.displayName = 'DesktopCostItem';

export default DesktopCostItem;
