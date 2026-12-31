import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getInventoryItems,
  getInventoryItemById,
  INVENTORY_LIST_BATCH_SIZE,
} from '@/features/inventory/services/inventoryService';

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: vi.fn(),
    rpc: vi.fn(),
  },
}));

vi.mock('@/utils/logger', () => ({
  logger: {
    error: vi.fn(),
  },
}));

const { supabase } = await import('@/integrations/supabase/client');

const organizationId = 'org-1';

type InventoryRow = {
  id: string;
  organization_id: string;
  name: string;
  sku: string | null;
  external_id: string | null;
  quantity_on_hand: number;
  low_stock_threshold: number;
  location: string | null;
  default_unit_cost: string | null;
  created_at: string;
  updated_at: string;
};

function makeInventoryRow(index: number, overrides: Partial<InventoryRow> = {}): InventoryRow {
  const id = `item-${index}`;
  return {
    id,
    organization_id: organizationId,
    name: `Part ${String(index).padStart(3, '0')}`,
    sku: `SKU-${index}`,
    external_id: null,
    quantity_on_hand: index % 5 === 0 ? 2 : 50,
    low_stock_threshold: 10,
    location: index % 2 === 0 ? 'Warehouse A' : 'Warehouse B',
    default_unit_cost: '1.00',
    created_at: '2024-01-01T00:00:00Z',
    updated_at: '2024-01-01T00:00:00Z',
    ...overrides,
  };
}

function createRangeMock(rows: InventoryRow[]) {
  const rangeCalls: Array<[number, number]> = [];

  const mockQuery = vi.fn().mockImplementation((_name: string, {p_skip, p_take}: {p_skip: number; p_take: number}) => {
    rangeCalls.push([p_skip, p_skip + p_take - 1]);
    return Promise.resolve({data: {rows: rows.slice(p_skip, p_skip + p_take), total: rows.length, counts: {}}, error: null});
  });
  vi.mocked(supabase.rpc).mockImplementation(mockQuery);
  return { mockQuery, rangeCalls };
}

describe('getInventoryItemById', () => {
  it('treats a missing item as empty while preserving organization scope and database errors', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ data: {rows: [], total: 0, counts: {}}, error: null })
      .mockResolvedValueOnce({ data: null, error: new Error('Network') });
    vi.mocked(supabase.rpc).mockImplementation(query);
    await expect(getInventoryItemById(organizationId, 'missing')).resolves.toBeNull();
    expect(query).toHaveBeenCalledWith('inventory_window', expect.objectContaining({
      p_org: organizationId, p_filters: expect.objectContaining({itemId: 'missing'}), p_take: 1,
    }));
    await expect(getInventoryItemById(organizationId, 'missing')).rejects.toThrow('Network');
  });
});

describe('getInventoryItems list pagination', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('fetches inventory rows in bounded range batches until the final short page', async () => {
    const totalRows = INVENTORY_LIST_BATCH_SIZE + 1;
    const rows = Array.from({ length: totalRows }, (_, index) => makeInventoryRow(index));
    const { rangeCalls } = createRangeMock(rows);

    const items = await getInventoryItems(organizationId);

    expect(rangeCalls).toEqual([
      [0, INVENTORY_LIST_BATCH_SIZE - 1],
      [INVENTORY_LIST_BATCH_SIZE, INVENTORY_LIST_BATCH_SIZE * 2 - 1],
    ]);
    expect(items).toHaveLength(totalRows);
    expect(items[0]?.name).toBe('Part 000');
    expect(items[items.length - 1]?.id).toBe(`item-${totalRows - 1}`);
  });

  it('preserves sort order across batched pages', async () => {
    const rows = [
      makeInventoryRow(0, { name: 'Alpha Part', sku: 'A-1' }),
      makeInventoryRow(1, { name: 'Beta Part', sku: 'B-1' }),
      makeInventoryRow(2, { name: 'Gamma Part', sku: 'C-1' }),
    ];
    createRangeMock(rows);

    const items = await getInventoryItems(organizationId, {
      sortBy: 'name',
      sortOrder: 'asc',
    });

    expect(items.map((item) => item.name)).toEqual([
      'Alpha Part',
      'Beta Part',
      'Gamma Part',
    ]);
  });

  it('keeps organization and location constraints while matching normalized numbers locally', async () => {
    const rows = [makeInventoryRow(0, { sku: 'CAT-1R-0749' }), makeInventoryRow(2)];
    const { mockQuery } = createRangeMock(rows);
    const matches = await getInventoryItems(organizationId, { search: '1R0749', location: 'Warehouse A' });

    expect(matches.map(item => item.id)).toEqual(['item-0']);
    expect(mockQuery).toHaveBeenCalledWith('inventory_window', expect.objectContaining({
      p_org: organizationId, p_filters: expect.objectContaining({location: 'Warehouse A', search: '1R0749'}),
    }));
  });

  it('retains aliases in downloads and treats filter punctuation as plain text', async () => {
    const row = { ...makeInventoryRow(0, { name: 'Bracket (Heavy)' }), part_identifiers: [{ norm_value: 'OE-123' }] };
    const { mockQuery } = createRangeMock([row, makeInventoryRow(1)]);
    const matches = await getInventoryItems(organizationId, { search: 'oe123' });

    expect(mockQuery).toHaveBeenCalledWith('inventory_window', expect.objectContaining({ p_org: organizationId }));
    expect(matches.map(item => item.part_identifiers)).toEqual([row.part_identifiers]);
    expect(await getInventoryItems(organizationId, { search: '(heavy)' })).toHaveLength(1);
    expect(mockQuery).toHaveBeenCalledTimes(2);
  });

  it('passes the requested sort order to the stable window query', async () => {
    const { mockQuery } = createRangeMock([makeInventoryRow(0)]);

    await getInventoryItems(organizationId, {
      sortBy: 'name',
      sortOrder: 'asc',
    });

    expect(mockQuery).toHaveBeenCalledWith('inventory_window', expect.objectContaining({
      p_filters: expect.objectContaining({sortBy: 'name', sortOrder: 'asc'}),
    }));
  });

  it('finds live destinations and ignores an emptied intake bin', async () => {
    const row = {...makeInventoryRow(1, {location: 'Original', quantity_on_hand: 4}), shopBins: {'QA-B': 2, 'QA-A': 2}};
    createRangeMock([row]);
    expect(await getInventoryItems(organizationId, {search: 'QAB'})).toHaveLength(1);
    expect(await getInventoryItems(organizationId, {search: 'Original'})).toHaveLength(0);
  });
  it('applies lowStockOnly after all batches are combined', async () => {
    const rows = [
      makeInventoryRow(0, { quantity_on_hand: 50, low_stock_threshold: 10 }),
      makeInventoryRow(1, { quantity_on_hand: 2, low_stock_threshold: 10 }),
      makeInventoryRow(2, { quantity_on_hand: 0, low_stock_threshold: 10 }),
    ];
    createRangeMock(rows);

    const items = await getInventoryItems(organizationId, { lowStockOnly: true });

    expect(items).toHaveLength(2);
    expect(items.every((item) => item.isLowStock)).toBe(true);
    expect(items.map((item) => item.id)).toEqual(['item-1', 'item-2']);
  });
});
