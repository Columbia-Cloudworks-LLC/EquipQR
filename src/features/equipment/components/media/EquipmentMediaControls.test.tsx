import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@vitest-harness/utils/test-utils';
import { DEFAULT_EQUIPMENT_MEDIA_FILTERS } from '../../utils/equipmentMediaFilters';
import { EquipmentMediaFiltersBar } from './EquipmentMediaFiltersBar';
import { EquipmentThumbnail } from './EquipmentThumbnail';

describe('Equipment media controls', () => {
  it('offers a retry for a failed thumbnail and recovers on a new source', () => {
    const { container, rerender } = render(<EquipmentThumbnail src="/first" retryLabel="Retry photo" />);
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry photo' }));
    fireEvent.error(container.querySelector('img')!);
    rerender(<EquipmentThumbnail src="/second" retryLabel="Retry photo" />);
    expect(container.querySelector('img')).toHaveAttribute('src', '/second');
    fireEvent.error(container.querySelector('img')!);
    rerender(<EquipmentThumbnail src="/second" />);
    expect(screen.getByRole('img', { name: 'Photo unavailable' })).toBeVisible();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('keeps search separate from the mobile filter count and preserves filters when collapsed', () => {
    const clear = vi.fn();
    render(
      <EquipmentMediaFiltersBar
        filters={{ ...DEFAULT_EQUIPMENT_MEDIA_FILTERS, search: 'hose', uploader: 'Tom' }}
        activeFilterCount={2}
        onSearchChange={vi.fn()} onSourceChange={vi.fn()} onUploaderChange={vi.fn()}
        onDateFromChange={vi.fn()} onDateToChange={vi.fn()} onSortChange={vi.fn()}
        onClear={clear}
      />
    );
    const button = screen.getByRole('button', { name: 'Filters (1)' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(button);
    expect(screen.getByLabelText('Search media')).toHaveValue('hose');
    expect(screen.getByLabelText('Uploader')).toHaveValue('Tom');
    expect(clear).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(clear).toHaveBeenCalledOnce();
  });
});
