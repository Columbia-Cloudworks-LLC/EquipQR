import { fireEvent } from '@testing-library/react';
import { useState } from 'react';
import { WorkOrderFilters } from './WorkOrderFilters';
import { useIsMobile } from '@/hooks/use-mobile';
import { render, screen } from '@vitest-harness/utils/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_WORK_ORDER_FILTERS } from '@/features/work-orders/hooks/workOrderFilterUtils';
import WorkOrderToolbar from '@/features/work-orders/components/WorkOrderToolbar';

vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: vi.fn(() => false) }));

vi.mock('@/features/work-orders/components/WorkOrderFilterPopover', () => ({
  default: () => <button type="button">Filter</button>,
}));

vi.mock('@/features/work-orders/components/WorkOrderSortPopover', () => ({
  default: () => (
    <button type="button" aria-label="Sort work orders">
      Created (newest)
    </button>
  ),
}));

const toolbarProps = {
  filters: DEFAULT_WORK_ORDER_FILTERS,
  activeFilterCount: 0,
  activePresets: new Set<'my-work'>(),
  onFilterChange: vi.fn(),
  onClearFilters: vi.fn(),
  onQuickFilter: vi.fn(),
  sortField: 'created' as const,
  sortDirection: 'desc' as const,
  onSortChange: vi.fn(),
};

describe('WorkOrderToolbar', () => {
  it('keeps search and sort on the list', () => {
    render(<WorkOrderToolbar {...toolbarProps} />);

    expect(screen.getByRole('textbox', { name: 'Search work orders' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sort work orders' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filter' })).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Calendar range' })).not.toBeInTheDocument();
  });

  it('keeps a list search visible and editable on the calendar', () => {
    render(
      <WorkOrderToolbar {...toolbarProps} showSearchAndSort={false}
        filters={{ ...toolbarProps.filters, searchQuery: 'forklift' }} />
    );
    expect(screen.getByRole('textbox', { name: 'Search work orders' })).toHaveValue('forklift');
    expect(screen.getByRole('button', { name: 'Clear search' })).toBeEnabled();
  });

  it('hides search and sort on the calendar and shows the range control', () => {
    render(
      <WorkOrderToolbar
        {...toolbarProps}
        showSearchAndSort={false}
        rangeToggle={<div role="radiogroup" aria-label="Calendar range">Month</div>}
      />,
    );

    expect(screen.queryByRole('textbox', { name: 'Search work orders' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sort work orders' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filter' })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Calendar range' })).toBeInTheDocument();
  });

  it.each([false, true])('submits Enter outside IME composition and announces updates (mobile: %s)', (mobile) => {
    vi.mocked(useIsMobile).mockReturnValue(mobile);
    const onSearchSubmit = vi.fn();
    const props = {
      ...toolbarProps,
      onSearchSubmit,
      showMobileFilters: false,
      onShowMobileFiltersChange: vi.fn(),
    };
    function Toolbar({ updating }: { updating: boolean }) {
      const [filters, setFilters] = useState(DEFAULT_WORK_ORDER_FILTERS);
      return (
        <WorkOrderFilters
          {...props}
          filters={filters}
          onFilterChange={(key, value) => setFilters({ ...filters, [key]: value })}
          isSearchUpdating={updating}
        />
      );
    }
    const { rerender } = render(<Toolbar updating />);
    const input = screen.getByRole('textbox', { name: 'Search work orders' });
    input.focus();
    for (const value of ['f', 'fo', 'fork']) {
      fireEvent.change(input, { target: { value } });
      expect(input).toHaveValue(value);
      expect(input).toHaveFocus();
    }
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(onSearchSubmit).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSearchSubmit).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent('Updating work orders');
    rerender(<Toolbar updating={false} />);
    expect(input).toHaveFocus();
    expect(screen.queryByText(/Updating work orders/)).not.toBeInTheDocument();
    if (!mobile) {
      fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
      expect(input).toHaveValue('');
    }
  });
});
