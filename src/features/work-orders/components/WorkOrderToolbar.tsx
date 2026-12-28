import React from 'react';
import { X } from 'lucide-react';
import { WorkOrderSearchInput } from './WorkOrderSearchInput';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import WorkOrderFilterPopover from './WorkOrderFilterPopover';
import WorkOrderSortPopover from './WorkOrderSortPopover';
import type { WorkOrderFiltersToolbarProps } from '@/features/work-orders/types/workOrderFiltersToolbarTypes';
import { formatInvoiceFilterLabel } from '@/features/work-orders/utils/invoiceFilterLabels';

type WorkOrderToolbarProps = Omit<
  WorkOrderFiltersToolbarProps,
  'showMobileFilters' | 'onShowMobileFiltersChange'
>;

const WorkOrderToolbar: React.FC<WorkOrderToolbarProps> = ({
  filters,
  activeFilterCount,
  activePresets,
  onFilterChange,
  onSearchSubmit,
  isSearchUpdating,
  onClearFilters,
  onQuickFilter,
  sortField,
  sortDirection,
  onSortChange,
  hideDueDateFilter = false,
  showSearchAndSort = true,
  rangeToggle,
  viewToggle,
}) => {
  const hasActiveFilters = activeFilterCount > 0 || filters.searchQuery.length > 0;

  return (
    <div className="flex flex-col gap-2">
      {/* Single toolbar row */}
      <div className="list-toolbar flex flex-wrap items-center gap-2 rounded-lg border bg-card p-2">
        {showSearchAndSort || filters.searchQuery ? (
          <>
            <div className="relative min-w-48 flex-1 max-w-96">
              <WorkOrderSearchInput
                value={filters.searchQuery}
                onChange={(value) => onFilterChange('searchQuery', value)}
                onSubmit={onSearchSubmit}
                updating={isSearchUpdating}
              />
              {filters.searchQuery && (
                <button
                  onClick={() => onFilterChange('searchQuery', '')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <Separator orientation="vertical" className="h-5" />
          </>
        ) : null}

        <WorkOrderFilterPopover
          filters={filters}
          activeFilterCount={activeFilterCount}
          activePresets={activePresets}
          onFilterChange={onFilterChange}
          onClearFilters={onClearFilters}
          onQuickFilter={onQuickFilter}
          hideDueDateFilter={hideDueDateFilter}
        />

        {showSearchAndSort ? (
          <WorkOrderSortPopover
            sortField={sortField}
            sortDirection={sortDirection}
            onSortChange={onSortChange}
          />
        ) : null}

        {rangeToggle}

        <div className="flex-1" />

        {viewToggle ? (
          <>
            <Separator orientation="vertical" className="h-5 hidden md:block" />
            {viewToggle}
          </>
        ) : null}
      </div>

      {showSearchAndSort && (
        <div className="flex flex-wrap gap-1" role="group" aria-label="Quick filters">
          {([['my-work', 'My work'], ['overdue', 'Overdue'], ['unassigned', 'Unassigned'], ['urgent', 'Urgent']] as const)
            .map(([preset, label]) => (
              <Button
                key={preset}
                type="button"
                size="sm"
                variant={activePresets.has(preset) ? 'secondary' : 'ghost'}
                aria-pressed={activePresets.has(preset)}
                className="border border-transparent aria-pressed:border-primary aria-pressed:bg-primary/10"
                onClick={() => onQuickFilter(preset)}
              >{label}</Button>
            ))}
        </div>
      )}

      {/* Active filter badges row */}
      {hasActiveFilters && (
        <div className="flex flex-wrap items-center gap-1.5 px-1">
          <span className="text-xs text-muted-foreground">Active:</span>

          {filters.statusFilter !== 'all' && (
            <Badge variant="secondary" className="flex items-center gap-1 text-xs h-5 px-2">
              Status: {filters.statusFilter.replace('_', ' ')}
              <button
                onClick={() => onFilterChange('statusFilter', 'all')}
                className="ml-0.5 hover:text-foreground"
                aria-label="Clear status filter"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}

          {filters.assigneeFilter !== 'all' && (
            <Badge variant="secondary" className="flex items-center gap-1 text-xs h-5 px-2">
              Assignee: {filters.assigneeFilter === 'mine' ? 'Mine' : filters.assigneeFilter}
              <button
                onClick={() => onFilterChange('assigneeFilter', 'all')}
                className="ml-0.5 hover:text-foreground"
                aria-label="Clear assignee filter"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}

          {filters.priorityFilter !== 'all' && (
            <Badge variant="secondary" className="flex items-center gap-1 text-xs h-5 px-2">
              Priority: {filters.priorityFilter}
              <button
                onClick={() => onFilterChange('priorityFilter', 'all')}
                className="ml-0.5 hover:text-foreground"
                aria-label="Clear priority filter"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}

          {!hideDueDateFilter && filters.dueDateFilter !== 'all' && (
            <Badge variant="secondary" className="flex items-center gap-1 text-xs h-5 px-2">
              Due: {filters.dueDateFilter.replace('_', ' ')}
              <button
                onClick={() => onFilterChange('dueDateFilter', 'all')}
                className="ml-0.5 hover:text-foreground"
                aria-label="Clear due date filter"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}

          {filters.invoiceFilter !== 'all' && (
            <Badge variant="secondary" className="flex items-center gap-1 text-xs h-5 px-2">
              Invoice: {formatInvoiceFilterLabel(filters.invoiceFilter)}
              <button
                onClick={() => onFilterChange('invoiceFilter', 'all')}
                className="ml-0.5 hover:text-foreground"
                aria-label="Clear invoice filter"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}

          <Button
            variant="ghost"
            size="sm"
            className="h-5 px-2 text-xs text-muted-foreground hover:text-foreground"
            onClick={onClearFilters}
          >
            Clear all
          </Button>
        </div>
      )}
    </div>
  );
};

export default WorkOrderToolbar;
