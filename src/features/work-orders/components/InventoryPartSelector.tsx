import type { PickSource } from '@/features/inventory/receiving/model';
import { usePickSources, useSourcePick, SourcePicker } from '@/features/inventory/receiving/SourcePicker';
import { available, inventoryLocation, inventorySearch, searchMatch } from '@/features/inventory/utils/inventorySearch';
import React, { useState, useMemo } from 'react';
import { Search, Package, AlertTriangle, RefreshCw, ArrowUpDown, Plus } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { usePricing } from '../commercial/api';
import { money, sellingPrice } from '../commercial/pricing';
import { useIsMobile } from '@/hooks/use-mobile';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useWorkOrderPartPickerItems } from '@/features/inventory/hooks/useInventory';

type SortOption = 'default' | 'name-asc' | 'name-desc' | 'price-asc' | 'price-desc';

interface InventoryPartSelectorProps {
  hidePrices?: boolean;
  open: boolean;
  onClose: () => void;
  onAddCustom?: () => void;
  equipmentIds: string[];
  onSelect: (itemId: string, quantity: number, unitCost: number, substitution?: string, sources?: PickSource[]) => void;
}

export const InventoryPartSelector: React.FC<InventoryPartSelectorProps> = ({
  open,
  onClose,
  onAddCustom,
  equipmentIds,
  hidePrices = false,
  onSelect
}) => {
  const { currentOrganization } = useOrganization();
  const isMobile = useIsMobile();
  const titleRef = React.useRef<HTMLHeadingElement>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [quantityDraft, setQuantity] = useState('1');
  const [sortBy, setSortBy] = useState<SortOption>('default');

  const { items: compatibleItems, isLoading, isOfflineFallback, isError } = useWorkOrderPartPickerItems(
    currentOrganization?.id,
    equipmentIds
  );

  const filteredAndSortedItems = useMemo(() => {
    let items = compatibleItems;
    
    // Filter by search term
    if (searchTerm.trim()) {
      items = items.filter(inventorySearch(searchTerm));
    }
    
    // Apply user sort (if not default, override RPC order)
    if (sortBy !== 'default') {
      items = [...items].sort((a, b) => {
        switch (sortBy) {
          case 'name-asc':
            return a.name.localeCompare(b.name);
          case 'name-desc':
            return b.name.localeCompare(a.name);
          case 'price-asc': {
            const priceA = a.default_unit_cost ?? Infinity;
            const priceB = b.default_unit_cost ?? Infinity;
            return Number(priceA) - Number(priceB);
          }
          case 'price-desc': {
            const priceA = a.default_unit_cost ?? 0;
            const priceB = b.default_unit_cost ?? 0;
            return Number(priceB) - Number(priceA);
          }
          default:
            return 0;
        }
      });
    }
    
    return items;
  }, [compatibleItems, searchTerm, sortBy]);

  const selectedItem = selectedItemId
    ? filteredAndSortedItems.find(item => item.id === selectedItemId)
    : null;

  const pricing = usePricing(hidePrices ? undefined : currentOrganization?.id);
  const { cents, bps } = sellingPrice(Math.round(Number(selectedItem?.default_unit_cost ?? 0) * 100), pricing.data ?? []);
  const offline = isOfflineFallback || pricing.isPaused;
  const waitingForPrice = !hidePrices && !offline && (pricing.isFetching || !pricing.data || pricing.isError);
  const checkBins = selectedItem?.shopBins !== undefined;
  const stock = usePickSources(currentOrganization?.id, checkBins ? selectedItem?.id : undefined, true);
  const pick = useSourcePick(stock.data);
  const tracked = !!stock.data?.unit;
  const quantity = tracked ? pick.total : Number(quantityDraft);
  const needsBins = checkBins && !stock.data && (!offline || Object.keys(selectedItem?.shopBins ?? {}).length > 0);
  const match = selectedItem ? searchMatch(selectedItem, searchTerm) : null;
  const replacement = match?.alternate;
  const canAdd = !!selectedItem && !needsBins && !(tracked && pick.invalid) &&
    !match?.partial && (!replacement || replacement.verified) &&
    Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= available(selectedItem);
  const handleSelect = () => {
    if (!canAdd || waitingForPrice) return;
    const price = hidePrices ? 0 : cents / 100;
    const substitution = replacement ? `Requested ${searchTerm.trim()} · issued ${selectedItem.sku || selectedItem.id} · ${replacement.group}` : undefined;
    onSelect(selectedItem.id, quantity, price, substitution, tracked ? pick.lines : undefined);
    // Reset state
    setSelectedItemId(null);
    setQuantity('1');
    setSearchTerm('');
    onClose();
  };

  const handleCancel = () => {
    setSelectedItemId(null);
    setQuantity('1');
    setSearchTerm('');
    setSortBy('default');
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={handleCancel}>
      <DialogContent
        size="lg"
        className="flex max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] flex-col gap-0 overflow-hidden rounded-lg p-0"
        onOpenAutoFocus={(event) => {
          // Keep the phone keyboard closed until the technician taps Search.
          if (isMobile && titleRef.current) {
            event.preventDefault();
            titleRef.current.focus();
          }
        }}
      >
        <DialogHeader className="px-4 pb-2 pt-5 pr-10 text-left sm:px-6 sm:pr-12">
          <DialogTitle ref={titleRef} tabIndex={-1} className="outline-none">Add Part from Inventory</DialogTitle>
          <DialogDescription>
            {isOfflineFallback
              ? 'Offline. Showing all saved inventory. Check the part number before adding it.'
              : 'Choose a part that fits the equipment on this work order.'}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 space-y-3 overflow-y-auto overscroll-contain px-4 pb-4 pt-1 sm:px-6">
          {/* Search and Sort Controls */}
          <div className="space-y-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground h-4 w-4" />
              <Input
                aria-label="Search inventory parts"
                placeholder={isMobile ? 'Name, SKU, or external ID' : 'Search by name, SKU, or external ID...'}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9"
              />
            </div>
            
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <ArrowUpDown className="hidden h-4 w-4 text-muted-foreground sm:block" aria-hidden />
                <Select value={sortBy} onValueChange={(value: SortOption) => setSortBy(value)}>
                  <SelectTrigger aria-label="Sort parts" className="min-w-0 max-w-full sm:w-64">
                    <SelectValue placeholder="Sort by..." />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="default">Alternates, then price</SelectItem>
                    <SelectItem value="name-asc">Name: A → Z</SelectItem>
                    <SelectItem value="name-desc">Name: Z → A</SelectItem>
                    {!hidePrices && <SelectItem value="price-asc">Price: Low → High</SelectItem>}
                    {!hidePrices && <SelectItem value="price-desc">Price: High → Low</SelectItem>}
                  </SelectContent>
                </Select>
              </div>
              
              <p className="shrink-0 text-sm text-muted-foreground" role="status">
                {isLoading ? 'Loading…' : `${filteredAndSortedItems.length} ${filteredAndSortedItems.length === 1 ? 'part' : 'parts'}`}
              </p>
            </div>
          </div>

          {/* Items List */}
          {isLoading ? (
            <div className="space-y-2">
              {[...Array(3)].map((_, i) => (
                <Card key={i} className="animate-pulse">
                  <CardContent standalone>
                    <div className="h-4 bg-muted rounded w-3/4 mb-2" />
                    <div className="h-3 bg-muted rounded w-1/2" />
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : isError ? (
            <p role="alert" className="py-6 text-center text-sm text-muted-foreground">
              Couldn't load compatible parts. Check your connection and try again.
            </p>
          ) : filteredAndSortedItems.length === 0 ? (
            <div className="py-6 text-center">
              <Package className="mx-auto mb-3 h-9 w-9 text-muted-foreground" aria-hidden />
              <p className="font-medium">
                {searchTerm.trim() ? 'No parts match your search.' : isOfflineFallback ? 'No saved parts' : 'No compatible parts'}
              </p>
              {onAddCustom && <p className="mt-1 text-sm text-muted-foreground">You can still add a custom item.</p>}
            </div>
          ) : (
            <div className="space-y-2" role="radiogroup" aria-label={isOfflineFallback ? 'Saved parts' : 'Compatible parts'}>
              {filteredAndSortedItems.map(item => {
                const hint = searchMatch(item, searchTerm);
                const blocked = available(item) < 1 || hint.partial || hint.alternate?.verified === false;
                return (
                  <label
                    key={item.id}
                    className={`flex items-center gap-3 rounded-lg border p-3 transition-colors focus-within:ring-2 focus-within:ring-ring ${
                      selectedItemId === item.id ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50'
                    } ${!blocked ? 'cursor-pointer' : 'cursor-not-allowed'}`}
                  >
                    <input
                      type="radio"
                      name="work-order-part"
                      className="h-4 w-4 shrink-0 accent-primary"
                      value={item.id}
                      checked={selectedItemId === item.id}
                      disabled={blocked}
                      onChange={() => {
                        pick.clear();
                        setSelectedItemId(item.id);
                        setQuantity('1');
                      }}
                    />
                    <span className="min-w-0 flex-1 break-words">
                      <span className="block font-medium">{item.name}</span>
                      <span className="block text-sm text-muted-foreground">
                        {[item.sku, item.external_id, inventoryLocation(item, false)].filter(Boolean).join(', ')}
                      </span>
                      {hint.alternate && (
                        <span className="block text-sm">{hint.label}</span>
                      )}
                      {item.hasAlternates && (
                        <Badge variant="outline" className="mr-1 mt-1 text-xs text-info">
                          <RefreshCw className="mr-1 h-3 w-3" aria-hidden />Alternates
                        </Badge>
                      )}
                      {item.isLowStock && item.quantity_on_hand > 0 && (
                        <Badge variant="destructive" className="mt-1 text-xs">
                          <AlertTriangle className="mr-1 h-3 w-3" aria-hidden />Low stock
                        </Badge>
                      )}
                    </span>
                    <span className="shrink-0 text-right text-sm tabular-nums">
                      <span className="block font-medium">{item.quantity_on_hand > 0 ? `${available(item)} available · ${item.quantity_on_hand} on hand` : 'Out of stock'}</span>
                      {!hidePrices && item.default_unit_cost != null && (
                        <span className="text-muted-foreground">${Number(item.default_unit_cost).toFixed(2)}/unit</span>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        <div className="max-h-[60dvh] shrink-0 space-y-3 overflow-y-auto border-t bg-background p-4 sm:px-6">
          {selectedItem && (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-medium">{selectedItem.name}</p>
                {!hidePrices && canAdd && selectedItem.default_unit_cost != null && (
                  <p className="text-sm text-muted-foreground">
                    Charge {money(quantity * cents)}{bps > 0 && ' · ' + (bps / 100) + '% markup'}
                  </p>
                )}
              </div>
              {!tracked && !needsBins && (
                <>
                  <Label htmlFor="part-quantity" className="ml-auto">Quantity</Label>
                  <Input
                    id="part-quantity"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={available(selectedItem)}
                    aria-invalid={!canAdd}
                    value={quantityDraft}
                    onChange={event => setQuantity(event.target.value)}
                    className="w-20 shrink-0"
                  />
                </>
              )}
            </div>
          )}
          {selectedItem && needsBins && (
            <p role="status">
              {offline ? 'Connect to check this part’s bin and lot.' : stock.isError ? (
                <Button type="button" onClick={() => void stock.refetch()}>Retry loading bins</Button>
              ) : 'Checking bins…'}
            </p>
          )}
          {selectedItem && tracked && <SourcePicker pick={pick} quick />}
          {!hidePrices && selectedItem && offline && (
            <p role="status" className="text-sm text-muted-foreground">
              {pricing.data ? 'Using saved pricing. Check the charge when online.' : 'Offline without saved pricing. This will charge the part at cost. Check the price after sync.'}
            </p>
          )}
          {!hidePrices && selectedItem && !offline && pricing.isError && (
            <Button type="button" variant="outline" onClick={() => void pricing.refetch()}>Retry part pricing</Button>
          )}
          {selectedItem && !tracked && !needsBins && !canAdd && (
            <p role="alert" className="text-sm text-destructive">
              Enter a whole quantity from 1 to {available(selectedItem)}.
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {onAddCustom && (
              <Button type="button" variant="outline" onClick={onAddCustom} className="mr-auto min-h-11 border-primary/60 px-3 sm:px-4">
                <Plus aria-hidden /> Add custom item
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={handleCancel} className="min-h-11 px-2 sm:px-4">Cancel</Button>
            <Button type="button" className="w-full sm:w-auto" onClick={handleSelect} disabled={!canAdd || waitingForPrice}>
              Add to Work Order
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
