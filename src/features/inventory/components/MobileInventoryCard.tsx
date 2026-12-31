import { getStockHealthPresentation } from '../utils/stockHealth';
import { inventoryLocation, searchMatch } from '../utils/inventorySearch';
import React from 'react';
import {
  MoreVertical,
  MapPin,
  Layers,
  QrCode,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  InventoryItemActionsMenu,
  type InventoryItemActionHandlers,
} from '@/features/inventory/components/InventoryItemActionsMenu';
import { InventoryStockBar } from '@/features/inventory/components/InventoryStockBar';
import type { InventoryItem } from '@/features/inventory/types/inventory';
import { cn } from '@/lib/utils';

/** Quantity display: out of stock vs low-but-available vs healthy. */
function getQuantityClassName(item: InventoryItem): string {
  const isLowStock = item.isLowStock ?? item.quantity_on_hand <= item.low_stock_threshold;
  if (item.quantity_on_hand <= 0) {
    return 'text-destructive';
  }
  if (isLowStock) {
    return 'text-warning';
  }
  return 'text-foreground';
}

export interface MobileInventoryCardProps extends InventoryItemActionHandlers {
  item: InventoryItem;
  groupCount?: number;
  search?: string;
}

const MobileInventoryCard: React.FC<MobileInventoryCardProps> = ({
  item,
  canCreate,
  adjustPending,
  onViewDetails,
  onQuickAdjust,
  onShowQR,
  onEdit,
  onManageAlternateGroups,
  groupCount = 0,
  search,
}) => {
  const match = searchMatch(item, search);
  const limited = item.availableUnits != null && item.availableUnits !== item.quantity_on_hand;
  const handleQRClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onShowQR(item);
  };

  return (
    <Card
      className={cn(
        'relative cursor-pointer border-border/60 bg-card shadow-sm',
        'transition-colors duration-100',
        'hover:bg-muted/40 active:bg-muted/65 dark:active:bg-primary/12',
        'motion-reduce:transition-none'
      )}
      role="presentation"
      onClick={() => onViewDetails(item.id)}
    >
      {/* Keep keyboard activation native and separate from the QR and menu buttons. */}
      <button
        type="button"
        className="absolute inset-0 z-10 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        aria-label={`Open inventory item ${item.name}`}
      />
      <CardContent className="px-3 py-3">
        <div className="grid min-w-0 grid-cols-[1fr_auto] gap-x-2.5 gap-y-1">
          <div className="col-start-1 row-start-1 min-w-0">
            <h3 className="line-clamp-2 text-base font-semibold leading-snug text-foreground">
              {item.name}
            </h3>
            {(match.direct || match.alternate) && <p className="text-xs font-medium">{match.label}</p>}
          </div>

          <div className="col-start-2 row-start-1">
            <Button
              variant="ghost"
              size="icon"
              className="relative z-20 h-12 w-12 shrink-0 -mr-1 text-muted-foreground hover:text-foreground"
              onClick={handleQRClick}
              aria-label={`Show QR code for ${item.name}`}
            >
              <QrCode className="h-4 w-4" aria-hidden />
            </Button>
          </div>

          <div className="col-start-1 col-span-2 row-start-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs leading-snug text-muted-foreground">
            <span className="shrink-0 text-muted-foreground">SKU: {item.sku || '—'}</span>
            {inventoryLocation(item) ? (
              <span className="inline-flex min-w-0 items-center gap-1" title={`Location name: ${inventoryLocation(item)}`}>
                <MapPin className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden />
                <span className="break-words">{inventoryLocation(item)}</span>
              </span>
            ) : null}
            {groupCount > 0 && (
              <span className="inline-flex items-center gap-1">
                <Layers className="h-3 w-3 shrink-0 opacity-80" aria-hidden />
                {groupCount} group{groupCount > 1 ? 's' : ''}
              </span>
            )}
          </div>

          <div className="col-start-1 row-start-3 min-w-0 space-y-1.5 pt-0.5">
            <div className="flex items-baseline gap-1.5 tabular-nums">
              <span
                className={cn(
                  'text-2xl font-bold leading-none tracking-tight',
                  getQuantityClassName(item)
                )}
              >
                {limited ? item.availableUnits : item.quantity_on_hand}
              </span>
              <span className="pb-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                {limited ? 'available' : 'on hand'}
              </span>
            </div>
            {!limited && (item.quantity_on_hand <= 0 || (item.isLowStock ?? item.quantity_on_hand <= item.low_stock_threshold)) && (
              <p className={cn('text-xs font-medium', getQuantityClassName(item))}>
                {getStockHealthPresentation(item).label}
              </p>
            )}
            {limited && (
              <p className="text-xs text-muted-foreground">
                {item.quantity_on_hand} on hand
                {item.availableUnits === 0 && ' · ' + getStockHealthPresentation(item).label}
              </p>
            )}
            <InventoryStockBar
              quantityOnHand={item.availableUnits ?? item.quantity_on_hand}
              lowStockThreshold={item.low_stock_threshold}
            />
          </div>

          <div className="col-start-2 row-start-3 self-end">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="relative z-20 h-12 w-12 shrink-0 text-muted-foreground hover:text-foreground"
                  aria-label={`More actions for ${item.name}`}
                  onClick={(e) => e.stopPropagation()}
                >
                  <MoreVertical className="h-4 w-4" aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64 max-w-[calc(100vw-1rem)] [&_[role=menuitem]]:min-h-11" onClick={(e) => e.stopPropagation()}>
                <DropdownMenuLabel className="break-words">
                  <strong className="block">{item.name}</strong>
                  <span className="font-normal text-muted-foreground">
                    {item.sku && 'SKU ' + item.sku + ' · '}{item.quantity_on_hand} on hand
                    {limited && ' · ' + item.availableUnits + ' available'}
                  </span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <InventoryItemActionsMenu
                  item={item}
                  canCreate={canCreate}
                  adjustPending={adjustPending}
                  onViewDetails={onViewDetails}
                  onQuickAdjust={onQuickAdjust}
                  onShowQR={onShowQR}
                  onEdit={onEdit}
                  onManageAlternateGroups={onManageAlternateGroups}
                />
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </CardContent>
    </Card>
  );
};

export default MobileInventoryCard;
