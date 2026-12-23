import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { OfflineQueueProcessor } from './offlineQueueProcessor';
import { OfflineQueueService } from './offlineQueueService';

type Row = Record<string, unknown>;
const { mockCharge } = vi.hoisted(() => ({ mockCharge: vi.fn() }));

/** Rows each table answers a lookup with, and every insert the processor made. */
const { lookupRows, inserts, mockDeleteItem, mockCreateItem, mockUpdateItem, mockAdjust } = vi.hoisted(() => ({
  mockDeleteItem: vi.fn(),
  lookupRows: {} as Record<string, Row[]>,
  inserts: [] as Array<{ table: string; row: Row }>,
  mockCreateItem: vi.fn(),
  mockUpdateItem: vi.fn(),
  mockAdjust: vi.fn(),
}));

vi.mock('@/integrations/supabase/client', () => {
  const builder = (table: string) => {
    const rows = () => lookupRows[table] ?? [];
    const chain = {
      select: () => chain,
      eq: () => chain,
      gt: () => chain,
      limit: () => Promise.resolve({ data: rows(), error: null }),
      maybeSingle: () => Promise.resolve({ data: rows()[0] ?? null, error: null }),
      insert: (row: Row) => {
        inserts.push({ table, row });
        return Promise.resolve({ error: null });
      },
    };
    return chain;
  };
  return { supabase: { from: builder, rpc: mockCharge } };
});

vi.mock('./offlineQueueSession', () => ({
  ensureActiveOfflineSession: () => Promise.resolve(true),
}));

vi.mock('@/features/inventory/services/inventoryService', () => ({
  createInventoryItem: (...args: unknown[]) => mockCreateItem(...args),
  updateInventoryItem: (...args: unknown[]) => mockUpdateItem(...args),
  adjustInventoryQuantity: (...args: unknown[]) => mockAdjust(...args),
  deleteInventoryItem: (...args: unknown[]) => mockDeleteItem(...args),
}));

const USER = 'user-1';
const ORG = 'org-1';
const TEAM_ID = '11111111-1111-4111-8111-111111111111';
const ITEM_ID = '22222222-2222-4222-8222-222222222222';

const itemForm = {
  name: 'Oil filter',
  quantity_on_hand: 4,
  low_stock_threshold: 2,
  compatibleEquipmentIds: [],
  compatibilityRules: [],
  alternateGroupMode: 'none' as const,
};

function setup() {
  const queue = new OfflineQueueService(USER, ORG);
  const processor = new OfflineQueueProcessor(queue, new QueryClient());
  return { queue, processor };
}

