import { openText } from '@/lib/offlineCipher';
import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  OfflineQueueService, type OfflineQueueItemStatus, type OfflineQueueUpdateItem,
} from '@/services/offlineQueueService';
import { buildFieldLevelWorkOrderMerge } from '@/services/offlineQueueWorkOrderUpdate';
import { check } from '@vitest-harness/properties/check';

vi.mock('@/services/offlineBlobStore', () => ({ stageOfflineImages: vi.fn() }));
vi.mock('@/utils/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

const scope = { userId: 'tech-1', organizationId: 'org-1' };
const scopes = [
  scope, { ...scope, userId: 'tech-2' }, { ...scope, organizationId: 'org-2' },
];
const epoch = Date.UTC(2026, 0, 15);
const store = new Map<string, string>();
let sequence = 0;

beforeEach(() => {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
  vi.stubGlobal('crypto', {
    getRandomValues: crypto.getRandomValues.bind(crypto),
    randomUUID: () => '00000000-0000-4000-8000-' + String(++sequence).padStart(12, '0'),
  });
  vi.spyOn(Date, 'now').mockImplementation(() => epoch + sequence);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  store.clear();
});

// A fresh queue per generated case, including each shrink attempt.
function start() {
  store.clear();
  sequence = 0;
  return scopes.map(({ userId, organizationId }) => new OfflineQueueService(userId, organizationId));
}

const edit = fc.record({
  index: fc.integer({ min: 0, max: 2 }),
  title: fc.string({ minLength: 1, maxLength: 35 }),
});
const action = fc.record({
  scopeIndex: fc.integer({ min: 0, max: 2 }), slot: fc.nat({ max: 30 }),
  op: fc.constantFrom('add', 'add', 'processing', 'failed', 'retry', 'recover', 'remove'),
});

interface ModelItem {
  id: string;
  status: OfflineQueueItemStatus;
}

function applyAction(queue: OfflineQueueService, model: ModelItem[], scopeIndex: number,
  op: string, slot: number) {
  if (op === 'add' || model.length === 0) {
    const item = queue.enqueue({
      ...scopes[scopeIndex], type: 'inventory_delete', payload: { itemId: 'part-' + slot },
    });
    model.push({ id: item.id, status: 'pending' });
    return;
  }
  const index = slot % model.length;
  const item = model[index];
  switch (op) {
    case 'processing':
    case 'failed':
      queue.updateStatus(item.id, op);
      item.status = op;
      break;
    case 'remove':
      queue.remove(item.id);
      model.splice(index, 1);
      break;
    case 'recover':
      expect(queue.recoverInterrupted()).toBe(model.filter(m => m.status === 'processing').length);
      for (const m of model) if (m.status === 'processing') m.status = 'pending';
      expect(queue.recoverInterrupted()).toBe(0);
      break;
    case 'retry':
      queue.retryFailedItems();
      for (const m of model) if (m.status === 'failed') m.status = 'pending';
      break;
  }
}

describe('Local queue persistence and replay', () => {
  it('matches a per-account and per-organization model after each transition', () =>
    check(fc.array(action, { minLength: 1, maxLength: 24 }), actions => {
      const queues = start();
      const models: ModelItem[][] = scopes.map(() => []);
      for (const { scopeIndex, op, slot } of actions) {
        applyAction(queues[scopeIndex], models[scopeIndex], scopeIndex, op, slot);
        queues.forEach((queue, index) => {
          const loaded = queue.getAll().map(({ id, status, userId, organizationId }) =>
            ({ id, status, userId, organizationId }));
          expect(loaded).toEqual(models[index].map(item => ({ ...item, ...scopes[index] })));
        });
      }
    }));

  it('retains the first baseline and last edit per work order when compacted repeatedly', () =>
    check(fc.array(edit, { minLength: 2, maxLength: 18 }), edits => {
      const [queue] = start();
      const expected = new Map<string, { first: number; title: string }>();
      edits.forEach(({ index, title }, i) => {
        const workOrderId = 'wo-' + index;
        const payload: OfflineQueueUpdateItem['payload'] = {
          workOrderId, data: { title }, changedFields: ['title'],
          serverUpdatedAt: new Date(epoch + i).toISOString(), serverSnapshot: { title: 'base-' + i },
        };
        queue.enqueue({ ...scope, type: 'work_order_update', payload });
        expected.set(workOrderId, { first: expected.get(workOrderId)?.first ?? i, title });
      });
      queue.compact();
      const once = queue.getAll();
      expect(once).toHaveLength(expected.size);
      for (const [workOrderId, { first, title }] of expected) {
        expect(once).toContainEqual(expect.objectContaining({
          type: 'work_order_update',
          payload: {
            workOrderId, data: { title }, changedFields: ['title'],
            serverUpdatedAt: new Date(epoch + first).toISOString(), serverSnapshot: { title: 'base-' + first },
          },
        }));
      }
      queue.compact();
      expect(queue.getAll()).toEqual(once);
    }));

  it('keeps server changes, omits fields without a baseline and merges independent edits', () =>
    check(fc.record({
      state: fc.constantFrom('same', 'changed', 'unknown'),
      hoursChanged: fc.boolean(),
      title: fc.string({ minLength: 1, maxLength: 70 }),
      hours: fc.integer({ min: 1, max: 10000 }),
      order: fc.boolean(),
    }), ({ state, hoursChanged, title, hours, order }) => {
      const current = {
        updated_at: new Date(epoch).toISOString(), title: state === 'changed' ? 'edited' : 'initial',
        description: 'original', estimated_hours: hoursChanged ? 8 : 4, due_date: null,
        priority: 'medium', due_date_has_time: false, has_pm: false,
      };
      const baseline = state === 'unknown' ? { estimated_hours: 4 } : { title: 'initial', estimated_hours: 4 };
      const fields = order ? ['title', 'estimatedHours'] : ['estimatedHours', 'title'];
      const data = { title, estimatedHours: hours, description: 'not selected' };
      const merged = buildFieldLevelWorkOrderMerge(current, data, fields, baseline, 'wo-1');
      expect(merged.safeUpdate).toEqual({
        ...(state === 'same' ? { title } : {}),
        ...(hoursChanged ? {} : { estimated_hours: hours }),
      });
      expect(merged.conflictingFields).toEqual(fields.filter(f => f === 'title' ? state !== 'same' : hoursChanged));
      const missing = buildFieldLevelWorkOrderMerge(current, data, fields, undefined, 'wo-1');
      expect(missing.safeUpdate).toEqual({});
      expect(missing.conflictingFields).toEqual(fields);
    }));

  it('quarantines valid JSON of the wrong shape without erasing adjacent work', () =>
    check(fc.jsonValue(), value => {
      const [queue] = start();
      const valid = queue.enqueue({ ...scope, type: 'inventory_delete', payload: { itemId: 'part' } });
      const [key] = store.keys();
      store.set(key, JSON.stringify([value, valid, { ...valid, organizationId: 'other' }]));
      expect(queue.getAll()).toEqual([valid]);
      expect(queue.recoveryRequired).toBe(true);
      queue.remove(valid.id);
      expect(JSON.parse(openText(scope.userId, key, store.get(key)!)).quarantined).toHaveLength(2);
    }));

  it('preserves an incomplete final Base64 group until the stored record is restored', () => {
    const [queue] = start();
    const item = queue.enqueue({
      ...scope, type: 'work_order_update', payload: { workOrderId: 'wo-0', data: { title: 'Repair' } },
    });
    const [[key, intact]] = store;
    expect(intact.endsWith('=')).toBe(true);
    const incomplete = intact.slice(0, -1);
    store.set(key, incomplete);
    expect(queue.getAll()).toEqual([]);
    expect(queue.recoveryRequired).toBe(true);
    expect(store.get(key)).toBe(incomplete);
    store.set(key, intact);
    expect(queue.getAll()).toEqual([item]);
    expect(queue.recoveryRequired).toBe(false);
  });

  it('treats a truncated queue as empty on read and recovers when intact bytes are restored', () =>
    check(fc.tuple(edit, fc.nat({ max: 500 })), ([{ index, title }, cut]) => {
      const [queue, other] = start();
      const item = queue.enqueue({
        ...scope, type: 'work_order_update', payload: { workOrderId: 'wo-' + index, data: { title } },
      });
      const [[key, intact]] = store;
      const peer = other.enqueue({ ...scopes[1], type: 'inventory_delete', payload: { itemId: 'part' } });
      const truncated = intact.slice(0, 1 + (cut % (intact.length - 1)));
      store.set(key, truncated);
      expect(queue.getAll()).toEqual([]);
      expect(queue.getCounts()).toEqual({ pending: 0, failed: 0, total: 0 });
      expect(other.getAll()).toEqual([peer]);
      expect(store.get(key)).toBe(truncated);
      store.set(key, intact);
      expect(queue.getAll()).toEqual([item]);
    }));
});
