import React from 'react';
import { render, screen } from '@vitest-harness/utils/test-utils';
import { expect, it, vi } from 'vitest';
import { DEFAULT_WORK_ORDER_FILTERS } from '../hooks/workOrderFilterUtils';
import MobileWorkOrderToolbar from './MobileWorkOrderToolbar';

it.each([true, false])('matches the Overdue preset to due date support (hidden = %s)', (hideDueDateFilter) => {
  render(<MobileWorkOrderToolbar
    filters={DEFAULT_WORK_ORDER_FILTERS} activeFilterCount={0} activePresets={new Set()}
    showMobileFilters onShowMobileFiltersChange={vi.fn()} onFilterChange={vi.fn()}
    onClearFilters={vi.fn()} onQuickFilter={vi.fn()} sortField="created" sortDirection="desc"
    onSortChange={vi.fn()} hideDueDateFilter={hideDueDateFilter}
  />);
  expect(screen.getByText('My Work')).toBeVisible();
  if (hideDueDateFilter) expect(screen.queryByText('Overdue')).toBeNull();
  else expect(screen.getByText('Overdue')).toBeVisible();
});
