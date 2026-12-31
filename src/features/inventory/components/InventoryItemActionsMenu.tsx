import { Eye, Layers, Minus, Pencil, Plus, QrCode } from 'lucide-react';
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import type { InventoryItem } from '@/features/inventory/types/inventory';

export type InventoryItemActionHandlers = {
  canCreate: boolean;
  adjustPending: boolean;
  onViewDetails: (itemId: string) => void;
  onQuickAdjust: (itemId: string, delta: 1 | -1) => void;
  onShowQR: (item: InventoryItem) => void;
  onEdit: (item: InventoryItem) => void;
  onManageAlternateGroups?: (itemId: string) => void;
};

type InventoryItemActionsMenuProps = InventoryItemActionHandlers & {
  item: InventoryItem;
};

export function InventoryItemActionsMenu({
  item,
  canCreate,
  adjustPending,
  onViewDetails,
  onQuickAdjust,
  onShowQR,
  onEdit,
  onManageAlternateGroups,
}: InventoryItemActionsMenuProps) {
  const limited = item.availableUnits != null && item.availableUnits !== item.quantity_on_hand;
  return (
    <>
      <DropdownMenuLabel className="break-words">
        <strong className="block">{item.name}</strong>
        <span className="font-normal text-muted-foreground">
          {item.sku && 'SKU ' + item.sku + ' · '}{item.quantity_on_hand} on hand
          {limited && ' · ' + item.availableUnits + ' available'}
        </span>
      </DropdownMenuLabel>
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={() => onViewDetails(item.id)}>
        <Eye className="mr-2 h-4 w-4" />
        View Details
      </DropdownMenuItem>
      {canCreate && (
        <DropdownMenuItem
          onClick={() => {
            void onQuickAdjust(item.id, 1);
          }}
          disabled={adjustPending}
        >
          <Plus className="mr-2 h-4 w-4" />
          Add 1
        </DropdownMenuItem>
      )}
      {canCreate && (
        <DropdownMenuItem
          className="mt-1 border-t rounded-t-none"
          onClick={() => {
            void onQuickAdjust(item.id, -1);
          }}
          disabled={adjustPending}
        >
          <Minus className="mr-2 h-4 w-4" />
          Take 1
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onClick={() => onShowQR(item)}>
        <QrCode className="mr-2 h-4 w-4" />
        QR Code
      </DropdownMenuItem>
      {canCreate && (
        <DropdownMenuItem onClick={() => onEdit(item)}>
          <Pencil className="mr-2 h-4 w-4" />
          Edit
        </DropdownMenuItem>
      )}
      {canCreate && onManageAlternateGroups && (
        <DropdownMenuItem onClick={() => onManageAlternateGroups(item.id)}>
          <Layers className="mr-2 h-4 w-4" />
          Manage Alternate Groups
        </DropdownMenuItem>
      )}
    </>
  );
}
