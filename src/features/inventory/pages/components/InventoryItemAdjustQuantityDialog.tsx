import { usePickSources } from '../../receiving/SourcePicker';
import { StockAdjustment } from '../../receiving/StockAdjustment';
import { ReceiptMatches, useReceiptMatches } from '../../receiving/ReceiptMatches';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/ui/drawer';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Minus, Plus } from 'lucide-react';
import { useMountFocus } from '@/components/a11y/keyboard';
import { cn } from '@/lib/utils';

type InventoryItemAdjustQuantityDialogProps = {
  isMobile: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentQuantity: number;
  itemName: string;
  sku?: string | null;
  org?: string;
  itemId?: string;
  initial?: 'found' | 'pick';
  showAddInput: boolean;
  showSubtractInput: boolean;
  adjustmentAmount: string;
  adjustReason: string;
  isPending: boolean;
  outlineSecondaryClass: string;
  onAdjustmentAmountChange: (value: string) => void;
  onAdjustReasonChange: (value: string) => void;
  onQuickAdd: () => void;
  onQuickTake: () => void;
  onShowAddMore: () => void;
  onShowTakeMore: () => void;
  onCancelInput: () => void;
  onSubmitMore: () => void;
};

export function InventoryItemAdjustQuantityDialog({
  isMobile,
  open,
  onOpenChange,
  currentQuantity,
  itemName,
  sku,
  org,
  itemId,
  initial,
  showAddInput,
  showSubtractInput,
  adjustmentAmount,
  adjustReason,
  isPending,
  outlineSecondaryClass,
  onAdjustmentAmountChange,
  onAdjustReasonChange,
  onQuickAdd,
  onQuickTake,
  onShowAddMore,
  onShowTakeMore,
  onCancelInput,
  onSubmitMore,
}: InventoryItemAdjustQuantityDialogProps) {
  const addInputRef = useMountFocus<HTMLInputElement>(showAddInput);
  const subtractInputRef = useMountFocus<HTMLInputElement>(showSubtractInput);

  const lots = useReceiptMatches(open ? org : undefined, '', itemId);
  const stock = usePickSources(open ? org : undefined, itemId);
  const blocked = lots.data?.some((lot) => lot.restricted);
  const checking = !!org && !!itemId && (lots.isFetching || !lots.data);
  const addDisabled = blocked || checking || isPending;
  const amount = Number(adjustmentAmount);
  const invalidAmount = !Number.isSafeInteger(amount) || amount <= 0;
  const taken = showSubtractInput ? amount : 1;
  const balance = currentQuantity - taken;
  const content = (
    <div
      className={cn(
        'space-y-6',
        isMobile
          ? 'max-h-[min(85dvh,calc(100dvh-8rem))] overflow-y-auto overscroll-contain px-4 pb-2 [-webkit-overflow-scrolling:touch]'
          : 'max-h-[calc(100dvh-11rem)] overflow-y-auto overscroll-contain pr-1 pb-safe-bottom'
      )}
    >
      <div className="text-center">
        <p className="text-sm text-muted-foreground mb-2">Current quantity</p>
        <p className="text-4xl font-bold">{currentQuantity}</p>
      </div>

      <ReceiptMatches result={lots} />
      {org && itemId && (stock.isError || !stock.data || (stock.isFetching && !stock.data.unit)) ? (
        stock.isError ? (
          <div className="space-y-3">
            <p role="alert">Unable to check the bins.</p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
              <Button onClick={() => void stock.refetch()}>Retry</Button>
            </div>
          </div>
        ) : (
          <p>Checking bins…</p>
        )
      ) : stock.data?.unit && org && itemId ? (
        <StockAdjustment
          key={itemId}
          org={org}
          item={itemId}
          initial={initial}
          data={stock.data}
          close={() => onOpenChange(false)}
        />
      ) : (
        <>
          {blocked && (
            <p role="alert">
              Review held, reserved or unplaced stock in Receiving. For separate stock,{' '}
              <a href="/dashboard/inventory/receiving?new=1" className="underline">
                document a new delivery
              </a>
              .
            </p>
          )}
          {!showSubtractInput && (
            <div className="space-y-2">
              <Label htmlFor="add-amount" className="text-sm font-medium">Add to inventory</Label>
              {showAddInput ? (
                <div className="space-y-3">
                  <Input
                    id="add-amount"
                    ref={addInputRef}
                    type="number"
                    inputMode="numeric"
                    min="1"
                    aria-invalid={invalidAmount}
                    value={adjustmentAmount}
                    onChange={(e) => onAdjustmentAmountChange(e.target.value)}
                    placeholder="Enter amount to add"
                  />
                  <div className="flex gap-2">
                    <Button variant="outline" onClick={onCancelInput} className="flex-1">
                      Cancel
                    </Button>
                    <Button onClick={onSubmitMore} disabled={addDisabled || invalidAmount} className="flex-1">
                      {isPending ? 'Adding...' : 'Add'}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex gap-2">
                  <Button onClick={onQuickAdd} disabled={addDisabled} className="flex-1">
                    <Plus className="h-4 w-4 mr-2" />
                    Add 1
                  </Button>
                  <Button
                    variant="outline"
                    onClick={onShowAddMore}
                    disabled={addDisabled}
                    className={cn('flex-1', outlineSecondaryClass)}
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    Add More
                  </Button>
                </div>
              )}
            </div>
          )}

          {!showAddInput && (
            <div className="space-y-2">
              <Label htmlFor="take-amount" className="text-sm font-medium">Take from inventory</Label>
              {(!showSubtractInput || !invalidAmount) && balance < 0 && (
                <p id="negative-balance" role="status" className="rounded-md border border-warning/60 bg-warning/10 p-2 text-sm">
                  Taking {taken.toLocaleString()} will leave a negative stock balance of <strong>{balance.toLocaleString()}</strong>.
                </p>
              )}
              {showSubtractInput ? (
                <div className="space-y-3">
                  <Input
                    id="take-amount"
                    aria-describedby={!invalidAmount && balance < 0 ? 'negative-balance' : undefined}
                    ref={subtractInputRef}
                    type="number"
                    inputMode="numeric"
                    min="1"
                    aria-invalid={invalidAmount}
                    value={adjustmentAmount}
                    onChange={(e) => onAdjustmentAmountChange(e.target.value)}
                    placeholder="Enter amount to take"
                  />
                  <div className="flex gap-2">
                    <Button variant="outline" onClick={onCancelInput} className="flex-1">
                      Cancel
                    </Button>
                    <Button onClick={onSubmitMore} disabled={invalidAmount || isPending}
                      variant={balance < 0 ? 'destructive' : 'default'} className="flex-1">
                      {isPending ? 'Taking...' : 'Take'}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex gap-2">
                  <Button onClick={onQuickTake} aria-describedby={balance < 0 ? 'negative-balance' : undefined} disabled={isPending} variant="destructive" className="flex-1">
                    <Minus className="h-4 w-4 mr-2" />
                    Take 1
                  </Button>
                  <Button
                    variant="outline"
                    onClick={onShowTakeMore}
                    className={cn('flex-1', outlineSecondaryClass)}
                  >
                    <Minus className="h-4 w-4 mr-2" />
                    Take More
                  </Button>
                </div>
              )}
            </div>
          )}

          <div>
            <Label htmlFor="adjust-reason" className="text-sm font-medium">
              Reason <span className="text-muted-foreground font-normal">(optional)</span>
            </Label>
            <Textarea
              id="adjust-reason"
              value={adjustReason}
              onChange={(e) => onAdjustReasonChange(e.target.value)}
              placeholder="Reason for adjustment..."
              rows={3}
              className="mt-1"
            />
          </div>

          {!showAddInput &&
            !showSubtractInput &&
            (isMobile ? (
              <Button
                variant="outline"
                className="w-full min-h-11 border-border/80 bg-transparent"
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
            ) : (
              <div className="flex justify-end">
                <Button variant="outline" onClick={() => onOpenChange(false)}>
                  Cancel
                </Button>
              </div>
            ))}
        </>
      )}
    </div>
  );

  if (isMobile) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent className="max-h-[92dvh] pb-safe-bottom">
          <DrawerHeader className="text-left">
            <DrawerTitle>Adjust Quantity</DrawerTitle>
            <DrawerDescription className="break-words">
              {itemName}{sku && ` · SKU ${sku}`}
            </DrawerDescription>
          </DrawerHeader>
          {content}
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Adjust Quantity</DialogTitle>
          <DialogDescription className="break-words">
            {itemName}{sku && ` · SKU ${sku}`}
          </DialogDescription>
        </DialogHeader>
        {content}
      </DialogContent>
    </Dialog>
  );
}
