import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { InventoryQuickFilterKey } from '@/features/inventory/types/inventory';
import { QUICK_FILTER_LABELS } from '@/features/inventory/utils/inventoryQuickFilters';
import { cn } from '@/lib/utils';

type InventoryQuickFilterChipsProps = {
  activeQuickFilters: InventoryQuickFilterKey[];
  counts: Partial<Record<InventoryQuickFilterKey, number>>;
  onToggle: (filter: InventoryQuickFilterKey) => void;
  onClear: () => void;
  className?: string;
  activeOnly?: boolean;
};

const QUICK_FILTERS: InventoryQuickFilterKey[] = [
  'low-stock',
  'out-of-stock',
  'negative-stock',
  'reorder-needed',
  'has-alternates',
  'missing-data',
  'recently-adjusted',
];

export function InventoryQuickFilterChips({
  activeQuickFilters,
  counts,
  onToggle,
  onClear,
  className,
  activeOnly,
}: InventoryQuickFilterChipsProps) {
  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      <span className="sr-only">Quick filters</span>
      {(activeOnly ? activeQuickFilters : QUICK_FILTERS).map((filter) => {
        const active = activeQuickFilters.includes(filter);
        const count = counts[filter];
        return (
          <Button
            key={filter}
            type="button"
            onClick={() => onToggle(filter)}
            variant={active ? 'secondary' : 'ghost'}
            size="sm"
            className="min-h-10 border border-transparent px-2 sm:min-h-0 aria-pressed:border-primary aria-pressed:bg-primary/10"
            aria-pressed={active}
            aria-label={`${QUICK_FILTER_LABELS[filter]}${count != null ? `, ${count} items` : ''}`}
          >
            {QUICK_FILTER_LABELS[filter]}
            {count != null && count > 0 ? ` (${count})` : ''}
          </Button>
        );
      })}
      {activeQuickFilters.length > 0 && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="px-2 text-muted-foreground"
          onClick={onClear}
        >
          <X className="mr-1 h-3 w-3" aria-hidden />
          Clear quick filters
        </Button>
      )}
    </div>
  );
}
