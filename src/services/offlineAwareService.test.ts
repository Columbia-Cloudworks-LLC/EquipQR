import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { PMChecklistItem } from '@/features/pm-templates/services/preventativeMaintenanceService';
import type {
  EquipmentCreateData,
  QuickEquipmentCreateData,
} from '@/features/equipment/services/EquipmentService';
import { logger } from '@/utils/logger';
import { OfflineAwareWorkOrderService } from './offlineAwareService';
import { OfflineQueueService, OfflineQueuePayloadError } from './offlineQueueService';
import { stageQueueImageRefs } from './offlineQueueImageRefs';

// ── Mocks ────────────────────────────────────────────────────────────────────

const {
  mockCreate,
  mockSupabaseFrom,
  mockCreatePM,
  mockUpdatePM,
  mockDeletePM,
  mockEquipmentCreate,
  mockEquipmentCreateQuick,
} = vi.hoisted(() => ({
  mockCreate: vi.fn(),
  mockEquipmentCreate: vi.fn(),
  mockEquipmentCreateQuick: vi.fn(),
  mockSupabaseFrom: vi.fn(),
  mockCreatePM: vi.fn(),
  mockUpdatePM: vi.fn(),
  mockDeletePM: vi.fn(),
}));

const mockEquipmentNote = vi.hoisted(() => vi.fn());
vi.mock('@/features/equipment/services/equipmentNotesService', () => ({
  createEquipmentNoteWithImages: mockEquipmentNote,
}));

const detailRpc = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: detailRpc,
    from: (...args: unknown[]) => mockSupabaseFrom(...args),
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'user-1' } } }) },
  },
}));

vi.mock('@/features/work-orders/services/workOrderService', () => ({
  WorkOrderService: vi.fn(function WorkOrderServiceMock() {
    return {
      create: (...args: unknown[]) => mockCreate(...args),
    };
  }),
}));

vi.mock('@/features/equipment/services/EquipmentService', () => ({
  EquipmentService: {
    create: (...args: unknown[]) => mockEquipmentCreate(...args),
    createQuick: (...args: unknown[]) => mockEquipmentCreateQuick(...args),
  },
}));

vi.mock('@/features/pm-templates/services/preventativeMaintenanceService', () => ({
  createPM: (...args: unknown[]) => mockCreatePM(...args),
  updatePM: (...args: unknown[]) => mockUpdatePM(...args),
  deletePM: (...args: unknown[]) => mockDeletePM(...args),
}));

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), warning: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

