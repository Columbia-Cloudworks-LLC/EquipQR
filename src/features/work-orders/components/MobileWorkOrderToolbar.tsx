import React from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { WorkOrderSearchInput } from './WorkOrderSearchInput';
import { Badge } from '@/components/ui/badge';
import {
  Sheet,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { MobileListPersonalizationSheet } from '@/components/common/MobileListPersonalizationSheet';
import { MobileToolbarSheetContent } from '@/components/common/MobileToolbarSheetContent';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { MobileListSortSection } from '@/components/common/MobileListSortSection';
import { MobileFilterSheetTrigger } from '@/components/common/MobileFilterSheetTrigger';
import { MobileQuickFilterChips } from '@/components/common/MobileQuickFilterChips';
import type { SortField, SortDirection } from '@/features/work-orders/hooks/useWorkOrderFilters';
import type { WorkOrderFiltersToolbarProps } from '@/features/work-orders/types/workOrderFiltersToolbarTypes';
import {
  WORK_ORDER_QUICK_FILTER_PRESETS,
  WORK_ORDER_SORT_FIELD_OPTIONS,
  getWorkOrderSortFieldDefaultOrder,
} from '@/features/work-orders/constants/workOrderSortOptions';
import {
  WorkOrderStatusFilterSelect,
  WorkOrderPriorityFilterSelect,
  WorkOrderDueDateFilterSelect,
  WorkOrderInvoiceFilterSelect,
} from '@/features/work-orders/components/WorkOrderFilterSelectFields';
import { formatInvoiceFilterLabel } from '@/features/work-orders/utils/invoiceFilterLabels';

const DEFAULT_SORT_FIELD: SortField = 'created';
const DEFAULT_SORT_DIRECTION: SortDirection = 'desc';

const MobileWorkOrderToolbar: React.FC<WorkOrderFiltersToolbarProps> = ({
  filters,
  activeFilterCount,
  activePresets,
  showMobileFilters,
  onShowMobileFiltersChange,
  onFilterChange,
  onSearchSubmit,
  isSearchUpdating,
  onClearFilters,
  onQuickFilter,
  sortField,
  sortDirection,
  onSortChange,
  hideDueDateFilter = false,
}) => {
  const mobileStatusFilterId = 'work-order-status-filter-mobile';
  const mobileAssigneeFilterId = 'work-order-assignee-filter-mobile';
  const mobilePriorityFilterId = 'work-order-priority-filter-mobile';
  const mobileDueDateFilterId = 'work-order-due-date-filter-mobile';
  const mobileInvoiceFilterId = 'work-order-invoice-filter-mobile';

  const [isPersonalizationOpen, setIsPersonalizationOpen] = React.useState(false);

  const hasNonDefaultSort =
    sortField !== DEFAULT_SORT_FIELD || sortDirection !== DEFAULT_SORT_DIRECTION;

  const handleFilterSheetOpenChange = (open: boolean) => {
    onShowMobileFiltersChange(open);
  };

  const handleSortFieldChange = (field: string) => {
    if (sortField === field) {
      onSortChange(field as SortField, sortDirection === 'asc' ? 'desc' : 'asc');
      return;
    }
    onSortChange(field as SortField, getWorkOrderSortFieldDefaultOrder(field));
  };

  const toggleSortOrder = () => {
    onSortChange(sortField, sortDirection === 'asc' ? 'desc' : 'asc');
  };

  return (
    <div className="space-y-2.5">
      {/* Search + Personalization + Filters */}
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <WorkOrderSearchInput
            mobile
            value={filters.searchQuery}
            onChange={(value) => onFilterChange('searchQuery', value)}
            onSubmit={onSearchSubmit}
            updating={isSearchUpdating}
          />
        </div>

        <MobileListPersonalizationSheet
          open={isPersonalizationOpen}
          onOpenChange={setIsPersonalizationOpen}
          hasNonDefaultSort={hasNonDefaultSort}
          description="Change how work orders are sorted on this device."
        >
          <MobileListSortSection
            sortField={sortField}
            sortOrder={sortDirection}
            options={WORK_ORDER_SORT_FIELD_OPTIONS}
            onFieldChange={handleSortFieldChange}
            onOrderToggle={toggleSortOrder}
            fieldSelectAriaLabel="Sort work orders by field"
          />
        </MobileListPersonalizationSheet>

        <Sheet open={showMobileFilters} onOpenChange={handleFilterSheetOpenChange}>
          <MobileFilterSheetTrigger activeFilterCount={activeFilterCount} />
          <MobileToolbarSheetContent>
            <SheetHeader className="pb-2 text-left">
              <SheetTitle>Filter work orders</SheetTitle>
              <SheetDescription>
                Filter by status, assignee, priority{hideDueDateFilter ? '' : ', due date'}, or invoice.
                Close filters, tap the workspace name at the top, then choose a team under Team filter.
              </SheetDescription>
            </SheetHeader>
            <div className="space-y-6 pb-8 pt-2">
              <MobileQuickFilterChips
                presets={WORK_ORDER_QUICK_FILTER_PRESETS.filter(preset => !hideDueDateFilter || preset.value !== 'overdue')}
                isActive={(value) => activePresets.has(value)}
                onSelect={onQuickFilter}
              />

              <div className="space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Filters
                </p>

                <div>
                  <label htmlFor={mobileStatusFilterId} className="mb-2 block text-sm font-medium">
                    Status
                  </label>
                  <WorkOrderStatusFilterSelect
                    value={filters.statusFilter}
                    onValueChange={(value) => onFilterChange('statusFilter', value)}
                    triggerId={mobileStatusFilterId}
                    placeholder="All statuses"
                    allLabel="All statuses"
                  />
                </div>

                <div>
                  <label htmlFor={mobileAssigneeFilterId} className="mb-2 block text-sm font-medium">
                    Assignee
                  </label>
                  <Select
                    value={filters.assigneeFilter}
                    onValueChange={(value) => onFilterChange('assigneeFilter', value)}
                  >
                    <SelectTrigger id={mobileAssigneeFilterId} className="h-11">
                      <SelectValue placeholder="All Assignees" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Assignees</SelectItem>
                      <SelectItem value="mine">My Work Orders</SelectItem>
                      <SelectItem value="unassigned">Unassigned</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <label htmlFor={mobilePriorityFilterId} className="mb-2 block text-sm font-medium">
                    Priority
                  </label>
                  <WorkOrderPriorityFilterSelect
                    value={filters.priorityFilter}
                    onValueChange={(value) => onFilterChange('priorityFilter', value)}
                    triggerId={mobilePriorityFilterId}
                  />
                </div>

                {!hideDueDateFilter && (
                  <div>
                    <label htmlFor={mobileDueDateFilterId} className="mb-2 block text-sm font-medium">
                      Due Date
                    </label>
                    <WorkOrderDueDateFilterSelect
                      value={filters.dueDateFilter}
                      onValueChange={(value) => onFilterChange('dueDateFilter', value)}
                      triggerId={mobileDueDateFilterId}
                    />
                  </div>
                )}

                <div>
                  <label htmlFor={mobileInvoiceFilterId} className="mb-2 block text-sm font-medium">
                    Invoice
                  </label>
                  <WorkOrderInvoiceFilterSelect
                    value={filters.invoiceFilter}
                    onValueChange={(value) => onFilterChange('invoiceFilter', value)}
                    triggerId={mobileInvoiceFilterId}
                  />
                </div>
              </div>

              <Button
                variant="outline"
                className="h-12 w-full touch-manipulation"
                disabled={activeFilterCount === 0 && !filters.searchQuery}
                onClick={onClearFilters}
              >
                Clear all filters
              </Button>
            </div>
          </MobileToolbarSheetContent>
        </Sheet>
      </div>

      {/* Active sheet-filter chips */}
      {activeFilterCount > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Active:</span>
          {filters.statusFilter !== 'all' && (
            <Badge variant="secondary" className="flex max-w-full items-center gap-1">
              <span className="truncate" title={`Status: ${filters.statusFilter}`}>
                Status: {filters.statusFilter}
              </span>
              <button
                type="button"
                className="inline-flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => onFilterChange('statusFilter', 'all')}
                aria-label="Clear status filter"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}
          {filters.assigneeFilter !== 'all' && (
            <Badge variant="secondary" className="flex max-w-full items-center gap-1">
              <span className="truncate" title={`Assignee: ${filters.assigneeFilter}`}>
                Assignee: {filters.assigneeFilter === 'mine' ? 'Mine' : filters.assigneeFilter}
              </span>
              <button
                type="button"
                className="inline-flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => onFilterChange('assigneeFilter', 'all')}
                aria-label="Clear assignee filter"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}
          {filters.priorityFilter !== 'all' && (
            <Badge variant="secondary" className="flex max-w-full items-center gap-1">
              <span className="truncate" title={`Priority: ${filters.priorityFilter}`}>
                Priority: {filters.priorityFilter}
              </span>
              <button
                type="button"
                className="inline-flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => onFilterChange('priorityFilter', 'all')}
                aria-label="Clear priority filter"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}
          {!hideDueDateFilter && filters.dueDateFilter !== 'all' && (
            <Badge variant="secondary" className="flex max-w-full items-center gap-1">
              <span className="truncate" title={`Due: ${filters.dueDateFilter}`}>
                Due: {filters.dueDateFilter}
              </span>
              <button
                type="button"
                className="inline-flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => onFilterChange('dueDateFilter', 'all')}
                aria-label="Clear due date filter"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}
          {filters.invoiceFilter !== 'all' && (
            <Badge variant="secondary" className="flex max-w-full items-center gap-1">
              <span
                className="truncate"
                title={`Invoice: ${formatInvoiceFilterLabel(filters.invoiceFilter)}`}
              >
                Invoice: {formatInvoiceFilterLabel(filters.invoiceFilter)}
              </span>
              <button
                type="button"
                className="inline-flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => onFilterChange('invoiceFilter', 'all')}
                aria-label="Clear invoice filter"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}
          <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={onClearFilters}>
            Clear all
          </Button>
        </div>
      )}
    </div>
  );
};

export default MobileWorkOrderToolbar;
