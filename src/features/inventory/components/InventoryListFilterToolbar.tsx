import InventoryToolbar from '@/features/inventory/components/InventoryToolbar';
import MobileInventoryToolbar from '@/features/inventory/components/MobileInventoryToolbar';
import type { InventoryFilters, InventoryItem, InventoryTableDensity } from '@/features/inventory/types/inventory';

type InventoryListFilterToolbarProps = {
  isMobile: boolean;
  filters: InventoryFilters;
  uniqueLocations: string[];
  activeFilterCount: number;
  canExport: boolean;
  items: InventoryItem[];
  scope?: import('../utils/inventoryScope').DownloadScope;
  selectedItems?: InventoryItem[];
  toolbarControls?: React.ReactNode;
  density?: InventoryTableDensity;
  onDensityChange?: (density: InventoryTableDensity) => void;
  healthSummary?: React.ReactNode;
  quickFilterChips?: React.ReactNode;
  onFilterChange: (patch: Partial<InventoryFilters>) => void;
  onClearFilters: () => void;
};

export function InventoryListFilterToolbar({
  isMobile,
  filters,
  uniqueLocations,
  activeFilterCount,
  scope,
  canExport,
  items,
  selectedItems,
  toolbarControls,
  density,
  onDensityChange,
  healthSummary,
  quickFilterChips,
  onFilterChange,
  onClearFilters,
}: InventoryListFilterToolbarProps) {
  if (isMobile) {
    return (
      <MobileInventoryToolbar
        activeFilterCount={activeFilterCount}
        filters={filters}
        onFilterChange={onFilterChange}
        onClearFilters={onClearFilters}
        uniqueLocations={uniqueLocations}
        quickFilterChips={quickFilterChips}
      />
    );
  }

  return (
    <InventoryToolbar
      filters={filters}
      uniqueLocations={uniqueLocations}
      onFilterChange={onFilterChange}
      onClearFilters={onClearFilters}
      canExport={canExport}
      items={items}
      scope={scope} selectedItems={selectedItems}
      toolbarControls={toolbarControls}
      density={density}
      onDensityChange={onDensityChange}
      healthSummary={healthSummary}
      quickFilterChips={quickFilterChips}
    />
  );
}
