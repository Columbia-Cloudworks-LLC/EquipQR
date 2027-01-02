import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { sealText } from '@/lib/offlineCipher';
import type { PMChecklistItem } from '@/features/pm-templates/services/preventativeMaintenanceService';
import { OfflineQueueService, OfflineQueuePayloadError } from './offlineQueueService';
import type { OfflineQueueEnqueueInput } from './offlineQueueService';

// Mock sonner toast
vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
    warning: vi.fn(),
    success: vi.fn(),
    info: vi.fn(),
  },
}));

// Mock logger
vi.mock('@/utils/logger', () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  },
}));

const USER_ID = 'user-123';
const ORG_ID = 'org-456';
const STORAGE_KEY = `equipqr_offline_queue_${USER_ID}_${ORG_ID}`;

function createService() {
  return new OfflineQueueService(USER_ID, ORG_ID);
}

function makeCreateInput(overrides?: Partial<OfflineQueueEnqueueInput>): OfflineQueueEnqueueInput {
  return {
    type: 'work_order_create',
    payload: {
      title: 'Fix pump',
      description: 'The pump is broken',
      equipmentId: 'equip-1',
      priority: 'high' as const,
    },
    organizationId: ORG_ID,
    userId: USER_ID,
    ...overrides,
  };
}

function enqueueItems(svc: OfflineQueueService, count: number) {
  return Array.from({ length: count }, () => svc.enqueue(makeCreateInput()));
}

function makeChecklistItem(overrides: Partial<PMChecklistItem> = {}): PMChecklistItem {
  return {
    id: 'item-1',
    title: 'Check oil',
    condition: 1,
    required: true,
    notes: '',
    section: 'Inspection',
    ...overrides,
  };
}