describe('offline replay of teams and inventory', () => {
  beforeEach(() => {
    localStorage.clear();
    inserts.length = 0;
    mockCharge.mockReset().mockResolvedValue({ error: null });
    for (const table of Object.keys(lookupRows)) delete lookupRows[table];
    mockCreateItem.mockReset().mockResolvedValue({ id: ITEM_ID });
    mockUpdateItem.mockReset().mockResolvedValue({ id: ITEM_ID });
    mockAdjust.mockReset().mockResolvedValue(5);
    mockDeleteItem.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  });

  it('creates a queued team under the id chosen on the device, with its creator as manager', async () => {
    const { queue, processor } = setup();
    queue.enqueue({
      type: 'team_create',
      organizationId: ORG,
      userId: USER,
      payload: { team: { id: TEAM_ID, name: 'Night crew', organization_id: ORG }, creatorId: USER },
    });

    const result = await processor.processAll();

    expect(result.succeeded).toBe(1);
    expect(inserts).toEqual([
      { table: 'teams', row: { id: TEAM_ID, name: 'Night crew', organization_id: ORG } },
      { table: 'team_members', row: { team_id: TEAM_ID, user_id: USER, role: 'manager' } },
    ]);
    expect(queue.getAll()).toHaveLength(0);
  });

  it('does not create the team twice when an earlier attempt already reached the server', async () => {
    const { queue, processor } = setup();
    lookupRows.teams = [{ id: TEAM_ID }];
    queue.enqueue({
      type: 'team_create',
      organizationId: ORG,
      userId: USER,
      payload: { team: { id: TEAM_ID, name: 'Night crew', organization_id: ORG }, creatorId: USER },
    });

    await processor.processAll();

    // Only the membership the earlier attempt never got to.
    expect(inserts.map(insert => insert.table)).toEqual(['team_members']);
  });

  it('creates a queued inventory item once, under the id chosen on the device', async () => {
    const { queue, processor } = setup();
    queue.enqueue({
      type: 'inventory_create',
      organizationId: ORG,
      userId: USER,
      payload: { itemId: ITEM_ID, formData: itemForm },
    });
    await processor.processAll();
    expect(mockCreateItem).toHaveBeenCalledWith(ORG, itemForm, USER, ITEM_ID);

    mockCreateItem.mockClear();
    lookupRows.inventory_items = [{ id: ITEM_ID }];
    const second = setup();
    second.queue.enqueue({
      type: 'inventory_create',
      organizationId: ORG,
      userId: USER,
      payload: { itemId: ITEM_ID, formData: itemForm },
    });
    const result = await second.processor.processAll();
    expect(result.succeeded).toBe(1);
    expect(mockCreateItem).not.toHaveBeenCalled();
  });

  it('marks a create as attempted before sending it, so a lost answer is not mistaken for "never sent"', async () => {
    const { queue, processor } = setup();
    queue.enqueue({
      type: 'inventory_create',
      organizationId: ORG,
      userId: USER,
      payload: { itemId: ITEM_ID, formData: itemForm },
    });
    mockCreateItem.mockRejectedValueOnce(new Error('TypeError: Failed to fetch'));

    const result = await processor.processAll();

    expect(result.interrupted).toBe(true);
    expect(queue.getAll()[0]).toMatchObject({ status: 'pending', payload: { createAttempted: true } });
  });

  it('deletes on the server an item that was removed on the device while its create was in doubt', async () => {
    const { queue, processor } = setup();
    queue.enqueue({
      type: 'inventory_delete',
      organizationId: ORG,
      userId: USER,
      payload: { itemId: ITEM_ID },
    });

    const result = await processor.processAll();

    expect(result.succeeded).toBe(1);
    expect(mockDeleteItem).toHaveBeenCalledWith(ORG, ITEM_ID);
    expect(queue.getAll()).toHaveLength(0);
  });

  it('finishes linking equipment when an earlier attempt created the item and was then cut off', async () => {
    const { queue, processor } = setup();
    lookupRows.inventory_items = [{ id: ITEM_ID }];
    const formData = { ...itemForm, compatibleEquipmentIds: ['f800aece-e7d1-4865-b56e-e07901855cb8'] };
    queue.enqueue({
      type: 'inventory_create',
      organizationId: ORG,
      userId: USER,
      payload: { itemId: ITEM_ID, formData },
    });

    await processor.processAll();

    expect(mockCreateItem).not.toHaveBeenCalled();
    expect(mockUpdateItem).toHaveBeenCalledWith(ORG, ITEM_ID, {
      name: 'Oil filter',
      compatibleEquipmentIds: ['f800aece-e7d1-4865-b56e-e07901855cb8'],
      compatibilityRules: [],
    });
  });

  it('preserves an ambiguous pre-upgrade adjustment for review instead of guessing', async () => {
    const { queue, processor } = setup();
    queue.enqueue({
      type: 'inventory_adjust', organizationId: ORG, userId: USER,
      payload: { itemId: ITEM_ID, delta: 5, reason: 'Delivery', lastMovementBeforeReplay: '2026-11-24T11:00:00.000Z' },
    });
    await processor.processAll();
    expect(queue.getAll()[0].status).toBe('failed');
    expect(queue.getAll()[0].lastError).toContain('Check the ledger');
    expect(mockAdjust).not.toHaveBeenCalled();
  });

  it('replays an edit and a stock change in the order they were made', async () => {
    const { queue, processor } = setup();
    queue.enqueue({
      type: 'inventory_update',
      organizationId: ORG,
      userId: USER,
      payload: { itemId: ITEM_ID, formData: { low_stock_threshold: 7 } },
    });
    queue.enqueue({
      type: 'inventory_adjust',
      organizationId: ORG,
      userId: USER,
      payload: { itemId: ITEM_ID, delta: -3, reason: 'Used on site' },
    });

    const result = await processor.processAll();

    expect(result.succeeded).toBe(2);
    expect(mockUpdateItem).toHaveBeenCalledWith(ORG, ITEM_ID, { low_stock_threshold: 7 });
    expect(mockAdjust).toHaveBeenCalledWith(ORG, { itemId: ITEM_ID, delta: -3, reason: 'Used on site' }, expect.any(String));
  });

  it('keeps retrying a stock change the server rejected instead of treating it as sent', async () => {
    const { queue, processor } = setup();
    queue.enqueue({
      type: 'inventory_adjust',
      organizationId: ORG,
      userId: USER,
      payload: { itemId: ITEM_ID, delta: -1, reason: 'Manual adjustment' },
    });
    mockAdjust.mockRejectedValue(new Error('Insufficient stock: requested 1 units, but only 0 available'));

    await processor.processAll();
    const second = await processor.processAll();

    expect(second.succeeded).toBe(0);
    expect(mockAdjust).toHaveBeenCalledTimes(2);
    expect(queue.getAll()[0]).toMatchObject({ status: 'pending', retryCount: 2 });
  });

  it('does not take another identical change for its own after the server refused the first try', async () => {
    const { queue, processor } = setup();
    const enqueue = () =>
      queue.enqueue({
        type: 'inventory_adjust',
        organizationId: ORG,
        userId: USER,
        payload: { itemId: ITEM_ID, delta: -1, reason: 'Manual adjustment' },
      });
    enqueue();
    enqueue();
    // Both refused: not enough stock yet. Nothing was recorded for either.
    mockAdjust.mockRejectedValue(new Error('Insufficient stock: requested 1 units, but only 0 available'));
    await processor.processAll();
    expect(queue.getAll().every(item => !('lastMovementBeforeReplay' in item.payload))).toBe(true);

    // Stock arrives. The first one's movement must not count as the second one's.
    mockAdjust.mockReset().mockResolvedValue(0);
    const second = await processor.processAll();

    expect(second.succeeded).toBe(2);
    expect(mockAdjust).toHaveBeenCalledTimes(2);
    expect(mockAdjust.mock.calls[0][2]).not.toBe(mockAdjust.mock.calls[1][2]);
  });

  it('does not count stock twice when the connection dropped before the first answer arrived', async () => {
    const { queue, processor } = setup();
    queue.enqueue({
      type: 'inventory_adjust',
      organizationId: ORG,
      userId: USER,
      payload: { itemId: ITEM_ID, delta: 5, reason: 'Delivery' },
    });

    // First attempt: the request leaves, the answer never arrives.
    mockAdjust.mockRejectedValueOnce(new Error('TypeError: Failed to fetch'));
    const first = await processor.processAll();
    expect(first.interrupted).toBe(true);
    expect(queue.getAll()[0].status).toBe('pending');

    const second = await processor.processAll();
    expect(second.succeeded).toBe(1);
    expect(mockAdjust).toHaveBeenCalledTimes(2);
    expect(mockAdjust.mock.calls[1][2]).toBe(mockAdjust.mock.calls[0][2]);
    expect(queue.getAll()).toHaveLength(0);
  });

  it('sends the stock change again when the cut-off attempt never reached the server', async () => {
    const { queue, processor } = setup();
    queue.enqueue({
      type: 'inventory_adjust',
      organizationId: ORG,
      userId: USER,
      payload: { itemId: ITEM_ID, delta: 5, reason: 'Delivery' },
    });
    mockAdjust.mockRejectedValueOnce(new Error('TypeError: Failed to fetch'));
    await processor.processAll();

    expect(mockAdjust.mock.calls[0][2]).toBe(queue.getAll()[0].id);

    const second = await processor.processAll();

    expect(second.succeeded).toBe(1);
    expect(mockAdjust).toHaveBeenCalledTimes(2);
  });

  it('sends what is stored when its turn comes, not what was listed when the run started', async () => {
    const { queue, processor } = setup();
    const enqueue = (delta: number) =>
      queue.enqueue({
        type: 'inventory_adjust',
        organizationId: ORG,
        userId: USER,
        payload: { itemId: ITEM_ID, delta, reason: 'Count' },
      });
    enqueue(-1);
    const changed = enqueue(-2);
    const removed = enqueue(-3);
    // While the first one is being sent, the user edits the second and removes the third.
    mockAdjust.mockImplementationOnce(async () => {
      queue.updatePayload(changed.id, { delta: -5 });
      queue.remove(removed.id);
      return 0;
    });

    const result = await processor.processAll();

    expect(result.succeeded).toBe(2);
    expect(mockAdjust.mock.calls.map(([, adjustment]) => adjustment.delta)).toEqual([-1, -5]);
    expect(queue.getAll()).toHaveLength(0);
  });

  describe('a part used on a work order offline', () => {
    const part = {
      costId: '33333333-3333-4333-8333-333333333333',
      workOrderId: 'wo-1',
      itemId: ITEM_ID,
      description: 'Oil filter',
      quantity: 2,
      unitPriceCents: 1250,
    };
    const queuePart = (queue: OfflineQueueService) =>
      queue.enqueue({ type: 'work_order_part_use', organizationId: ORG, userId: USER, payload: part });

    it('resends one atomic charge after a lost reply and app restart', async () => {
      const { queue, processor } = setup();
      queuePart(queue);
      mockCharge.mockResolvedValueOnce({ error: { message: 'Failed to fetch' } });
      expect((await processor.processAll()).interrupted).toBe(true);
      expect(queue.getAll()[0].payload).toMatchObject({ submitted: true });
      expect((await setup().processor.processAll()).succeeded).toBe(1);
      expect(mockCharge.mock.calls[1]).toEqual(mockCharge.mock.calls[0]);
      expect(mockCharge).toHaveBeenCalledWith('record_work_order_charge', expect.objectContaining({
        p_cost_id: part.costId, p_item_id: ITEM_ID, p_quantity: 2,
      }));
      expect(mockAdjust).not.toHaveBeenCalled();
      expect(queue.getCount()).toBe(0);
    });

    it('replays fractional labor after restart without touching inventory', async () => {
      const { queue } = setup();
      queue.enqueue({ type: 'work_order_labor', organizationId: ORG, userId: USER,
        payload: { costId: part.costId, workOrderId: part.workOrderId, description: 'Labor', quantity: 1.25, unitPriceCents: 7500 } });
      expect((await setup().processor.processAll()).succeeded).toBe(1);
      expect(mockCharge).toHaveBeenCalledWith('record_work_order_charge', expect.objectContaining({
        p_cost_id: part.costId, p_item_id: undefined, p_quantity: 1.25,
      }));
      expect(mockAdjust).not.toHaveBeenCalled();
    });

    it.each(['completed', 'cancelled'] as const)('keeps a rejected charge and holds %s until it syncs', async (newStatus) => {
      const { queue, processor } = setup();
      queuePart(queue);
      queue.enqueue({ type: 'work_order_status', organizationId: ORG, userId: USER,
        payload: { workOrderId: part.workOrderId, newStatus, serverUpdatedAt: 'unknown' } });
      mockCharge.mockResolvedValueOnce({ error: new Error('Insufficient stock') });
      const result = await processor.processAll();
      expect(result.succeeded).toBe(0);
      expect(mockAdjust).not.toHaveBeenCalled();
      expect(queue.getAll().map(i => i.retryCount)).toEqual([1, 0]);
    });
  });
});
