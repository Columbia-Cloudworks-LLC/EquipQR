import { bulkLinkEquipmentToItem } from './inventoryCompatibilityService';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { updateInventoryItem } from './inventoryService';

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  add: vi.fn(),
  remove: vi.fn(),
  select: vi.fn(),
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: mocks.rpc,
    from: (table: string) => ({
      update() { return this; },
      select() { mocks.select(table); return this; },
      eq() { return this; },
      order() { return this; },
      single: async () => ({ data: { id: 'part', quantity_on_hand: 2, low_stock_threshold: 1 }, error: null }),
      range: async () => ({ data: [{ equipment_id: 'old' }], error: null }),
      upsert: mocks.add,
      delete() { return this; },
      insert: mocks.add,
      in: table === 'equipment' ? async () => ({ data: [{ id: 'new' }], error: null }) : mocks.remove,
    }),
  },
}));

describe('inventory equipment links', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.add.mockResolvedValue({ error: null });
    mocks.remove.mockResolvedValue({ error: null, count: 1 });
  });

  it('keeps existing links if adding the replacement fails', async () => {
    const error = new Error('Addition failed');
    mocks.rpc.mockResolvedValue({ error });
    await expect(updateInventoryItem('org', 'part', { compatibleEquipmentIds: ['new'] }, 'v1')).rejects.toBe(error);
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it('protects direct links if an addition fails in the item dialog', async () => {
    const error = new Error('Addition failed');
    mocks.add.mockResolvedValue({ error });
    await expect(bulkLinkEquipmentToItem('org', 'part', ['new'], ['old'])).rejects.toBe(error);
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it('only removes displayed links and reports incomplete deletion', async () => {
    mocks.add.mockResolvedValue({ error: null, count: 1 });
    mocks.remove.mockResolvedValue({ error: null, count: 0 });
    await expect(bulkLinkEquipmentToItem('org', 'part', ['new'], ['old'])).rejects.toThrow('New links were saved');
    expect(mocks.remove).toHaveBeenCalledWith('equipment_id', ['old']);
  });

  it('does not rewrite unchanged links', async () => {
    mocks.rpc.mockResolvedValue({ data: { id: 'part' } });
    await updateInventoryItem('org', 'part', { compatibleEquipmentIds: ['old'] }, 'v1');
    expect(mocks.add).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it('reports removal failures and deletes only removed IDs', async () => {
    const error = new Error('Removal failed');
    mocks.rpc.mockResolvedValue({ error });
    await expect(updateInventoryItem('org', 'part', { compatibleEquipmentIds: [] }, 'v1')).rejects.toBe(error);
    expect(mocks.rpc).toHaveBeenCalledWith('edit_inventory_item', expect.objectContaining({
      p_body: expect.objectContaining({ item: 'part', links: [], version: 'v1' }),
    }));
  });
});
