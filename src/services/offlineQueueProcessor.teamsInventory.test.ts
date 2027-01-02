import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { OfflineQueueProcessor } from './offlineQueueProcessor';
import { OfflineQueueService } from './offlineQueueService';

type Row = Record<string, unknown>;
let loseGroupReply = false;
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
        if (table === 'part_alternate_groups' && loseGroupReply) {
          loseGroupReply = false;
          return Promise.reject(new Error('Failed to fetch'));
        }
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
  adjustInventoryWithReceipt: (...args: unknown[]) => mockAdjust(...args),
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
    loseGroupReply = false;
    mockCharge.mockReset().mockResolvedValue({ data: { saved: true }, error: null });
    for (const table of Object.keys(lookupRows)) delete lookupRows[table];
    mockCreateItem.mockReset().mockResolvedValue({ id: ITEM_ID });
    mockUpdateItem.mockReset().mockResolvedValue({ id: ITEM_ID });
    mockAdjust.mockReset().mockResolvedValue({ quantity: 5 });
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
    expect(mockCharge).toHaveBeenCalledWith('create_team_with_manager', {
      p_team: { id: TEAM_ID, name: 'Night crew', organization_id: ORG },
    });
    expect(inserts).toEqual([]);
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

    expect(mockCharge).toHaveBeenCalledWith('create_team_with_manager', {
      p_team: expect.objectContaining({ id: TEAM_ID }),
    });
    expect(inserts).toEqual([]);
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
    expect(mockCreateItem).toHaveBeenCalledWith(ORG, itemForm, USER, ITEM_ID);
    expect(mockUpdateItem).not.toHaveBeenCalled();
  });

  it('links an offline part to the selected existing group after the part syncs', async () => {
    const { queue, processor } = setup();
    lookupRows.part_alternate_groups = [{ id: TEAM_ID }];
    queue.enqueue({
      type: 'inventory_create', organizationId: ORG, userId: USER,
      payload: { itemId: ITEM_ID, pendingGroupId: TEAM_ID,
        formData: { ...itemForm, alternateGroupMode: 'existing', alternateGroupId: TEAM_ID } },
    });
    expect(await processor.processAll()).toMatchObject({ succeeded: 1 });
    expect(inserts).toEqual([{ table: 'part_alternate_group_members',
      row: { group_id: TEAM_ID, inventory_item_id: ITEM_ID, is_primary: false } }]);
  });

  it('reuses a new group after losing the response and retries the link without duplicating the group', async () => {
    const { queue, processor } = setup();
    queue.enqueue({
      type: 'inventory_create', organizationId: ORG, userId: USER,
      payload: { itemId: ITEM_ID, pendingGroupId: TEAM_ID,
        formData: { ...itemForm, alternateGroupMode: 'new', newAlternateGroupName: 'Filters' } },
    });
    loseGroupReply = true;
    expect(await processor.processAll()).toMatchObject({ interrupted: true, remaining: 1 });
    const group = { id: TEAM_ID, organization_id: ORG, created_by: USER, name: 'Filters', status: 'unverified' };
    expect(inserts).toEqual([{ table: 'part_alternate_groups', row: group }]);
    lookupRows.part_alternate_groups = [group];

    expect(await setup().processor.processAll()).toMatchObject({ succeeded: 1, remaining: 0 });
    expect(inserts).toHaveLength(2);
    expect(inserts[1]).toMatchObject({ table: 'part_alternate_group_members',
      row: { group_id: TEAM_ID, inventory_item_id: ITEM_ID } });
  });

  it('keeps a missing group for review and never silently creates a replacement', async () => {
    const { queue, processor } = setup();
    queue.enqueue({
      type: 'inventory_create', organizationId: ORG, userId: USER,
      payload: { itemId: ITEM_ID, pendingGroupId: TEAM_ID,
        formData: { ...itemForm, alternateGroupMode: 'existing', alternateGroupId: TEAM_ID } },
    });
    expect(await processor.processAll()).toMatchObject({ succeeded: 0 });
    expect(queue.getCount()).toBe(1);
    expect(inserts).toEqual([]);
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

  it('replays equipment links in the atomic create without replacing later edits', async () => {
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

    expect(mockCreateItem).toHaveBeenCalledWith(ORG, formData, USER, ITEM_ID);
    expect(mockUpdateItem).not.toHaveBeenCalled();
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

  const editItem = (queue: OfflineQueueService, name: string, version = 'v1', itemId = ITEM_ID) =>
    queue.enqueue({
      type: 'inventory_update', organizationId: ORG, userId: USER,
      payload: { itemId, version, requestId: crypto.randomUUID(), formData: { name } },
    });

  const saveNewPart = (queue: OfflineQueueService) => queue.enqueue({
    type: 'inventory_create', organizationId: ORG, userId: USER,
    payload: { itemId: ITEM_ID, formData: itemForm },
  });

  it('replaces only the pending part timestamp with the creation revision across restart', async () => {
    const { queue } = setup();
    const device = new Date(saveNewPart(queue).timestamp).toISOString();
    editItem(queue, 'First', device);
    editItem(queue, 'Other', device, crypto.randomUUID());
    editItem(queue, 'Second', device);
    editItem(queue, 'Freshly reviewed', 'own');
    mockCreateItem.mockResolvedValueOnce({ id: ITEM_ID, created_at: 'created', updated_at: 'created' });
    await new OfflineQueueProcessor(queue, new QueryClient(), () => !mockCreateItem.mock.calls.length).processAll();
    const reopened = setup();
    expect(reopened.queue.getAll().map(item => item.type === 'inventory_update' && item.payload.version))
      .toEqual(['created', device, 'created', 'own']);
    mockUpdateItem.mockResolvedValueOnce({ updated_at: 'first-edit' });
    expect((await reopened.processor.processAll()).succeeded).toBe(4);
    expect(mockUpdateItem.mock.calls.map(call => call[3])).toEqual(['created', device, 'first-edit', 'own']);
  });

  it('keeps another writer visible after retrying a lost part creation response', async () => {
    const { queue, processor } = setup();
    const device = new Date(saveNewPart(queue).timestamp).toISOString();
    editItem(queue, 'Stale', device);
    mockCreateItem.mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({ id: ITEM_ID, created_at: 'created', updated_at: 'other-writer' });
    mockUpdateItem.mockRejectedValueOnce(new Error('Inventory changed. Reload this part.'));
    expect((await processor.processAll()).interrupted).toBe(true);
    const reopened = setup();
    await reopened.processor.processAll();
    expect(mockUpdateItem.mock.calls[0][3]).toBe('created');
    expect(reopened.queue.getAll()).toMatchObject([{ retryCount: 1, payload: { version: 'created' } }]);
  });

  it('holds part edits and stock movements behind an unconfirmed create', async () => {
    const { queue, processor } = setup();
    const device = new Date(saveNewPart(queue).timestamp).toISOString();
    editItem(queue, 'Waiting', device);
    receive(queue);
    mockCreateItem.mockRejectedValueOnce(new Error('Create unavailable'));
    await processor.processAll();
    expect(mockUpdateItem).not.toHaveBeenCalled();
    expect(mockAdjust).not.toHaveBeenCalled();
    expect(queue.getAll().map(item => item.retryCount)).toEqual([1, 0, 0]);
  });

  const receive = (queue: OfflineQueueService) => queue.enqueue({
    type: 'inventory_adjust', organizationId: ORG, userId: USER,
    payload: { itemId: ITEM_ID, delta: 2, reason: 'Received' },
  });

  it('advances a part edit from the stock receipt across a lost response and restart', async () => {
    const { queue, processor } = setup();
    const stock = receive(queue);
    editItem(queue, 'Revised');
    mockAdjust.mockRejectedValueOnce(new Error('TypeError: Failed to fetch')).mockResolvedValueOnce({
      quantity: 7, revision: { previousRevision: 'v1', savedRevision: 'v2' },
    });
    expect((await processor.processAll()).interrupted).toBe(true);
    await new OfflineQueueProcessor(queue, new QueryClient(), () => mockAdjust.mock.calls.length < 2).processAll();
    const restarted = setup();
    expect(mockAdjust.mock.calls.map(call => call[2])).toEqual([stock.id, stock.id]);
    expect(restarted.queue.getAll()).toMatchObject([{ payload: { version: 'v2' } }]);
    expect((await restarted.processor.processAll()).succeeded).toBe(1);
    expect(mockUpdateItem.mock.calls[0][3]).toBe('v2');
  });

  it('retains the original edit baseline when stock changed under another writer', async () => {
    const { queue, processor } = setup();
    receive(queue);
    editItem(queue, 'Stale');
    mockAdjust.mockResolvedValueOnce({ quantity: 7, revision: { previousRevision: 'other', savedRevision: 'v3' } });
    await processor.processAll();
    expect(mockUpdateItem.mock.calls[0][3]).toBe('v1');
  });

  it('holds a dependent edit while the stock adjustment is retrying', async () => {
    const { queue, processor } = setup();
    receive(queue);
    editItem(queue, 'Waiting');
    mockAdjust.mockRejectedValueOnce(new Error('Failed adjustment'));
    await processor.processAll();
    expect(mockUpdateItem).not.toHaveBeenCalled();
    expect(queue.getAll()).toMatchObject([{ retryCount: 1 }, { retryCount: 0 }]);
  });

  it('passes only acknowledged inventory versions to subsequent edits, including after restart', async () => {
    const { queue, processor } = setup();
    editItem(queue, 'First');
    editItem(queue, 'Second');
    const third = editItem(queue, 'Third');
    mockUpdateItem.mockResolvedValueOnce({ updated_at: 'v2' })
      .mockResolvedValueOnce({ updated_at: 'v3' })
      .mockRejectedValueOnce(new Error('TypeError: Failed to fetch'));

    expect((await processor.processAll()).interrupted).toBe(true);
    expect(mockUpdateItem.mock.calls.map(call => call[3])).toEqual(['v1', 'v2', 'v3']);
    const restarted = setup();
    expect(restarted.queue.getAll()).toMatchObject([{ id: third.id, payload: { version: 'v3' } }]);
    expect((await restarted.processor.processAll()).succeeded).toBe(1);
    expect(mockUpdateItem.mock.calls[3]).toEqual(mockUpdateItem.mock.calls[2]);
  });

  it('leaves other parts and independently reviewed revisions unchanged', () => {
    const { queue } = setup();
    const first = editItem(queue, 'First');
    editItem(queue, 'Other', 'v1', crypto.randomUUID());
    editItem(queue, 'Independent', 'newer');
    editItem(queue, 'Same part');
    if (first.type !== 'inventory_update') throw Error('Expected inventory edit');
    queue.acknowledgeRevision(first, 'v2');
    expect(setup().queue.getAll().map(item => item.type === 'inventory_update' && item.payload.version))
      .toEqual(['v1', 'newer', 'v2']);
  });

  it('keeps a dependent inventory edit behind a retrying write', async () => {
    const { queue, processor } = setup();
    editItem(queue, 'First');
    editItem(queue, 'Second');
    mockUpdateItem.mockRejectedValueOnce(new Error('Inventory changed. Reload this part.'));
    await processor.processAll();
    expect(mockUpdateItem).toHaveBeenCalledTimes(1);
    expect(queue.getAll()).toMatchObject([{ retryCount: 1 }, { retryCount: 0, payload: { version: 'v1' } }]);
  });

  it('replays an edit and a stock change in the order they were made', async () => {
    const { queue, processor } = setup();
    queue.enqueue({
      type: 'inventory_update',
      organizationId: ORG,
      userId: USER,
      payload: { itemId: ITEM_ID, formData: { low_stock_threshold: 7 }, version: 'v1' },
    });
    queue.enqueue({
      type: 'inventory_adjust',
      organizationId: ORG,
      userId: USER,
      payload: { itemId: ITEM_ID, delta: -3, reason: 'Used on site' },
    });

    const result = await processor.processAll();

    expect(result.succeeded).toBe(2);
    expect(mockUpdateItem).toHaveBeenCalledWith(ORG, ITEM_ID, { low_stock_threshold: 7 }, 'v1', expect.any(String));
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
    mockAdjust.mockReset().mockResolvedValue({ quantity: 0 });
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
      return { quantity: 0 };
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
      expect(mockCharge).toHaveBeenCalledWith('record_part_use_once', expect.objectContaining({
        p_params: expect.objectContaining({ request: part.costId, item: ITEM_ID, qty: 2 }),
      }));
      expect(mockAdjust).not.toHaveBeenCalled();
      expect(queue.getCount()).toBe(0);
    });

    it.each([true, false])('advances only matching part edits across an interrupted charge (sources %s)', async tracked => {
      const { queue, processor } = setup();
      const selection = tracked ? { sources: [{ lot: 'lot', bin: 'B2', qty: 2 }] } : {};
      queue.enqueue({ type: 'work_order_part_use', organizationId: ORG, userId: USER, payload: { ...part, ...selection } });
      editItem(queue, 'Dependent');
      editItem(queue, 'Independent', 'other');
      mockCharge.mockResolvedValueOnce({ error: { message: 'Failed to fetch' } })
        .mockResolvedValueOnce({ data: { saved: true, previousRevision: 'v1', savedRevision: 'used' } });
      expect((await processor.processAll()).interrupted).toBe(true);
      await new OfflineQueueProcessor(queue, new QueryClient(), () => mockCharge.mock.calls.length < 2).processAll();
      expect(mockCharge.mock.calls[1]).toEqual(mockCharge.mock.calls[0]);
      expect(mockCharge.mock.calls[1][1].p_params).toMatchObject({ request: part.costId, ...selection });
      expect((await setup().processor.processAll()).succeeded).toBe(2);
      expect(mockUpdateItem.mock.calls.map(call => call[3])).toEqual(['used', 'other']);
    });

    it('holds the dependent inventory edit while the preceding charge is retrying', async () => {
      const { queue, processor } = setup();
      queuePart(queue);
      editItem(queue, 'Waiting');
      mockCharge.mockResolvedValueOnce({ error: new Error('Insufficient stock') });
      await processor.processAll();
      expect(mockUpdateItem).not.toHaveBeenCalled();
      expect(queue.getAll().map(item => item.retryCount)).toEqual([1, 0]);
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
