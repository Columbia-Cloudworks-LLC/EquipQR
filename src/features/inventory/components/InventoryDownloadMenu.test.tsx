import { render } from '@testing-library/react';
import { screen, createSettingsTestWrapper, SYDNEY_USER_SETTINGS } from '@vitest-harness/utils/test-utils';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { formatDate } from '@/utils/dateFormatter';
import type { InventoryItem } from '@/features/inventory/types/inventory';
import * as exportUtils from '@/utils/exportUtils';
import { loadInventoryScope, scopedInventoryRows } from '../utils/inventoryScope';
import { inventoryWindow } from '../services/inventoryService';
import InventoryDownloadMenu from './InventoryDownloadMenu';

vi.mock('../services/inventoryService', () => ({ inventoryWindow: vi.fn() }));

vi.mock('@/utils/logger', () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
  },
}));

const SettingsWrapper = createSettingsTestWrapper();

const UTC_CROSS_CALENDAR = '2023-12-24T15:00:00.000Z';

const mockItem: InventoryItem = {
  id: 'item-1',
  organization_id: 'org-1',
  name: 'Bolt',
  description: null,
  sku: 'B-1',
  external_id: null,
  quantity_on_hand: 5,
  low_stock_threshold: 1,
  location: 'Shelf A',
  default_unit_cost: 1.5,
  created_by_name: null,
  location_address: null,
  location_city: null,
  location_state: null,
  location_country: null,
  location_lat: null,
  location_lng: null,
  image_url: null,
  created_by: 'user-1',
  created_at: UTC_CROSS_CALENDAR,
  updated_at: UTC_CROSS_CALENDAR,
  isLowStock: false,
};

describe('Complete inventory scope', () => {
  it.each([67, 251])('exports all %i filtered matches with unique IDs', async total => {
    const rows = Array.from({length: total}, (_, i) => ({ ...mockItem, id: String(i), groups: 0, adjusted: null }));
    vi.mocked(inventoryWindow).mockImplementation(async (_, filters, page) => {
      expect(filters.search).toBe('Bolt');
      expect(page.quick).toEqual(['low-stock']);
      return {total, counts: {}, rows: rows.slice((page.index - 1) * page.size, page.index * page.size)};
    });
    const items = await loadInventoryScope('org-1', {search:'Bolt'}, ['low-stock'], total);
    expect(items).toEqual(rows);
    const scope = {org:'org-1', ids:['4']};
    expect(scopedInventoryRows(items, scope, 'org-1')).toEqual([rows[4]]);
    expect(scopedInventoryRows(items, scope, 'org-2')).toEqual([]);
    expect(scopedInventoryRows(items, null, 'org-1')).toEqual([]);
  });

  it('rejects partial, duplicate and changing results', async () => {
    const row = {...mockItem, groups: 0, adjusted: null};
    for (const page of [{total:2,rows:[]}, {total:2,rows:[row,row]}, {total:1,rows:[row]}]) {
      vi.mocked(inventoryWindow).mockResolvedValueOnce({...page, counts:{}});
      await expect(loadInventoryScope('org-1', {}, [], 2)).rejects.toThrow('Inventory changed');
    }
  });
});

describe('InventoryDownloadMenu', () => {
  beforeEach(() => {
    vi.spyOn(exportUtils, 'downloadCsv').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('CSV export formats created_at using user timezone settings', async () => {
    const user = userEvent.setup();
    render(<InventoryDownloadMenu canExport items={[mockItem]} />, {
      wrapper: SettingsWrapper,
    });

    await user.click(screen.getByRole('button', { name: /download inventory/i }));
    await user.click(screen.getByText('CSV'));

    expect(exportUtils.downloadCsv).toHaveBeenCalled();
    const csvArg = vi.mocked(exportUtils.downloadCsv).mock.calls[0][0];
    expect(csvArg).toContain(formatDate(UTC_CROSS_CALENDAR, SYDNEY_USER_SETTINGS));
  });

  it('exports selected rows when selectedItems are provided', async () => {
    const user = userEvent.setup();
    render(
      <InventoryDownloadMenu
        canExport
        items={[mockItem]}
        selectedItems={[mockItem]}
      />,
      { wrapper: SettingsWrapper },
    );

    await user.click(screen.getByRole('button', { name: /download inventory/i }));
    await user.click(screen.getByText('CSV (selected)'));

    expect(exportUtils.downloadCsv).toHaveBeenCalled();
    const csvArg = vi.mocked(exportUtils.downloadCsv).mock.calls[0][0];
    expect(csvArg).toContain('Bolt');
  });
});