describe('OfflineQueueService', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    localStorage.clear();
  });

  // ── Equipment create dedupe ───────────────────────────────────────────────

  it('persists syncedEquipmentId on the queue item without growing payload', () => {
    const svc = createService();
    const queued = svc.enqueue({
      type: 'equipment_create_full',
      payload: {
        name: 'Excavator', manufacturer: 'Komatsu', model: 'PC200',
        serial_number: 'SN-MARK', status: 'active', location: 'Yard A',
        team_id: 'team-1',
      } as OfflineQueueEnqueueInput['payload'],
      organizationId: ORG_ID,
      userId: USER_ID,
    });

    expect(svc.updateSyncedEquipmentId(queued.id, 'eq-server-99', 'v1')).toBe(true);
    const stored = svc.getById(queued.id);
    expect(stored?.syncedEquipmentId).toBe('eq-server-99');
    expect(stored?.syncedEquipmentRevision).toBe('v1');
    expect(stored?.payloadSizeBytes).toBe(queued.payloadSizeBytes);
    expect(stored?.payload).not.toHaveProperty('syncedEquipmentId');
  });

  it('dedupes an identical pending equipment_create_full enqueue', () => {
    const svc = createService();
    const input: OfflineQueueEnqueueInput = {
      type: 'equipment_create_full',
      payload: {
        name: 'Excavator', manufacturer: 'Komatsu', model: 'PC200',
        serial_number: 'SN-DUP', status: 'active', location: 'Yard A',
        team_id: 'team-1',
      } as OfflineQueueEnqueueInput['payload'],
      organizationId: ORG_ID,
      userId: USER_ID,
    };

    const first = svc.enqueue(input);
    const second = svc.enqueue(input);

    // Second identical submit returns the SAME item; only one row is queued.
    expect(second.id).toBe(first.id);
    expect(svc.getCount()).toBe(1);
  });

  it('still queues a second equipment create that differs (e.g. same serial, different name)', () => {
    const svc = createService();
    const base = {
      manufacturer: 'Komatsu', model: 'PC200', serial_number: 'SN-SHARED',
      status: 'active', location: 'Yard A', team_id: 'team-1',
    };

    svc.enqueue({
      type: 'equipment_create_full',
      payload: { ...base, name: 'Excavator A' } as OfflineQueueEnqueueInput['payload'],
      organizationId: ORG_ID,
      userId: USER_ID,
    });
    svc.enqueue({
      type: 'equipment_create_full',
      payload: { ...base, name: 'Excavator B' } as OfflineQueueEnqueueInput['payload'],
      organizationId: ORG_ID,
      userId: USER_ID,
    });

    // Duplicates are allowed: two distinct intended records both queue.
    expect(svc.getCount()).toBe(2);
  });

  // ── Basic CRUD ──────────────────────────────────────────────────────────

  it('starts with an empty queue', () => {
    const svc = createService();
    expect(svc.getAll()).toEqual([]);
    expect(svc.getCounts()).toEqual({ pending: 0, failed: 0, total: 0 });
  });

  it('getCounts reads the queue once and returns pending, failed, and total', () => {
    const svc = createService();
    const [item1, item2] = enqueueItems(svc, 3);

    svc.updateStatus(item1.id, 'failed', 'Error 1');
    svc.updateStatus(item2.id, 'processing');
    // third item stays pending

    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem');
    getItemSpy.mockClear();

    expect(svc.getCounts()).toEqual({ pending: 1, failed: 1, total: 3 });
    expect(getItemSpy).toHaveBeenCalledTimes(1);

    getItemSpy.mockRestore();
  });

  it('enqueues an item and persists to localStorage', () => {
    const svc = createService();
    const item = svc.enqueue(makeCreateInput());

    expect(item).toBeDefined();
    expect(item.id).toBeDefined();
    expect(item.type).toBe('work_order_create');
    expect(item.status).toBe('pending');
    expect(item.retryCount).toBe(0);
    expect(item.maxRetries).toBe(5);
    expect(item.payloadSizeBytes).toBeGreaterThan(0);

    // Check localStorage
    const raw = localStorage.getItem(STORAGE_KEY);
    expect(raw).toBeTruthy();
    expect(raw).not.toContain('Fix pump');
    expect(raw).not.toContain(item.id);
    const parsed = createService().getAll();
    expect(parsed).toHaveLength(1);
    expect(parsed[0].id).toBe(item.id);
  });

  it('getAll returns all items', () => {
    const svc = createService();
    enqueueItems(svc, 2);

    expect(svc.getAll()).toHaveLength(2);
    expect(svc.getCount()).toBe(2);
  });

  it('removes an item by id', () => {
    const svc = createService();
    const [item] = enqueueItems(svc, 2);

    svc.remove(item.id);
    expect(svc.getCount()).toBe(1);
    expect(svc.getAll().find(i => i.id === item.id)).toBeUndefined();
  });

  it('keeps an assignment until its dependent status is resolved and preserves quarantined work', () => {
    const queue = new OfflineQueueService(USER_ID, ORG_ID);
    const base = { type: 'work_order_status' as const, userId: USER_ID, organizationId: ORG_ID };
    const job = { workOrderId: 'wo-1', serverUpdatedAt: 'v1' };
    const assign = queue.enqueue({ ...base, payload: { ...job, newStatus: 'assigned', assigneeId: USER_ID } });
    const start = queue.enqueue({ ...base, payload: { ...job, newStatus: 'in_progress' } });
    const invalid = { incomplete: 'keep for recovery' };
    localStorage.setItem(STORAGE_KEY, JSON.stringify([assign, start, invalid]));
    queue.updateStatus(assign.id, 'failed');
    queue.discardFailedStatus(assign.id);
    expect(queue.getCount()).toBe(2);
    queue.updateStatus(start.id, 'failed');
    queue.discardFailedStatus(start.id);
    expect(queue.getAll()).toMatchObject([{ id: assign.id, status: 'failed' }]);
    expect(queue.recoveryRequired).toBe(true);
  });

  it('clears all items', () => {
    const svc = createService();
    enqueueItems(svc, 2);

    svc.clear();
    expect(svc.getCount()).toBe(0);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  // ── Status management ───────────────────────────────────────────────────

  it('updateStatus changes item status', () => {
    const svc = createService();
    const item = svc.enqueue(makeCreateInput());

    svc.updateStatus(item.id, 'processing');
    expect(svc.getAll()[0].status).toBe('processing');

    svc.updateStatus(item.id, 'failed', 'Network timeout');
    const updated = svc.getAll()[0];
    expect(updated.status).toBe('failed');
    expect(updated.lastError).toBe('Network timeout');
  });

  it('updateRetry increments retryCount and resets status to pending', () => {
    const svc = createService();
    const item = svc.enqueue(makeCreateInput());

    svc.updateStatus(item.id, 'processing');
    svc.updateRetry(item.id, 1, 'Retry error');

    const updated = svc.getAll()[0];
    expect(updated.retryCount).toBe(1);
    expect(updated.status).toBe('pending');
    expect(updated.lastError).toBe('Retry error');
  });

  it('retryFailedItems resets all failed items to pending', () => {
    const svc = createService();
    const [item1, item2] = enqueueItems(svc, 2);

    svc.updateStatus(item1.id, 'failed', 'Error 1');
    svc.updateStatus(item2.id, 'failed', 'Error 2');

    expect(svc.getCounts()).toEqual({ pending: 0, failed: 2, total: 2 });

    svc.retryFailedItems();

    expect(svc.getCounts()).toEqual({ pending: 2, failed: 0, total: 2 });
    expect(svc.getAll()[0].retryCount).toBe(0);
  });

  // ── Size guards ─────────────────────────────────────────────────────────

  it('rejects payloads exceeding 50KB', () => {
    const svc = createService();
    const largeDescription = 'x'.repeat(60 * 1024); // 60 KB

    expect(() => {
      svc.enqueue(
        makeCreateInput({
          payload: {
            title: 'Large',
            description: largeDescription,
            equipmentId: 'equip-1',
            priority: 'high',
          },
        }),
      );
    }).toThrow(OfflineQueuePayloadError);
  });

  it('has no item-count limit so days of offline work can queue', () => {
    const svc = createService();

    const queued = enqueueItems(svc, 120);

    expect(svc.getAll().map(i => i.id)).toEqual(queued.map(i => i.id));
  });

  function fillToBudget(svc: OfflineQueueService, makeInput: (i: number) => OfflineQueueEnqueueInput) {
    // 45 KB each (plain words, not base64-like); 46 of them sit just under the 2 MB budget.
    // Start with a real encrypted backlog from a previous session. Build
    // the fixture in one write so this test measures the final enqueue,
    // without repeatedly encrypting every intermediate queue under CI.
    const first = svc.enqueue(makeInput(0));
    const items = Array.from({ length: 46 }, (_, i) => {
      const input = makeInput(i);
      return {
        ...first, ...input, id: crypto.randomUUID(), timestamp: first.timestamp + i,
        payloadSizeBytes: new TextEncoder().encode(JSON.stringify(input.payload)).length,
      };
    });
    localStorage.setItem(STORAGE_KEY, sealText(USER_ID, STORAGE_KEY, JSON.stringify(items)));
  }

  it('refuses a new item over the storage budget instead of dropping queued work', () => {
    const svc = createService();
    fillToBudget(svc, i =>
      makeCreateInput({
        payload: { title: `WO ${i}`, description: 'Test', creationPhotoNote: 'word '.repeat(9000), equipmentId: 'equip-1', priority: 'high' },
      }),
    );
    const before = svc.getAll().map(i => i.id);

    expect(() =>
      svc.enqueue(
        makeCreateInput({
          payload: { title: 'One more', description: 'Test', creationPhotoNote: 'word '.repeat(9000), equipmentId: 'equip-1', priority: 'high' },
        }),
      ),
    ).toThrow(OfflineQueuePayloadError);

    expect(svc.getAll().map(i => i.id)).toEqual(before);
  });

  it('folds repeat edits together to make room when the storage budget is hit', () => {
    const svc = createService();
    fillToBudget(svc, i => ({
      type: 'pm_update',
      payload: { pmId: 'pm-1', notes: `${i}-${'word '.repeat(9000)}` },
      organizationId: ORG_ID,
      userId: USER_ID,
    }));

    const newItem = svc.enqueue(
      makeCreateInput({
        payload: { title: 'One more', description: 'Test', creationPhotoNote: 'word '.repeat(9000), equipmentId: 'equip-1', priority: 'high' },
      }),
    );

    const all = svc.getAll();
    expect(all).toHaveLength(2); // one merged pm_update + the new item
    expect(all.some(i => i.id === newItem.id)).toBe(true);
    const merged = all.find(i => i.type === 'pm_update');
    expect((merged?.payload as { notes: string }).notes.startsWith('45-')).toBe(true);
  });

  it('saves sync progress markers on an item at the size limit without moving it', () => {
    const svc = createService();
    const item = svc.enqueue({
      type: 'work_order_note',
      // Within a few bytes of the 50 KB cap once serialized.
      payload: { workOrderId: 'wo-1', content: 'word '.repeat(10230) },
      organizationId: ORG_ID,
      userId: USER_ID,
    });
    const marker = { syncedNoteId: crypto.randomUUID() };

    expect(svc.updatePayload(item.id, marker)).toBe(false); // user edits stay capped
    expect(svc.updatePayload(item.id, marker, { syncBookkeeping: true })).toBe(true);

    expect(svc.getById(item.id)).toMatchObject({ payload: marker, timestamp: item.timestamp });
  });

  // ── Interrupted sync recovery ───────────────────────────────────────────

  it('recoverInterrupted returns processing items to pending without touching others', () => {
    const svc = createService();
    const [stuck, failed, pending] = enqueueItems(svc, 3);
    svc.updateStatus(stuck.id, 'processing');
    svc.updateStatus(failed.id, 'failed', 'boom');

    expect(svc.recoverInterrupted()).toBe(1);

    expect(svc.getById(stuck.id)?.status).toBe('pending');
    expect(svc.getById(failed.id)?.status).toBe('failed');
    expect(svc.getById(pending.id)?.status).toBe('pending');
    expect(svc.recoverInterrupted()).toBe(0);
  });

  // ── Binary data detection ───────────────────────────────────────────────

  it('detects data URIs as binary', () => {
    expect(OfflineQueueService.containsBinaryData('data:image/png;base64,iVBOR')).toBe(true);
    expect(OfflineQueueService.containsBinaryData('data:application/octet-stream;base64,abc')).toBe(true);
  });

  it('detects large base64 blocks as binary', () => {
    const bigBlock = 'A'.repeat(12000);
    expect(OfflineQueueService.containsBinaryData(bigBlock)).toBe(true);
  });

  it('does not flag normal JSON as binary', () => {
    expect(OfflineQueueService.containsBinaryData('{"title":"Fix pump","description":"Broken"}')).toBe(false);
  });

  // ── Scoping ─────────────────────────────────────────────────────────────

  it('scopes data per user + org', () => {
    const svc1 = new OfflineQueueService('user-a', 'org-1');
    const svc2 = new OfflineQueueService('user-b', 'org-1');

    svc1.enqueue(makeCreateInput({ userId: 'user-a', organizationId: 'org-1' }));

    expect(svc1.getCount()).toBe(1);
    expect(svc2.getCount()).toBe(0);
  });

  // ── Resilience ──────────────────────────────────────────────────────────

  it('handles corrupted localStorage gracefully', () => {
    localStorage.setItem(STORAGE_KEY, 'not-json');
    const svc = createService();
    expect(svc.getAll()).toEqual([]);
    expect(() => svc.enqueue(makeCreateInput())).toThrow(OfflineQueuePayloadError);
    expect(localStorage.getItem(STORAGE_KEY)).toBe('not-json');
  });

  it('protects existing changes in place, and refuses to replace damaged ciphertext', () => {
    const item = createService().enqueue(makeCreateInput());
    localStorage.setItem(STORAGE_KEY, JSON.stringify([item]));
    expect(createService().getAll()).toEqual([item]);
    const raw = localStorage.getItem(STORAGE_KEY)!;
    expect(raw).not.toContain('Fix pump');
    const broken = raw.slice(0, 12) + (raw[12] === 'x' ? 'y' : 'x') + raw.slice(13);
    localStorage.setItem(STORAGE_KEY, broken);
    expect(() => createService().enqueue(makeCreateInput())).toThrow(OfflineQueuePayloadError);
    expect(localStorage.getItem(STORAGE_KEY)).toBe(broken);
  });

  // ── Queue compaction ────────────────────────────────────────────────────

  describe('compact()', () => {
    it('merges multiple updates to the same workOrderId', () => {
      const svc = createService();
      svc.enqueue({
        type: 'work_order_update',
        payload: { workOrderId: 'wo-1', data: { title: 'First' }, changedFields: ['title'] },
        organizationId: ORG_ID,
        userId: USER_ID,
      });
      svc.enqueue({
        type: 'work_order_update',
        payload: { workOrderId: 'wo-1', data: { description: 'Updated desc' }, changedFields: ['description'] },
        organizationId: ORG_ID,
        userId: USER_ID,
      });

      expect(svc.getCount()).toBe(2);
      svc.compact();
      expect(svc.getCount()).toBe(1);

      const item = svc.getAll()[0];
      expect(item.type).toBe('work_order_update');
      if (item.type === 'work_order_update') {
        expect(item.payload.data.title).toBe('First');
        expect(item.payload.data.description).toBe('Updated desc');
        expect(item.payload.changedFields).toContain('title');
        expect(item.payload.changedFields).toContain('description');
      }
    });

    it('keeps only the latest status per workOrderId', () => {
      const svc = createService();
      svc.enqueue({
        type: 'work_order_status',
        payload: { workOrderId: 'wo-1', newStatus: 'in_progress' as const },
        organizationId: ORG_ID,
        userId: USER_ID,
      });
      svc.enqueue({
        type: 'work_order_status',
        payload: { workOrderId: 'wo-1', newStatus: 'completed' as const },
        organizationId: ORG_ID,
        userId: USER_ID,
      });

      expect(svc.getCount()).toBe(2);
      svc.compact();
      expect(svc.getCount()).toBe(1);

      const item = svc.getAll()[0];
      expect(item.type).toBe('work_order_status');
      if (item.type === 'work_order_status') {
        expect(item.payload.newStatus).toBe('completed');
      }
    });

    it('keeps a superseded status change that set an assignee', () => {
      const svc = createService();
      svc.enqueue({
        type: 'work_order_status',
        payload: { workOrderId: 'wo-1', newStatus: 'in_progress' as const, assigneeId: 'user-1' },
        organizationId: ORG_ID,
        userId: USER_ID,
      });
      svc.enqueue({
        type: 'work_order_status',
        payload: { workOrderId: 'wo-1', newStatus: 'on_hold' as const },
        organizationId: ORG_ID,
        userId: USER_ID,
      });

      svc.compact();

      const statuses = svc.getAll().map(item =>
        item.type === 'work_order_status' ? [item.payload.newStatus, item.payload.assigneeId] : null,
      );
      expect(statuses).toEqual([
        ['in_progress', 'user-1'],
        ['on_hold', undefined],
      ]);
    });

    it('preserves creates and sorts by timestamp', () => {
      const svc = createService();
      svc.enqueue(makeCreateInput());
      svc.enqueue({
        type: 'work_order_update',
        payload: { workOrderId: 'wo-1', data: { title: 'Updated' } },
        organizationId: ORG_ID,
        userId: USER_ID,
      });

      svc.compact();
      expect(svc.getCount()).toBe(2);
      expect(svc.getAll()[0].type).toBe('work_order_create');
      expect(svc.getAll()[1].type).toBe('work_order_update');
    });

    it('does nothing on a queue with 0-1 items', () => {
      const svc = createService();
      svc.compact(); // empty queue
      expect(svc.getCount()).toBe(0);

      svc.enqueue(makeCreateInput());
      svc.compact(); // single item
      expect(svc.getCount()).toBe(1);
    });

    it('merges multiple equipment updates to the same equipmentId', () => {
      const svc = createService();
      svc.enqueue({
        type: 'equipment_update',
        payload: { equipmentId: 'eq-1', data: { name: 'First' }, changedFields: ['name'] },
        organizationId: ORG_ID,
        userId: USER_ID,
      });
      svc.enqueue({
        type: 'equipment_update',
        payload: { equipmentId: 'eq-1', data: { location: 'Warehouse' }, changedFields: ['location'] },
        organizationId: ORG_ID,
        userId: USER_ID,
      });

      expect(svc.getCount()).toBe(2);
      svc.compact();
      expect(svc.getCount()).toBe(1);

      const item = svc.getAll()[0];
      expect(item.type).toBe('equipment_update');
      if (item.type === 'equipment_update') {
        expect(item.payload.data.name).toBe('First');
        expect(item.payload.data.location).toBe('Warehouse');
      }
    });

    it('keeps only the latest equipment hours per equipmentId', () => {
      const svc = createService();
      svc.enqueue({
        type: 'equipment_hours',
        payload: { equipmentId: 'eq-1', newHours: 100 },
        organizationId: ORG_ID,
        userId: USER_ID,
      });
      svc.enqueue({
        type: 'equipment_hours',
        payload: { equipmentId: 'eq-1', newHours: 150 },
        organizationId: ORG_ID,
        userId: USER_ID,
      });

      expect(svc.getCount()).toBe(2);
      svc.compact();
      expect(svc.getCount()).toBe(1);

      const item = svc.getAll()[0];
      expect(item.type).toBe('equipment_hours');
      if (item.type === 'equipment_hours') {
        expect(item.payload.newHours).toBe(150);
      }
    });

    // ── pm_update compaction ─────────────────────────────────────────────

    it.each(['failed', 'processing'] as const)('keeps a new edit separate from a %s PM write', (status) => {
      const svc = createService();
      const enqueue = (notes: string) => svc.enqueue({
        type: 'pm_update',
        payload: { pmId: 'pm-1', notes, checklistData: [makeChecklistItem()], status: 'in_progress' },
        organizationId: ORG_ID,
        userId: USER_ID,
      });
      const old = enqueue('Old');
      svc.updateRetry(old.id, 4, 'Timeout');
      svc.updateStatus(old.id, 'processing');
      if (status === 'failed') svc.updateStatus(old.id, 'failed', 'Rejected');
      const next = enqueue('Correction');
      svc.compact();
      expect(svc.getAll()).toMatchObject([
        { id: old.id, status, payload: { notes: 'Old' } },
        { id: next.id, status: 'pending', retryCount: 0, payload: { notes: 'Correction' } },
      ]);
    });

    it('merges multiple pm_update items for the same pmId', () => {
      const svc = createService();
      svc.enqueue({
        type: 'pm_update',
        payload: {
          pmId: 'pm-1',
          checklistData: [makeChecklistItem()],
          notes: 'First note',
          status: 'in_progress',
          serverUpdatedAt: '2026-05-01T10:00:00Z',
        },
        organizationId: ORG_ID,
        userId: USER_ID,
      });
      svc.enqueue({
        type: 'pm_update',
        payload: {
          pmId: 'pm-1',
          checklistData: [makeChecklistItem({ condition: 3, notes: 'Updated' })],
          notes: 'Second note',
          status: 'completed',
          completedAt: '2026-05-01T11:00:00Z',
          completedBy: 'user-123',
          serverUpdatedAt: '2026-05-01T10:30:00Z',
        },
        organizationId: ORG_ID,
        userId: USER_ID,
      });

      expect(svc.getCount()).toBe(2);
      svc.compact();
      expect(svc.getCount()).toBe(1);

      const item = svc.getAll()[0];
      expect(item.type).toBe('pm_update');
      if (item.type === 'pm_update') {
        // Latest checklist/notes/status/completion win
        expect(item.payload.checklistData?.[0].condition).toBe(3);
        expect(item.payload.notes).toBe('Second note');
        expect(item.payload.status).toBe('completed');
        expect(item.payload.completedAt).toBe('2026-05-01T11:00:00Z');
        expect(item.payload.completedBy).toBe('user-123');
        // Earliest serverUpdatedAt is kept as 3-way merge anchor
        expect(item.payload.serverUpdatedAt).toBe('2026-05-01T10:00:00Z');
      }
    });

    it('preserves explicit null completedAt/completedBy through compaction', () => {
      const svc = createService();
      svc.enqueue({
        type: 'pm_update',
        payload: {
          pmId: 'pm-2',
          status: 'completed',
          completedAt: '2026-05-01T10:00:00Z',
          completedBy: 'user-123',
        },
        organizationId: ORG_ID,
        userId: USER_ID,
      });
      // Reverting completion — explicitly clears completedAt/completedBy to null
      svc.enqueue({
        type: 'pm_update',
        payload: {
          pmId: 'pm-2',
          status: 'in_progress',
          completedAt: null,
          completedBy: null,
        },
        organizationId: ORG_ID,
        userId: USER_ID,
      });

      svc.compact();
      expect(svc.getCount()).toBe(1);

      const item = svc.getAll()[0];
      expect(item.type).toBe('pm_update');
      if (item.type === 'pm_update') {
        expect(item.payload.status).toBe('in_progress');
        // null must survive compaction — nullish-coalescing (??) would silently
        // revert to the prior non-null value and leave completion metadata stuck.
        expect(item.payload.completedAt).toBeNull();
        expect(item.payload.completedBy).toBeNull();
      }
    });

    it('keeps undefined fields from newer pm_update from overwriting existing values', () => {
      const svc = createService();
      svc.enqueue({
        type: 'pm_update',
        payload: {
          pmId: 'pm-3',
          notes: 'Keep this note',
          status: 'in_progress',
        },
        organizationId: ORG_ID,
        userId: USER_ID,
      });
      // Second update only changes checklist, not notes/status
      svc.enqueue({
        type: 'pm_update',
        payload: {
          pmId: 'pm-3',
          checklistData: [makeChecklistItem({ id: 'item-2', title: 'Check brakes', condition: 2 })],
          // notes and status intentionally omitted (undefined)
        },
        organizationId: ORG_ID,
        userId: USER_ID,
      });

      svc.compact();
      expect(svc.getCount()).toBe(1);

      const item = svc.getAll()[0];
      expect(item.type).toBe('pm_update');
      if (item.type === 'pm_update') {
        // Undefined in newer should not overwrite existing value
        expect(item.payload.notes).toBe('Keep this note');
        expect(item.payload.status).toBe('in_progress');
        // New checklist should be applied
        expect(item.payload.checklistData?.[0].title).toBe('Check brakes');
      }
    });

    it('merges templateId from the latest pm_update when provided', () => {
      const svc = createService();
      svc.enqueue({
        type: 'pm_update',
        payload: {
          pmId: 'pm-T',
          templateId: 'tpl-old',
          status: 'in_progress',
        },
        organizationId: ORG_ID,
        userId: USER_ID,
      });
      svc.enqueue({
        type: 'pm_update',
        payload: {
          pmId: 'pm-T',
          templateId: 'tpl-new',
          checklistData: [makeChecklistItem({ id: 'x', title: 'Item' })],
        },
        organizationId: ORG_ID,
        userId: USER_ID,
      });

      svc.compact();
      expect(svc.getCount()).toBe(1);
      const item = svc.getAll()[0];
      expect(item.type).toBe('pm_update');
      if (item.type === 'pm_update') {
        expect(item.payload.templateId).toBe('tpl-new');
        expect(item.payload.checklistData?.[0].title).toBe('Item');
      }
    });

    it('keeps pm_update items for different pmIds separate', () => {
      const svc = createService();
      svc.enqueue({
        type: 'pm_update',
        payload: { pmId: 'pm-A', notes: 'PM A note', status: 'in_progress' },
        organizationId: ORG_ID,
        userId: USER_ID,
      });
      svc.enqueue({
        type: 'pm_update',
        payload: { pmId: 'pm-B', notes: 'PM B note', status: 'completed' },
        organizationId: ORG_ID,
        userId: USER_ID,
      });

      svc.compact();
      expect(svc.getCount()).toBe(2);

      const items = svc.getAll().filter(i => i.type === 'pm_update');
      const pmIds = items.map(i => i.type === 'pm_update' ? i.payload.pmId : null);
      expect(pmIds).toContain('pm-A');
      expect(pmIds).toContain('pm-B');
    });
  });
});
