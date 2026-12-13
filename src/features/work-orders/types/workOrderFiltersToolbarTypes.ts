import type { ReactNode } from 'react';
import type { WorkOrderFilters as FiltersType } from '@/features/work-orders/types/workOrder';
import type { QuickFilterPreset, SortField, SortDirection } from '@/features/work-orders/hooks/useWorkOrderFilters';

export type WorkOrderFiltersToolbarProps = {
  filters: FiltersType;
  activeFilterCount: number;
  activePresets: Set<QuickFilterPreset>;
  showMobileFilters: boolean;
  onShowMobileFiltersChange: (show: boolean) => void;
  onFilterChange: (key: keyof FiltersType, value: string) => void;
  onSearchSubmit?: () => void;
  isSearchUpdating?: boolean;
  onClearFilters: () => void;
  onQuickFilter: (preset: QuickFilterPreset) => void;
  sortField: SortField;
  sortDirection: SortDirection;
  onSortChange: (field: SortField, direction: SortDirection) => void;
  hideDueDateFilter?: boolean;
  showSearchAndSort?: boolean;
  rangeToggle?: ReactNode;
  viewToggle?: ReactNode;
};