vi.mock('@/utils/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

vi.mock('./offlineQueueImageRefs', () => ({
  stageQueueImageRefs: vi.fn(async (_userId: string, _orgId: string, files: File[]) =>
    files.map((file, index) => ({
      blobKey: `blob-${index}`,
      fileName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
    })),
  ),
}));

const USER_ID = 'user-123';
const ORG_ID = 'org-456';

function makeCreateData() {
  return {
    title: 'Fix pump',
    description: 'Pump is broken',
    equipmentId: 'equip-1',
    priority: 'high' as const,
  };
}

function jpegFile(name = 'snap.jpg') {
  return new File(['x'], name, { type: 'image/jpeg' });
}

function makeChecklistItem(overrides: Partial<PMChecklistItem> = {}): PMChecklistItem {
  return {
    id: 'item-1',
    title: 'Check fluid',
    condition: null,
    required: true,
    section: 'Fluids',
    ...overrides,
  };
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('OfflineAwareWorkOrderService', () => {
  // Reader to inspect localStorage queue (same key as the service's internal instance)
  let queueReader: OfflineQueueService;

  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    queueReader = new OfflineQueueService(USER_ID, ORG_ID);
  });

  it('N1 preserves note and photo IDs when a connected equipment upload loses its reply', async () => {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
    mockEquipmentNote.mockRejectedValueOnce({ message: 'TypeError: Failed to fetch' });
    const service = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
    const result = await service.createEquipmentNote('unit', 'Oil', 2, false, 120, [jpegFile()]);
    expect(result.queuedOffline).toBe(true);
    const [, , , , , , , noteRequestId, photoIds] = mockEquipmentNote.mock.calls[0];
    expect(noteRequestId).toEqual(expect.any(String));
    expect(photoIds).toEqual([expect.any(String)]);
    expect(queueReader.getAll()).toMatchObject([{
      type: 'equipment_note', payload: { noteRequestId, photoIds, hoursWorked: 2, machineHours: 120 },
    }]);
  });

  describe('createWorkOrder', () => {
    it('queues immediately when navigator.onLine is false (TIER 1 pre-check)', () => {
      // Simulate offline
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true, writable: true });

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const result = svc.createWorkOrder(makeCreateData());

      // Should resolve synchronously (no await needed for queue path)
      return result.then(r => {
        expect(r.queuedOffline).toBe(true);
        expect(r.data).toBeNull();
        expect(r.queueItemId).toBeDefined();
        expect(queueReader.getCount()).toBe(1);

        // Restore
        Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
      });
    });

    it('queues offline work orders with staged creation photos', async () => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true, writable: true });

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const result = await svc.createWorkOrder({ ...makeCreateData(), images: [jpegFile()] });

      expect(result.queuedOffline).toBe(true);
      expect(queueReader.getCount()).toBe(1);
      const item = queueReader.getAll()[0];
      expect(item.type).toBe('work_order_create');
      expect((item.payload as { imageRefs?: unknown[] }).imageRefs).toHaveLength(1);

      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
    });

    it('forwards estimatedHours to WorkOrderService.create()', async () => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });

      mockCreate.mockResolvedValueOnce({
        success: true,
        data: { id: 'wo-new' },
        error: null,
      });

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      await svc.createWorkOrder({ ...makeCreateData(), estimatedHours: 2.5 });

      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({ estimated_hours: 2.5 }),
      );
    });

    it('calls WorkOrderService.create() when online and succeeds', async () => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });

      mockCreate.mockResolvedValueOnce({
        success: true,
        data: { id: 'wo-new' },
        error: null,
      });

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const result = await svc.createWorkOrder(makeCreateData());

      expect(result.queuedOffline).toBe(false);
      expect(result.data).toEqual({ id: 'wo-new' });
      expect(queueReader.getCount()).toBe(0);
    });

    it('queues on network error when online call fails (TIER 2 fallback)', async () => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });

      mockCreate.mockRejectedValueOnce(new TypeError('Failed to fetch'));

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const result = await svc.createWorkOrder(makeCreateData());

      expect(result.queuedOffline).toBe(true);
      expect(queueReader.getCount()).toBe(1);
    });

    it('queues on network error when creation photos are attached', async () => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });

      mockCreate.mockRejectedValueOnce(new TypeError('Failed to fetch'));

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const result = await svc.createWorkOrder({ ...makeCreateData(), images: [jpegFile()] });

      expect(result.queuedOffline).toBe(true);
      expect(queueReader.getCount()).toBe(1);
    });

    it('throws on non-network errors (permission, validation)', async () => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });

      mockCreate.mockResolvedValueOnce({
        success: false,
        data: null,
        error: 'Permission denied',
      });

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);

      await expect(svc.createWorkOrder(makeCreateData())).rejects.toThrow('Permission denied');
      expect(queueReader.getCount()).toBe(0);
    });

    it('always has a queue service — offline pre-check never falls through', async () => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true, writable: true });

      // Queue service is always created internally — never null
      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const result = await svc.createWorkOrder(makeCreateData());

      expect(result.queuedOffline).toBe(true);
      expect(result.data).toBeNull();

      // Verify item is in localStorage
      const raw = localStorage.getItem(`equipqr_offline_queue_${USER_ID}_${ORG_ID}`);
      expect(raw).toBeTruthy();
      expect(raw).not.toContain('work_order_create');
      const items = queueReader.getAll();
      expect(items).toHaveLength(1);
      expect(items[0].type).toBe('work_order_create');

      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
    });
  });

  describe('updateWorkOrder', () => {
    it('queues the original detail request ID when the server response is lost', async () => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
      detailRpc.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      const service = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      expect((await service.updateWorkOrder('wo-1', { title: 'Updated' }, 'v1')).queuedOffline).toBe(true);
      const call = detailRpc.mock.calls[0][1];
      expect(call.p_body).toEqual({ job: 'wo-1', version: 'v1', patch: { title: 'Updated' } });
      expect(queueReader.getAll()).toMatchObject([{ payload: { requestId: call.p_key, serverUpdatedAt: 'v1' } }]);
    });

    it('queues immediately when offline', async () => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true, writable: true });

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const result = await svc.updateWorkOrder('wo-1', { title: 'Updated' });

      expect(result.queuedOffline).toBe(true);
      expect(queueReader.getCount()).toBe(1);

      // Check that changedFields was captured
      const items = queueReader.getAll();
      expect(items[0].type).toBe('work_order_update');

      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
    });

    it('calls supabase directly when online', async () => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });

      mockSupabaseFrom.mockReturnValue({
        update: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnThis(),
            select: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({ data: { id: 'wo-1' }, error: null }),
            }),
          }),
        }),
      });

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const result = await svc.updateWorkOrder('wo-1', { title: 'Updated' });

      expect(result.queuedOffline).toBe(false);
      expect(result.data).toBeTruthy();
    });
  });

  describe('updateStatus', () => {
    it('queues immediately when offline', async () => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true, writable: true });

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const result = await svc.updateStatus('wo-1', 'completed');

      expect(result.queuedOffline).toBe(true);
      expect(queueReader.getCount()).toBe(1);

      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
    });

    it('sends the status payload with completed_date when online', async () => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });

      const eqCalls: Array<[string, string]> = [];
      const filter = {
        eq: vi.fn((column: string, value: string) => {
          eqCalls.push([column, value]);
          return filter;
        }),
        select: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({ data: { id: 'wo-1' }, error: null }),
        }),
      };
      const update = vi.fn().mockReturnValue(filter);
      mockSupabaseFrom.mockReturnValue({ update });

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const result = await svc.updateStatus('wo-1', 'completed');

      expect(result).toEqual({ data: { id: 'wo-1' }, queuedOffline: false });
      expect(update).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'completed', completed_date: expect.any(String) }),
      );
      expect(eqCalls).toEqual([
        ['id', 'wo-1'],
        ['organization_id', ORG_ID],
      ]);
    });

    it('sends assignee_id and acceptance_date online for Assign & Start', async () => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });

      const filter = {
        eq: vi.fn(() => filter),
        select: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({ data: { id: 'wo-1' }, error: null }),
        }),
      };
      const update = vi.fn().mockReturnValue(filter);
      mockSupabaseFrom.mockReturnValue({ update });

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      await svc.updateStatus('wo-1', 'in_progress', undefined, 'user-1');

      expect(update).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'in_progress',
          assignee_id: 'user-1',
          acceptance_date: expect.any(String),
        }),
      );
    });

    it('keeps the exact operation and time if the online acceptance reply is lost', async () => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      detailRpc.mockResolvedValueOnce({ error: { message: 'TypeError: Failed to fetch' } });
      const result = await svc.updateStatus('wo-1', 'assigned', 'v1', USER_ID, { expectedAssigneeId: null });
      expect(result.queuedOffline).toBe(true);
      const [entry] = queueReader.getAll();
      if (entry.type !== 'work_order_status' || !entry.payload.occurredAt) throw new Error('Missing status event');
      expect(entry.payload.requestId).toEqual(expect.any(String));
      expect(detailRpc).toHaveBeenCalledWith('change_order_status_once', {
        p_org: ORG_ID, p_key: entry.payload.requestId, p_body: {
          job: 'wo-1', version: 'v1', acceptance: { expectedAssigneeId: null },
          patch: { status: 'assigned', assignee_id: USER_ID,
            acceptance_date: new Date(entry.payload.occurredAt).toISOString(), completed_date: null },
        },
      });
    });

    it('queues the assignee with the status when offline', async () => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true, writable: true });

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      await svc.updateStatus('wo-1', 'in_progress', '2026-01-01T00:00:00.000Z', 'user-1');

      const [item] = queueReader.getAll();
      expect(item.type).toBe('work_order_status');
      expect(item.payload).toEqual({
        requestId: expect.any(String),
        occurredAt: expect.any(Number),
        workOrderId: 'wo-1',
        newStatus: 'in_progress',
        serverUpdatedAt: '2026-01-01T00:00:00.000Z',
        assigneeId: 'user-1',
      });

      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
    });
  });

  // ── Equipment create ───────────────────────────────────────────────────────

  describe('createEquipmentQuick / createEquipmentFull', () => {
    const quickData: QuickEquipmentCreateData = {
      name: 'Forklift',
      manufacturer: 'Acme',
      model: 'FL-1',
      serial_number: 'SN-1',
      team_id: 'team-1',
    };
    const fullData: EquipmentCreateData = {
      name: 'Forklift',
      manufacturer: 'Acme',
      model: 'FL-1',
      serial_number: 'SN-1',
      installation_date: '2026-01-15',
      location: 'Yard 2',
    };

    it.each([
      ['createEquipmentQuick', 'equipment_create'],
      ['createEquipmentFull', 'equipment_create_full'],
    ] as const)('%s queues %s when offline', async (method, queueType) => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true, writable: true });

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const result =
        method === 'createEquipmentQuick'
          ? await svc.createEquipmentQuick(quickData)
          : await svc.createEquipmentFull(fullData);

      expect(result.queuedOffline).toBe(true);
      expect(queueReader.getAll().map(i => i.type)).toEqual([queueType]);
      expect(mockEquipmentCreate).not.toHaveBeenCalled();
      expect(mockEquipmentCreateQuick).not.toHaveBeenCalled();

      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
    });

    it('createEquipmentQuick calls EquipmentService.createQuick when online', async () => {
      mockEquipmentCreateQuick.mockResolvedValueOnce({ success: true, data: { id: 'eq-1' } });

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const result = await svc.createEquipmentQuick(quickData);

      expect(result).toEqual({ data: { id: 'eq-1' }, queuedOffline: false });
      expect(mockEquipmentCreateQuick).toHaveBeenCalledWith(ORG_ID, quickData, expect.any(String));
      expect(mockEquipmentCreate).not.toHaveBeenCalled();
    });

    it('createEquipmentFull queues equipment_create_full on a network error', async () => {
      mockEquipmentCreate.mockRejectedValueOnce(new TypeError('Failed to fetch'));

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const result = await svc.createEquipmentFull(fullData);

      expect(result.queuedOffline).toBe(true);
      const queued = queueReader.getAll()[0];
      expect(queued.payload).toMatchObject({ requestId: expect.any(String) });
      expect(mockEquipmentCreate).toHaveBeenCalledWith(ORG_ID, fullData, mockEquipmentCreate.mock.calls[0][2]);
      expect(queued.payload).toMatchObject({ requestId: mockEquipmentCreate.mock.calls[0][2] });
      expect(queueReader.getAll().map(i => i.type)).toEqual(['equipment_create_full']);
    });

    it('throws the service error when the online create fails without a network error', async () => {
      mockEquipmentCreate.mockResolvedValueOnce({ success: false, error: 'Duplicate serial number' });

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      await expect(svc.createEquipmentFull(fullData)).rejects.toThrow('Duplicate serial number');
      expect(queueReader.getCount()).toBe(0);
    });
  });

  // ── Enqueue failures ───────────────────────────────────────────────────────

  describe('when the offline queue cannot store an item', () => {
    beforeEach(() => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true, writable: true });
    });

    afterEach(() => {
      vi.restoreAllMocks();
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
    });

    it('P1 submits one complete disable operation and preserves neither half on quota failure', async () => {
      const enqueue = vi.spyOn(OfflineQueueService.prototype, 'enqueue').mockImplementation(() => {
        throw new Error('QuotaExceededError');
      });
      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const inspection = { action: 'remove' as const, id: 'pm-1', status: 'pending', version: 'v1' };
      await expect(svc.updateWorkOrder('wo-1', { hasPM: false }, 'v0', undefined, inspection)).rejects.toThrow('Cannot save offline');
      expect(enqueue).toHaveBeenCalledTimes(1);
      expect(enqueue.mock.calls[0][0]).toMatchObject({
        type: 'work_order_update', payload: { data: { hasPM: false }, inspection, requestId: expect.any(String) },
      });
      expect(queueReader.getAll()).toEqual([]);
    });

    it('replaces an unexpected enqueue error with "Cannot save offline", keeping the cause', async () => {
      const storageError = new Error('QuotaExceededError');
      vi.spyOn(OfflineQueueService.prototype, 'enqueue').mockImplementation(() => {
        throw storageError;
      });

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const failure = await svc.updateStatus('wo-1', 'completed').catch((err: unknown) => err);

      expect(failure).toBeInstanceOf(Error);
      expect((failure as Error).message).toBe('Cannot save offline — please try again when connected.');
      expect((failure as Error).cause).toBe(storageError);
      expect(logger.error).toHaveBeenCalledWith('Failed to enqueue offline status update', storageError);
    });

    it('rethrows payload validation errors unchanged', async () => {
      const validationError = new OfflineQueuePayloadError('Payload too large');
      vi.spyOn(OfflineQueueService.prototype, 'enqueue').mockImplementation(() => {
        throw validationError;
      });

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);

      await expect(svc.deletePM('pm-1', { version: 'v1', status: 'pending' })).rejects.toBe(validationError);
      expect(logger.error).not.toHaveBeenCalled();
    });

    it('treats a photo staging failure like an enqueue failure and queues nothing', async () => {
      const blobError = new Error('IndexedDB unavailable');
      vi.mocked(stageQueueImageRefs).mockRejectedValueOnce(blobError);

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const failure = await svc
        .createWorkOrderNote('wo-1', 'Replaced belt', 1, false, undefined, [jpegFile()])
        .catch((err: unknown) => err);

      expect((failure as Error).message).toBe('Cannot save offline — please try again when connected.');
      expect((failure as Error).cause).toBe(blobError);
      expect(logger.error).toHaveBeenCalledWith('Failed to enqueue offline work order note', blobError);
      expect(queueReader.getCount()).toBe(0);
    });

    it('logs the queued item with its context fields', async () => {
      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const result = await svc.updateStatus('wo-1', 'on_hold');

      expect(logger.info).toHaveBeenCalledWith('Work order status queued offline', {
        queueItemId: result.queueItemId,
        workOrderId: 'wo-1',
        newStatus: 'on_hold',
      });
    });
  });

  // ── PM init ────────────────────────────────────────────────────────────────

  describe('initPM', () => {
    const pmInput = {
      workOrderId: 'wo-abc',
      equipmentId: 'equip-abc',
      templateId: 'tmpl-1',
      checklistData: [makeChecklistItem()],
      notes: 'Initial notes',
    };

    it('queues immediately when navigator.onLine is false (TIER 1 pre-check)', async () => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true, writable: true });

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const result = await svc.initPM(pmInput);

      expect(result.queuedOffline).toBe(true);
      expect(result.data).toBeNull();
      expect(result.queueItemId).toBeDefined();
      expect(queueReader.getCount()).toBe(1);
      const items = queueReader.getAll();
      expect(items[0].type).toBe('pm_init');
      expect(items[0].payload).toMatchObject({
        workOrderId: 'wo-abc',
        equipmentId: 'equip-abc',
        templateId: 'tmpl-1',
      });

      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
    });

    it('returns PM data directly when online and createPM succeeds', async () => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
      const fakePM = { id: 'pm-1', work_order_id: 'wo-abc', status: 'in_progress' };
      mockCreatePM.mockResolvedValueOnce(fakePM);

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const result = await svc.initPM(pmInput);

      expect(result.queuedOffline).toBe(false);
      expect(result.data).toEqual(fakePM);
      expect(queueReader.getCount()).toBe(0);
    });

    it('queues on network error when online call fails (TIER 2 fallback)', async () => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
      mockCreatePM.mockRejectedValueOnce(new TypeError('Failed to fetch'));

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const result = await svc.initPM(pmInput);

      expect(result.queuedOffline).toBe(true);
      expect(result.data).toBeNull();
      expect(queueReader.getCount()).toBe(1);
      const items = queueReader.getAll();
      expect(items[0].type).toBe('pm_init');

      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
    });

    it('throws on non-network errors (does not queue)', async () => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
      mockCreatePM.mockRejectedValueOnce(new Error('Permission denied'));

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      await expect(svc.initPM(pmInput)).rejects.toThrow('Permission denied');
      expect(queueReader.getCount()).toBe(0);
    });

    it('queues pm_init when workOrderId is an offline placeholder', async () => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true, writable: true });

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const result = await svc.initPM({ ...pmInput, workOrderId: 'offline-placeholder-123' });

      expect(result.queuedOffline).toBe(true);
      expect(queueReader.getCount()).toBe(1);

      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
    });

    it('throws when createPM returns null (unexpected null response)', async () => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
      mockCreatePM.mockResolvedValueOnce(null);

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      await expect(svc.initPM(pmInput)).rejects.toThrow('Failed to create PM');
      expect(queueReader.getCount()).toBe(0);
    });
  });

  // ── PM update ──────────────────────────────────────────────────────────────

  describe('updatePM', () => {
    const pmId = 'pm-xyz';
    const updateData = {
      checklistData: [makeChecklistItem({ condition: 1 })],
      notes: 'Updated notes',
      status: 'in_progress' as const,
    };
    const serverUpdatedAt = '2026-05-01T10:00:00Z';

    it('queues immediately when navigator.onLine is false (TIER 1 pre-check)', async () => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true, writable: true });

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const result = await svc.updatePM(pmId, updateData, serverUpdatedAt);

      expect(result.queuedOffline).toBe(true);
      expect(result.data).toBeNull();
      expect(result.queueItemId).toBeDefined();
      expect(queueReader.getCount()).toBe(1);
      const items = queueReader.getAll();
      expect(items[0].type).toBe('pm_update');
      expect(items[0].payload).toMatchObject({
        pmId,
        serverUpdatedAt,
        notes: 'Updated notes',
      });

      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
    });

    it('returns updated PM data directly when online and updatePM succeeds', async () => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
      const fakePM = { id: pmId, status: 'in_progress', notes: 'Updated notes' };
      mockUpdatePM.mockResolvedValueOnce(fakePM);

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const result = await svc.updatePM(pmId, updateData, serverUpdatedAt);
      expect(mockUpdatePM).toHaveBeenCalledWith(pmId, updateData, ORG_ID, serverUpdatedAt);

      expect(result.queuedOffline).toBe(false);
      expect(result.data).toEqual(fakePM);
      expect(queueReader.getCount()).toBe(0);
    });

    it('queues on network error when online call fails (TIER 2 fallback)', async () => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
      mockUpdatePM.mockRejectedValueOnce(new TypeError('Failed to fetch'));

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const result = await svc.updatePM(pmId, updateData, serverUpdatedAt);

      expect(result.queuedOffline).toBe(true);
      expect(result.data).toBeNull();
      expect(queueReader.getCount()).toBe(1);
      const items = queueReader.getAll();
      expect(items[0].type).toBe('pm_update');

      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
    });

    it('throws on non-network errors (does not queue)', async () => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
      mockUpdatePM.mockRejectedValueOnce(new Error('Forbidden'));

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      await expect(svc.updatePM(pmId, updateData)).rejects.toThrow('Forbidden');
      expect(queueReader.getCount()).toBe(0);
    });

    it('queues without serverUpdatedAt (optional field defaults to undefined)', async () => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true, writable: true });

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const result = await svc.updatePM(pmId, updateData);

      expect(result.queuedOffline).toBe(true);
      const items = queueReader.getAll();
      expect(items[0].type).toBe('pm_update');
      expect(items[0].payload).toMatchObject({ pmId });
      if (items[0].type === 'pm_update') {
        expect(items[0].payload.serverUpdatedAt).toBeUndefined();
      }

      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
    });

    it('throws when updatePM returns null (unexpected null response)', async () => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
      mockUpdatePM.mockResolvedValueOnce(null);

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      await expect(svc.updatePM(pmId, updateData)).rejects.toThrow('Failed to update PM');
      expect(queueReader.getCount()).toBe(0);
    });
  });

  // ── PM delete ──────────────────────────────────────────────────────────────

  describe('deletePM', () => {
    const pmId = 'pm-delete-1';

    it('queues immediately when navigator.onLine is false (TIER 1 pre-check)', async () => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true, writable: true });

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const result = await svc.deletePM(pmId, { version: 'v1', status: 'pending' });

      expect(result.queuedOffline).toBe(true);
      expect(result.data).toBeNull();
      expect(result.queueItemId).toBeDefined();
      expect(queueReader.getCount()).toBe(1);
      const items = queueReader.getAll();
      expect(items[0].type).toBe('pm_delete');
      expect(items[0].payload).toMatchObject({ pmId });

      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
    });

    it('returns success when online deletePM succeeds', async () => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
      mockDeletePM.mockResolvedValueOnce(true);

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const result = await svc.deletePM(pmId, { version: 'v1', status: 'pending' });

      expect(result.queuedOffline).toBe(false);
      expect(result.data).toBeNull();
      expect(queueReader.getCount()).toBe(0);
    });

    it('queues on network error when online deletePM fails (TIER 2 fallback)', async () => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
      mockDeletePM.mockRejectedValueOnce(new TypeError('Failed to fetch'));

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      const result = await svc.deletePM(pmId, { version: 'v1', status: 'pending' });

      expect(result.queuedOffline).toBe(true);
      expect(result.data).toBeNull();
      expect(queueReader.getCount()).toBe(1);
      const items = queueReader.getAll();
      expect(items[0].type).toBe('pm_delete');
      expect(items[0].payload).toMatchObject({ pmId });
    });

    it('throws on non-network errors (does not queue)', async () => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
      mockDeletePM.mockRejectedValueOnce(new Error('Forbidden'));

      const svc = new OfflineAwareWorkOrderService(ORG_ID, USER_ID);
      await expect(svc.deletePM(pmId, { version: 'v1', status: 'pending' })).rejects.toThrow('Forbidden');
      expect(queueReader.getCount()).toBe(0);
    });
  });
});
