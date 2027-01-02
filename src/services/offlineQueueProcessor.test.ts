import { SyncConflictError } from './SyncConflictError';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { OfflineQueueProcessor } from './offlineQueueProcessor';
import { OfflineQueueService } from './offlineQueueService';
import type { OfflineQueueItem } from './offlineQueueService';
import type { EquipmentCreateData } from '@/features/equipment/services/EquipmentService';
import { QueryClient } from '@tanstack/react-query';

// ── Mock setup ─────────────────────────────────────────────────────────
const { mockCreate, mockSupabaseAuth, mockSupabaseFrom, mockGetSession, mockRefreshSession, mockGetUser } = vi.hoisted(() => ({
  mockCreate: vi.fn(),
  mockSupabaseAuth: vi.fn(),
  mockSupabaseFrom: vi.fn(),
  mockGetSession: vi.fn(),
  mockRefreshSession: vi.fn(),
  mockGetUser: vi.fn(),
}));

const detailRpc = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: detailRpc,
    from: (...args: unknown[]) => mockSupabaseFrom(...args),
    auth: {
      getClaims: () => mockSupabaseAuth(),
      getUser: () => mockGetUser(),
      getSession: () => mockGetSession(),
      refreshSession: () => mockRefreshSession(),
    },
  },
}));

vi.mock('@/features/work-orders/services/workOrderService', () => ({
  WorkOrderService: vi.fn(function WorkOrderServiceMock() {
    return {
      create: (...args: unknown[]) => mockCreate(...args),
    };
  }),
}));

// ── Equipment & notes mocks ──────────────────────────────────────────────
const {
  mockEquipmentCreateQuick,
  mockEquipmentCreate,
  mockEquipmentUpdate,
  mockUpdateWorkingHours,
  mockCreateEquipmentNote,
  mockCreateWorkOrderNote,
  mockDeletePM,
  mockCreatePM,
  mockUploadWorkOrderNoteImage,
  mockUploadEquipmentNoteImage,
  mockSetWorkOrderPrimaryImage,
  mockLoadQueueItemImageFiles,
} = vi.hoisted(() => ({
  mockUploadWorkOrderNoteImage: vi.fn(),
  mockUploadEquipmentNoteImage: vi.fn(),
  mockSetWorkOrderPrimaryImage: vi.fn(),
  mockLoadQueueItemImageFiles: vi.fn(),
  mockCreatePM: vi.fn(),
  mockEquipmentCreateQuick: vi.fn(),
  mockEquipmentCreate: vi.fn(),
  mockEquipmentUpdate: vi.fn(),
  mockUpdateWorkingHours: vi.fn(),
  mockCreateEquipmentNote: vi.fn(),
  mockCreateWorkOrderNote: vi.fn(),
  mockDeletePM: vi.fn(),
}));

vi.mock('@/features/equipment/services/EquipmentService', () => ({
  EquipmentService: {
    createQuick: (...args: unknown[]) => mockEquipmentCreateQuick(...args),
    create: (...args: unknown[]) => mockEquipmentCreate(...args),
    update: (...args: unknown[]) => mockEquipmentUpdate(...args),
  },
}));

const mockInsertOfflineScan = vi.fn();
vi.mock('@/features/equipment/services/equipmentQRPermissions', () => ({
  insertOfflineScan: (...args: unknown[]) => mockInsertOfflineScan(...args),
}));

vi.mock('@/features/equipment/services/equipmentWorkingHoursService', () => ({
  updateEquipmentWorkingHours: (...args: unknown[]) => mockUpdateWorkingHours(...args),
}));

vi.mock('@/features/equipment/services/equipmentNotesService', () => ({
  createEquipmentNoteWithImages: (...args: unknown[]) => mockCreateEquipmentNote(...args),
  uploadEquipmentNoteImage: (...args: unknown[]) => mockUploadEquipmentNoteImage(...args),
}));

vi.mock('@/features/work-orders/services/workOrderNotesService', () => ({
  createWorkOrderNoteWithImages: (...args: unknown[]) => mockCreateWorkOrderNote(...args),
  uploadWorkOrderNoteImage: (...args: unknown[]) => mockUploadWorkOrderNoteImage(...args),
  setWorkOrderPrimaryImage: (...args: unknown[]) => mockSetWorkOrderPrimaryImage(...args),
}));

vi.mock('@/features/pm-templates/services/preventativeMaintenanceService', async () => {
  const actual = await vi.importActual<typeof import('@/features/pm-templates/services/preventativeMaintenanceService')>(
    '@/features/pm-templates/services/preventativeMaintenanceService',
  );
  return {
    ...actual,
    deletePM: (...args: unknown[]) => mockDeletePM(...args),
    createPM: (...args: unknown[]) => mockCreatePM(...args),
  };
});

const loadTemplate = vi.hoisted(() => vi.fn());
vi.mock('@/features/pm-templates/services/pmChecklistTemplatesService', () => ({
  pmChecklistTemplatesService: { getTemplate: loadTemplate },
}));

vi.mock('@/services/offlineQueueProcessorImages', () => ({
  loadQueueItemImageFiles: (...args: unknown[]) => mockLoadQueueItemImageFiles(...args),
  cleanupQueueItemBlobs: vi.fn(async () => undefined),
}));

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), warning: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

vi.mock('@/utils/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

const USER_ID = 'user-123';
const ORG_ID = 'org-456';
const STORAGE_KEY = `equipqr_offline_queue_${USER_ID}_${ORG_ID}`;

function createPendingItem(overrides?: Partial<OfflineQueueItem>): OfflineQueueItem {
  return {
    id: crypto.randomUUID(),
    type: 'work_order_create',
    payload: {
      title: 'Fix pump',
      description: 'The pump is broken',
      equipmentId: 'equip-1',
      priority: 'high' as const,
    },
    organizationId: ORG_ID,
    userId: USER_ID,
    timestamp: Date.now(),
    retryCount: 0,
    maxRetries: 5,
    status: 'pending' as const,
    payloadSizeBytes: 100,
    ...overrides,
  } as OfflineQueueItem;
}

function makeEquipmentCreatePayload(
  overrides: Partial<EquipmentCreateData> = {},
): EquipmentCreateData {
  return {
    name: 'Excavator',
    manufacturer: 'Komatsu',
    model: 'PC200',
    serial_number: 'SN-002',
    team_id: 'team-1',
    status: 'active',
    location: 'Yard A',
    notes: null,
    assigned_location_city: null,
    assigned_location_country: null,
    assigned_location_lat: null,
    assigned_location_lng: null,
    assigned_location_state: null,
    assigned_location_street: null,
    custom_attributes: null,
    customer_id: null,
    default_pm_template_id: null,
    image_url: null,
    import_id: null,
    installation_date: '2026-01-01',
    last_known_location: null,
    last_maintenance: null,
    last_maintenance_work_order_id: null,
    use_team_location: false,
    warranty_expiration: null,
    working_hours: 0,
    ...overrides,
  };
}

describe('OfflineQueueProcessor', () => {
  let queueService: OfflineQueueService;
  let queryClient: QueryClient;
  let processor: OfflineQueueProcessor;

  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();

    queueService = new OfflineQueueService(USER_ID, ORG_ID);
    queryClient = new QueryClient();
    processor = new OfflineQueueProcessor(queueService, queryClient);

    // Defaults: valid session + valid user
    mockGetSession.mockResolvedValue({ data: { session: { access_token: 'tok', user: { id: USER_ID } } } });
    mockSupabaseAuth.mockResolvedValue({ data: { claims: { sub: USER_ID } }, error: null });
    // One File per requested photo ref, named after its blob key.
    mockLoadQueueItemImageFiles.mockImplementation(
      async (_userId: string, _orgId: string, refs: Array<{ blobKey: string }> = []) =>
        refs.map(ref => new File(['x'], `${ref.blobKey}.jpg`, { type: 'image/jpeg' })),
    );
  });

  // ── Basic processing ───────────────────────────────────────────────────

  it('returns zero counts for an empty queue', async () => {
    const result = await processor.processAll();
    expect(result).toEqual({ succeeded: 0, failed: 0, remaining: 0, conflicts: [], interrupted: false });
  });

  it('processes a work_order_create item successfully', async () => {
    queueService.enqueue({
      type: 'work_order_create',
      payload: { title: 'Fix pump', description: 'Broken', equipmentId: 'equip-1', priority: 'high' },
      organizationId: ORG_ID,
      userId: USER_ID,
    });

    mockCreate.mockResolvedValueOnce({ success: true, data: { id: 'new-wo-1' }, error: null });

    const result = await processor.processAll();

    expect(result.succeeded).toBe(1);
    expect(result.failed).toBe(0);
    expect(queueService.getCount()).toBe(0);
  });

  it('handles a failed create and increments retryCount', async () => {
    queueService.enqueue({
      type: 'work_order_create',
      payload: { title: 'Fix pump', description: 'Broken', equipmentId: 'equip-1', priority: 'high' },
      organizationId: ORG_ID,
      userId: USER_ID,
    });

    mockCreate.mockResolvedValueOnce({ success: false, data: null, error: 'Server error' });

    const result = await processor.processAll();

    expect(result.succeeded).toBe(0);
    expect(result.failed).toBe(0); // Not exhausted yet

    const remaining = queueService.getAll();
    expect(remaining).toHaveLength(1);
    expect(remaining[0].retryCount).toBe(1);
    expect(remaining[0].status).toBe('pending');
  });

  it('marks item as failed after exhausting retries', async () => {
    const item = createPendingItem({ retryCount: 4, maxRetries: 5 });
    localStorage.setItem(STORAGE_KEY, JSON.stringify([item]));

    mockCreate.mockResolvedValueOnce({ success: false, data: null, error: 'Persistent error' });

    const result = await processor.processAll();

    expect(result.failed).toBe(1);
    const all = queueService.getAll();
    expect(all[0].status).toBe('failed');
    expect(all[0].lastError).toBeTruthy();
  });

  it('processes work_order_update items via supabase with organization scoping', async () => {
    const item = createPendingItem({
      type: 'work_order_update',
      payload: { workOrderId: 'wo-123', serverUpdatedAt: 'v1', data: { title: 'Updated title' } },
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify([item]));

    detailRpc.mockResolvedValueOnce({ data: { id: 'wo-123', updated_at: 'v2', advance: true }, error: null });
    expect((await processor.processAll()).succeeded).toBe(1);
    expect(detailRpc).toHaveBeenCalledWith('edit_work_order_once', {
      p_org: ORG_ID, p_key: item.id,
      p_body: { job: 'wo-123', version: 'v1', patch: { title: 'Updated title' } },
    });
  });

  it('processes work_order_status with the organization, event and revision it reviewed', async () => {
    const item = createPendingItem({
      type: 'work_order_status',
      payload: { workOrderId: 'wo-123', serverUpdatedAt: 'v1', newStatus: 'completed' },
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify([item]));
    detailRpc.mockResolvedValueOnce({ data: { id: 'wo-123', updated_at: 'v2' } });
    expect((await processor.processAll()).succeeded).toBe(1);
    expect(detailRpc).toHaveBeenCalledWith('change_order_status_once', {
      p_org: ORG_ID, p_key: item.id, p_body: {
        job: 'wo-123', version: 'v1', patch: { status: 'completed', completed_date: new Date(item.timestamp).toISOString() },
      },
    });
  });

  it('replays work_order_status with the same columns as an online status change', async () => {
    const item = createPendingItem({
      type: 'work_order_status',
      payload: { workOrderId: 'wo-123', serverUpdatedAt: 'v1', newStatus: 'in_progress', assigneeId: 'user-9' },
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify([item]));
    detailRpc.mockResolvedValueOnce({ data: { id: 'wo-123', updated_at: 'v2' } });
    expect((await processor.processAll()).succeeded).toBe(1);
    expect(detailRpc.mock.calls.at(-1)?.[1].p_body.patch).toEqual({
      status: 'in_progress', assignee_id: 'user-9', acceptance_date: new Date(item.timestamp).toISOString(), completed_date: null,
    });
  });

  it.each([
    ['accepted', 'acceptance_date'],
    ['completed', 'completed_date'],
  ] as const)('keeps the offline %s time when replay happens on a later day', async (newStatus, field) => {
    const savedAt = '2026-01-01T23:58:00.000Z';
    const item = createPendingItem({
      type: 'work_order_status',
      payload: { workOrderId: 'wo-123', serverUpdatedAt: 'v1', newStatus, occurredAt: Date.parse(savedAt) },
      timestamp: Date.parse(savedAt) + 5000,
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify([item]));
    detailRpc.mockResolvedValueOnce({ data: { id: 'wo-123', updated_at: 'v2' } });
    expect(await processor.processAll()).toMatchObject({ succeeded: 1, failed: 0 });
    const body = detailRpc.mock.calls.at(-1)?.[1].p_body;
    expect(body).toMatchObject({ version: 'v1', patch: { status: newStatus, [field]: savedAt } });
    expect(body.patch).not.toHaveProperty('updated_at');
  });

  it('invalidates query caches after successful sync', async () => {
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    queueService.enqueue({
      type: 'work_order_create',
      payload: { title: 'Fix pump', description: 'Broken', equipmentId: 'equip-1', priority: 'high' },
      organizationId: ORG_ID,
      userId: USER_ID,
    });

    mockCreate.mockResolvedValueOnce({ success: true, data: { id: 'new-wo-1' }, error: null });

    await processor.processAll();

    expect(invalidateSpy).toHaveBeenCalled();
    const calls = invalidateSpy.mock.calls.map(c => c[0]);
    const queryKeys = calls.map(c => (c as { queryKey: unknown[] }).queryKey);
    expect(queryKeys.some(k => Array.isArray(k) && k.includes(ORG_ID))).toBe(true);
  });

  it('processes items sequentially in FIFO order', async () => {
    const executionOrder: string[] = [];

    const item1 = createPendingItem({
      payload: { title: 'First', description: 'First item', equipmentId: 'equip-1', priority: 'low' },
    });
    const item2 = createPendingItem({
      payload: { title: 'Second', description: 'Second item', equipmentId: 'equip-2', priority: 'high' },
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify([item1, item2]));

    mockCreate
      .mockImplementationOnce(async (data: Record<string, unknown>) => {
        executionOrder.push(data.title as string);
        return { success: true, data: { id: 'wo-1' }, error: null };
      })
      .mockImplementationOnce(async (data: Record<string, unknown>) => {
        executionOrder.push(data.title as string);
        return { success: true, data: { id: 'wo-2' }, error: null };
      });

    await processor.processAll();

    expect(executionOrder).toEqual(['First', 'Second']);
  });

  it('uses local claims instead of getUser for work_order_create identity', async () => {
    queueService.enqueue({
      type: 'work_order_create',
      payload: { title: 'Fix pump', description: 'Broken', equipmentId: 'equip-1', priority: 'high' },
      organizationId: ORG_ID,
      userId: USER_ID,
    });
    mockCreate.mockResolvedValueOnce({ success: true, data: { id: 'wo-1' }, error: null });

    const result = await processor.processAll();

    expect(result.succeeded).toBe(1);
    expect(mockGetUser).not.toHaveBeenCalled();
    expect(mockSupabaseAuth).toHaveBeenCalled();
    expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({ created_by: USER_ID }));
  });

  // ── Session refresh ────────────────────────────────────────────────────

  it('stops before replay if another user signs in during sync', async () => {
    const item = createPendingItem();
    localStorage.setItem(STORAGE_KEY, JSON.stringify([item]));
    mockGetSession.mockResolvedValueOnce({ data: { session: { user: { id: USER_ID } } } })
      .mockResolvedValueOnce({ data: { session: { user: { id: 'other' } } } });
    expect((await processor.processAll()).interrupted).toBe(true);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(queueService.getPendingCount()).toBe(1);
  });

  it('refreshes session when getSession returns null', async () => {
    mockGetSession.mockResolvedValueOnce({ data: { session: null } });
    mockRefreshSession.mockResolvedValueOnce({ data: { session: { user: { id: USER_ID } } }, error: null });

    queueService.enqueue({
      type: 'work_order_create',
      payload: { title: 'Fix pump', description: 'Broken', equipmentId: 'equip-1', priority: 'high' },
      organizationId: ORG_ID,
      userId: USER_ID,
    });
    mockCreate.mockResolvedValueOnce({ success: true, data: { id: 'wo-1' }, error: null });

    const result = await processor.processAll();
    expect(mockRefreshSession).toHaveBeenCalled();
    expect(result.succeeded).toBe(1);
  });

  it('returns early when session refresh fails', async () => {
    mockGetSession.mockResolvedValueOnce({ data: { session: null } });
    mockRefreshSession.mockResolvedValueOnce({ error: new Error('Refresh failed') });

    queueService.enqueue({
      type: 'work_order_create',
      payload: { title: 'Fix pump', description: 'Broken', equipmentId: 'equip-1', priority: 'high' },
      organizationId: ORG_ID,
      userId: USER_ID,
    });

    const result = await processor.processAll();
    expect(result.succeeded).toBe(0);
    expect(result.remaining).toBeGreaterThan(0);
    // Item should still be in the queue
    expect(queueService.getCount()).toBe(1);
  });

  // ── Conflict detection (status) ────────────────────────────────────────

  it.each([true, false])('W2 checks submitted status, assignee and revision on replay, match=%s', async (match) => {
    const item = createPendingItem({ type: 'work_order_status', payload: {
      workOrderId: 'wo-123', serverUpdatedAt: 'v1', newStatus: 'assigned', assigneeId: USER_ID,
      acceptance: { expectedAssigneeId: null },
    } });
    localStorage.setItem(STORAGE_KEY, JSON.stringify([item]));
    detailRpc.mockResolvedValueOnce({ data: match ? { id: 'wo-123', updated_at: 'v2' } : null });
    const result = await processor.processAll();
    expect(detailRpc).toHaveBeenCalledWith('change_order_status_once', expect.objectContaining({
      p_org: ORG_ID, p_body: expect.objectContaining({
        job: 'wo-123', version: 'v1', acceptance: { expectedAssigneeId: null },
        patch: expect.objectContaining({ status: 'assigned', assignee_id: USER_ID }),
      }),
    }));
    expect(result.succeeded).toBe(Number(match));
    if (!match) {
      expect(result.conflicts[0].type).toBe('status_conflict');
      expect(queueService.getAll()[0].status).toBe('failed');
    }
  });

  it.each(['closed tab', 'lost connection', 'another edit', 'first attempt'] as const)(
    'checks the exact saved assignment only after an interrupted write (%s)', async scenario => {
      const item = createPendingItem({
        type: 'work_order_status', status: scenario === 'first attempt' ? 'pending' : 'processing',
        payload: { workOrderId: 'wo-123', serverUpdatedAt: 'v1', newStatus: 'assigned', assigneeId: USER_ID },
      });
      localStorage.setItem(STORAGE_KEY, JSON.stringify([item]));
      if (scenario === 'lost connection') queueService.releaseToPending(item.id);

      const matched = scenario === 'closed tab' || scenario === 'lost connection';
      detailRpc.mockResolvedValueOnce({ data: null });
      const read = {
        select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: matched ? { id: 'wo-123' } : null }),
      };
      mockSupabaseFrom.mockReturnValue(read);
      const result = await processor.processAll();
      expect(detailRpc.mock.calls.at(-1)?.[1].p_body.version).toBe('v1');
      expect(result.succeeded).toBe(Number(matched));
      expect(result.conflicts).toHaveLength(matched ? 0 : 1);
      expect(queueService.getCount()).toBe(matched ? 0 : 1);
      if (scenario === 'first attempt') {
        expect(read.select).not.toHaveBeenCalled();
      } else {
        expect(read.select).toHaveBeenCalledWith('id');
        expect(read.eq).toHaveBeenCalledWith('id', 'wo-123');
        expect(read.eq).toHaveBeenCalledWith('organization_id', ORG_ID);
        expect(read.eq).toHaveBeenCalledWith('status', 'assigned');
        expect(read.eq).toHaveBeenCalledWith('assignee_id', USER_ID);
        expect(read.eq).toHaveBeenCalledWith('acceptance_date', new Date(item.timestamp).toISOString());
        expect(read.is).toHaveBeenCalledWith('completed_date', null);
      }
    },
  );

  it('keeps a stale status without an event time for review after a crash', async () => {
    const item = createPendingItem({
      type: 'work_order_status', status: 'processing',
      payload: { workOrderId: 'wo-123', serverUpdatedAt: 'v1', newStatus: 'on_hold' },
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify([item]));
    detailRpc.mockResolvedValueOnce({ data: null });
    const result = await processor.processAll();
    expect(result.conflicts).toHaveLength(1);
    expect(mockSupabaseFrom).not.toHaveBeenCalled();
  });

  describe('offline accept and start', () => {
    function queueBoth() {
      const base = { type: 'work_order_status' as const, organizationId: ORG_ID, userId: USER_ID };
      const job = { workOrderId: 'wo-123', serverUpdatedAt: 'v1' };
      queueService.enqueue({ ...base, payload: {
        ...job, newStatus: 'assigned', assigneeId: USER_ID, acceptance: { expectedAssigneeId: null },
      } });
      queueService.enqueue({ ...base, payload: { ...job, newStatus: 'in_progress' } });
    }

    function server() {
      let revision = 'v1';
      let expected: string | undefined;
      const writes = vi.fn();
      const query = {
        update: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(),
        eq(column: string, value: string) {
          if (column === 'updated_at') expected = value;
          return query;
        },
        async single() {
          return { data: { updated_at: revision, description: 'original' }, error: null };
        },
        async maybeSingle() {
          writes(expected);
          if (expected !== revision) return { data: null, error: null };
          revision = revision === 'v1' ? 'v2' : 'v3';
          return { data: { id: 'wo-123', updated_at: revision }, error: null };
        },
      };
      const receipts = new Map<string, { id: string; updated_at: string; advance: boolean }>();
      detailRpc.mockImplementation(async (_name, { p_key, p_body, p_merge }) => {
        if (receipts.has(p_key)) return { data: receipts.get(p_key), error: null };
        const version = p_merge?.version ?? p_body.version;
        // Status checks its version on UPDATE. Detail edits lock and compare first.
        if (_name !== 'change_order_status_once' && version !== revision) return { data: null, error: null };
        query.eq('updated_at', version);
        const { data } = await query.maybeSingle();
        if (!data) return { data: null, error: null };
        const receipt = { ...data, advance: !p_merge };
        receipts.set(p_key, receipt);
        return { data: receipt, error: null };
      });
      mockSupabaseFrom.mockReturnValue(query);
      return { writes, query, dispatchEdit: () => { revision = 'dispatcher'; } };
    }

    it('honors Leave Unassigned while checking the previous assignee and revision', async () => {
      queueService.enqueue({
        type: 'work_order_status', organizationId: ORG_ID, userId: USER_ID,
        payload: {
          workOrderId: 'wo-123', serverUpdatedAt: 'v1', newStatus: 'accepted',
          acceptance: { expectedAssigneeId: USER_ID },
        },
      });
      const [item] = queueService.getAll();
      server();
      expect(await processor.processAll()).toMatchObject({ succeeded: 1, failed: 0 });
      expect(detailRpc.mock.calls.at(-1)?.[1].p_body).toMatchObject({
        version: 'v1', acceptance: { expectedAssigneeId: USER_ID },
        patch: { status: 'accepted', assignee_id: null, acceptance_date: new Date(item.timestamp).toISOString() },
      });
    });

    it.each([false, true])('completes after removing an inspection unless dispatch changed the order (%s)', async edited => {
      const scope = { organizationId: ORG_ID, userId: USER_ID };
      const job = { workOrderId: 'wo-123', serverUpdatedAt: 'v1' };
      const inspection = { action: 'remove' as const, id: 'pm', status: 'pending', version: 'pm-v1' };
      const remove = queueService.enqueue({ ...scope, type: 'work_order_update', payload: {
        ...job, data: { description: 'Finished' }, inspection,
      } });
      queueService.enqueue({ ...scope, type: 'work_order_status', payload: { ...job, newStatus: 'completed' } });
      const db = server();
      const commit = detailRpc.getMockImplementation();
      if (!commit) throw new Error('Missing test server');
      detailRpc.mockImplementationOnce(async (...args: unknown[]) => {
        await commit(...args);
        throw new TypeError('Failed to fetch');
      });
      expect((await processor.processAll()).interrupted).toBe(true);
      expect(detailRpc).toHaveBeenCalledWith('edit_order_inspection', expect.objectContaining({
        p_key: remove.id, p_body: expect.objectContaining({ version: 'v1', pm: inspection }),
      }));
      if (edited) db.dispatchEdit();
      const reopened = new OfflineQueueService(USER_ID, ORG_ID);
      const result = await new OfflineQueueProcessor(reopened, queryClient).processAll();
      expect(detailRpc.mock.calls[1]).toEqual(detailRpc.mock.calls[0]);
      expect(detailRpc.mock.calls[2][0]).toBe('change_order_status_once');
      expect(db.writes.mock.calls).toEqual([['v1'], ['v2']]);
      if (edited) {
        expect(result.conflicts).toHaveLength(1);
        expect((await db.query.single()).data.updated_at).toBe('dispatcher');
        expect(reopened.getAll()).toMatchObject([{ type: 'work_order_status', status: 'failed' }]);
      } else {
        expect(result).toMatchObject({ succeeded: 2, failed: 0, remaining: 0 });
        expect((await db.query.single()).data.updated_at).toBe('v3');
      }
    });

    it.each(['create', 'replace'] as const)('saves a %s receipt and its dependent checklist revision together', async action => {
      const scope = { organizationId: ORG_ID, userId: USER_ID };
      const edit = queueService.enqueue({ ...scope, type: 'work_order_update', payload: {
        workOrderId: 'wo-123', serverUpdatedAt: 'v1', data: { title: 'Site' },
        inspection: { action, id: action === 'create' ? undefined : 'pm', version: 'pm-v1', templateId: 'filters' },
      } });
      const pmId = action === 'create' ? 'offline-pm-' + edit.id : 'pm';
      queueService.enqueue({ ...scope, type: 'pm_update', payload: { pmId, serverUpdatedAt: 'pm-v1', notes: 'Changed' } });
      detailRpc.mockResolvedValueOnce({ data: { id: 'wo-123', updated_at: 'v2', pmId: 'pm', pmRevision: 'pm-v2' } });
      const first = new OfflineQueueProcessor(queueService, queryClient, () => queueService.getCount() > 1);
      expect((await first.processAll()).succeeded).toBe(1);
      expect(new OfflineQueueService(USER_ID, ORG_ID).getAll()).toMatchObject([{
        type: 'pm_update', payload: { pmId: 'pm', serverUpdatedAt: 'pm-v2', notes: 'Changed' },
      }]);
    });

    function editThenStart() {
      const scope = { organizationId: ORG_ID, userId: USER_ID };
      const job = { workOrderId: 'wo-123', serverUpdatedAt: 'v1' };
      queueService.enqueue({ ...scope, type: 'work_order_update', payload: {
        ...job, data: { description: 'offline edit' }, changedFields: ['description'],
        serverSnapshot: { description: 'original' },
      } });
      queueService.enqueue({ ...scope, type: 'work_order_status', payload: { ...job, newStatus: 'in_progress' } });
    }

    function startThenEdit() {
      const scope = { organizationId: ORG_ID, userId: USER_ID };
      const job = { workOrderId: 'wo-123', serverUpdatedAt: 'v1' };
      queueService.enqueue({ ...scope, type: 'work_order_status', payload: { ...job, newStatus: 'in_progress' } });
      queueService.enqueue({ ...scope, type: 'work_order_update', payload: {
        ...job, data: { description: 'New detail' }, changedFields: ['description'],
      } });
    }

    it.each([true, false])('saves Start before a detail edit across restart, checking for dispatcher changes (%s)', async edited => {
      const time = vi.spyOn(Date, 'now').mockReturnValue(Date.now());
      try {
        startThenEdit();
      } finally {
        time.mockRestore();
      }
      const db = server();
      const first = new OfflineQueueProcessor(queueService, queryClient, () => !db.writes.mock.calls.length);
      expect(await first.processAll()).toMatchObject({ succeeded: 1, interrupted: true, remaining: 1 });
      const reopened = new OfflineQueueService(USER_ID, ORG_ID);
      expect(reopened.getAll()).toMatchObject([{ type: 'work_order_update', payload: { serverUpdatedAt: 'v2' } }]);
      if (edited) db.dispatchEdit();
      const result = await new OfflineQueueProcessor(reopened, queryClient).processAll();
      if (edited) {
        expect(result.conflicts).toEqual([expect.objectContaining({ type: 'field_conflict' })]);
        expect(db.writes.mock.calls).toEqual([['v1']]);
      } else {
        expect(result).toMatchObject({ succeeded: 1, failed: 0, remaining: 0 });
        expect(db.writes.mock.calls).toEqual([['v1'], ['v2']]);
      }
    });

    it('keeps a detail edit behind a retrying Start', async () => {
      startThenEdit();
      const db = server();
      vi.spyOn(db.query, 'maybeSingle').mockRejectedValueOnce(new Error('Write rejected'));
      expect(await processor.processAll()).toMatchObject({ succeeded: 0, remaining: 2 });
      expect(queueService.getAll()).toMatchObject([{ retryCount: 1 }, { retryCount: 0 }]);
      expect(await processor.processAll()).toMatchObject({ succeeded: 2, failed: 0 });
      expect(db.writes.mock.calls).toEqual([['v1'], ['v2']]);
    });

    it('replays the original detail receipt after a lost response, then starts exactly once', async () => {
      editThenStart();
      const db = server();
      const commit = detailRpc.getMockImplementation();
      if (!commit) throw new Error('Missing test server');
      detailRpc.mockImplementationOnce(async (...args: unknown[]) => {
        await commit(...args);
        throw new TypeError('Failed to fetch');
      });
      expect((await processor.processAll()).interrupted).toBe(true);
      const reopened = new OfflineQueueService(USER_ID, ORG_ID);
      expect(await new OfflineQueueProcessor(reopened, queryClient).processAll())
        .toMatchObject({ succeeded: 2, failed: 0, remaining: 0 });
      expect(detailRpc.mock.calls[1]).toEqual(detailRpc.mock.calls[0]);
      expect(detailRpc.mock.calls[2][0]).toBe('change_order_status_once');
      expect(db.writes.mock.calls).toEqual([['v1'], ['v2']]);
    });

    it('uses the saved edit revision for Start in the same sync', async () => {
      editThenStart();
      const db = server();
      expect(await processor.processAll()).toMatchObject({ succeeded: 2, failed: 0, conflicts: [] });
      expect(db.writes.mock.calls).toEqual([['v1'], ['v2']]);
      expect(detailRpc.mock.calls.at(-1)?.[1].p_body.version).toBe('v2');
      expect(queueService.getCount()).toBe(0);
    });

    it.each([true, false])('persists the edit revision across restart and checks a later dispatch edit (%s)', async edited => {
      editThenStart();
      const db = server();
      const first = new OfflineQueueProcessor(queueService, queryClient, () => !db.writes.mock.calls.length);
      expect(await first.processAll()).toMatchObject({ succeeded: 1, interrupted: true, remaining: 1 });
      const reopened = new OfflineQueueService(USER_ID, ORG_ID);
      expect(reopened.getAll()).toMatchObject([{ payload: { newStatus: 'in_progress', serverUpdatedAt: 'v2' } }]);
      if (edited) db.dispatchEdit();
      const result = await new OfflineQueueProcessor(reopened, queryClient).processAll();
      expect(db.writes.mock.calls).toEqual([['v1'], ['v2']]);
      expect(result.conflicts).toHaveLength(edited ? 1 : 0);
      if (edited) expect(reopened.getAll()).toMatchObject([{ status: 'failed', payload: { serverUpdatedAt: 'v2' } }]);
      else expect(reopened.getCount()).toBe(0);
    });

    it('does not carry a dispatcher revision through a field merge into Start', async () => {
      editThenStart();
      const db = server();
      db.dispatchEdit();
      expect(await processor.processAll()).toMatchObject({
        succeeded: 1, failed: 1, conflicts: [{ type: 'status_conflict' }],
      });
      expect(db.writes.mock.calls).toEqual([['dispatcher'], ['v1']]);
    });

    it('keeps other jobs, newer revisions and explicit acceptance on their reviewed baselines', async () => {
      editThenStart();
      const [edit] = queueService.getAll();
      if (edit.type !== 'work_order_update') throw new Error('Missing edit');
      const scope = { type: 'work_order_status' as const, organizationId: ORG_ID, userId: USER_ID };
      queueService.enqueue({ ...scope, payload: {
        workOrderId: 'wo-other', newStatus: 'in_progress', serverUpdatedAt: 'v1',
      } });
      queueService.enqueue({ ...scope, payload: {
        workOrderId: 'wo-123', newStatus: 'completed', serverUpdatedAt: 'newer',
      } });
      queueService.enqueue({ ...scope, payload: {
        workOrderId: 'wo-123', newStatus: 'accepted', serverUpdatedAt: 'v1',
        acceptance: { expectedAssigneeId: USER_ID },
      } });
      queueService.acknowledgeRevision(edit, 'v2');
      expect(queueService.getAll()).toMatchObject([
        { payload: { serverUpdatedAt: 'v2' } },
        { payload: { serverUpdatedAt: 'v1' } },
        { payload: { serverUpdatedAt: 'newer' } },
        { payload: { serverUpdatedAt: 'v1' } },
      ]);
    });

    it('holds Start until a retrying edit has saved', async () => {
      editThenStart();
      const db = server();
      vi.spyOn(db.query, 'maybeSingle').mockRejectedValueOnce(new Error('Write rejected'));
      expect(await processor.processAll()).toMatchObject({ succeeded: 0, remaining: 2 });
      expect(queueService.getAll()).toMatchObject([{ retryCount: 1 }, { retryCount: 0 }]);
      expect(await processor.processAll()).toMatchObject({ succeeded: 2, failed: 0, conflicts: [] });
      expect(db.writes.mock.calls).toEqual([['v1'], ['v2']]);
    });

    it('uses the revision returned by Accept for Start in the same sync', async () => {
      queueBoth();
      const db = server();
      expect(await processor.processAll()).toMatchObject({ succeeded: 2, failed: 0, conflicts: [] });
      expect(db.writes.mock.calls).toEqual([['v1'], ['v2']]);
      expect(detailRpc.mock.calls.at(-1)?.[1].p_body.version).toBe('v2');
      expect(queueService.getCount()).toBe(0);
    });

    it.each([true, false])('persists Start across restart and respects a later dispatch edit (%s)', async edited => {
      queueBoth();
      const db = server();
      const first = new OfflineQueueProcessor(queueService, queryClient, () => !db.writes.mock.calls.length);
      expect(await first.processAll()).toMatchObject({ succeeded: 1, interrupted: true, remaining: 1 });
      const reopened = new OfflineQueueService(USER_ID, ORG_ID);
      expect(reopened.getAll()).toMatchObject([{ payload: { newStatus: 'in_progress', serverUpdatedAt: 'v2' } }]);
      if (edited) db.dispatchEdit();
      const result = await new OfflineQueueProcessor(reopened, queryClient).processAll();
      expect(db.writes.mock.calls).toEqual([['v1'], ['v2']]);
      expect(result.conflicts).toHaveLength(edited ? 1 : 0);
      if (edited) expect(reopened.getAll()).toMatchObject([{ status: 'failed', payload: { serverUpdatedAt: 'v2' } }]);
      else expect(reopened.getCount()).toBe(0);
    });

    it.each([true, false])('recovers Accept across restart and guards the queued Start against a dispatcher edit (%s)', async edited => {
      queueBoth();
      const db = server();
      const change = detailRpc.getMockImplementation();
      if (!change) throw new Error('Missing status server');
      detailRpc.mockImplementationOnce(async (...args: unknown[]) => {
        await change(...args);
        throw new TypeError('Failed to fetch');
      });
      expect((await processor.processAll()).interrupted).toBe(true);
      if (edited) db.dispatchEdit();
      const reopened = new OfflineQueueService(USER_ID, ORG_ID);
      const result = await new OfflineQueueProcessor(reopened, queryClient).processAll();
      expect(detailRpc.mock.calls[0]).toEqual(detailRpc.mock.calls[1]);
      expect(db.writes.mock.calls).toEqual([['v1'], ['v2']]);
      expect(result.conflicts).toHaveLength(edited ? 1 : 0);
      if (edited) {
        expect((await db.query.single()).data.updated_at).toBe('dispatcher');
        expect(reopened.getAll()).toMatchObject([{ status: 'failed', payload: { serverUpdatedAt: 'v2' } }]);
      } else {
        expect(result.succeeded).toBe(2);
        expect(reopened.getCount()).toBe(0);
      }
    });

    it('uses the original Start receipt for a queued detail edit after losing the reply', async () => {
      startThenEdit();
      const db = server();
      const change = detailRpc.getMockImplementation();
      if (!change) throw new Error('Missing status server');
      detailRpc.mockImplementationOnce(async (...args: unknown[]) => {
        await change(...args);
        throw new TypeError('Failed to fetch');
      });
      expect((await processor.processAll()).interrupted).toBe(true);
      const reopened = new OfflineQueueService(USER_ID, ORG_ID);
      expect(await new OfflineQueueProcessor(reopened, queryClient).processAll())
        .toMatchObject({ succeeded: 2, remaining: 0 });
      expect(detailRpc.mock.calls[0]).toEqual(detailRpc.mock.calls[1]);
      expect(db.writes.mock.calls).toEqual([['v1'], ['v2']]);
    });

    it('keeps Start behind a retrying or rejected acceptance', async () => {
      queueBoth();
      const db = server();
      const send = vi.spyOn(db.query, 'maybeSingle').mockRejectedValueOnce(new Error('Write rejected'));
      expect(await processor.processAll()).toMatchObject({ succeeded: 0, remaining: 2 });
      expect(queueService.getAll()).toMatchObject([{ retryCount: 1 }, { retryCount: 0 }]);
      db.dispatchEdit();
      expect(await processor.processAll()).toMatchObject({ succeeded: 0, failed: 2 });
      expect(send).toHaveBeenCalledTimes(2);
      expect(queueService.getAll()).toMatchObject([{ status: 'failed' }, { status: 'failed' }]);
    });
  });

  it('P4 retains a parent when storing its checklist retry fails', async () => {
    const order = queueService.enqueue({
      type: 'work_order_create', organizationId: ORG_ID, userId: USER_ID,
      payload: { title: 'Pump service', description: 'Quarterly', equipmentId: 'pump',
        priority: 'medium', hasPM: true, pmTemplateId: 'pump-inspection' },
    });
    mockCreate.mockResolvedValueOnce({ success: true, data: { id: 'pump-job' } });
    loadTemplate.mockRejectedValueOnce(new Error('Unavailable'));
    vi.spyOn(queueService, 'replaceWithFollowUps').mockImplementationOnce(() => { throw new Error('quota'); });
    vi.spyOn(queueService, 'enqueue').mockImplementationOnce(() => { throw new Error('quota'); });
    expect((await processor.processAll()).succeeded).toBe(0);
    expect(new OfflineQueueService(USER_ID, ORG_ID).getAll()[0].id).toBe(order.id);
    const restored = new OfflineQueueService(USER_ID, ORG_ID);
    const retry = new OfflineQueueProcessor(restored, queryClient);
    loadTemplate.mockResolvedValueOnce({
      id: 'pump-inspection', organization_id: ORG_ID, name: 'Pump',
      template_data: [{ id: 'valve', title: 'Check pressure' }],
    });
    mockCreatePM.mockResolvedValueOnce({ id: 'pm1', updated_at: 'v1' });
    expect((await retry.processAll()).succeeded).toBe(1);
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockCreatePM).toHaveBeenCalledTimes(1);
    expect(restored.getAll()).toEqual([]);
  });

  // ── Equipment handler tests ──────────────────────────────────────────────

  it.each(['equipment_create', 'equipment_create_full'] as const)(
    'E1 resumes a committed %s after a lost response and restart',
    async (type) => {
      const requestId = crypto.randomUUID();
      const quick = type === 'equipment_create';
      const item = createPendingItem({
        type, payload: { ...makeEquipmentCreatePayload(), name: 'Loader', manufacturer: 'Cat',
          model: 'D6', serial_number: 'SN-001', team_id: 'team-1', requestId },
      });
      localStorage.setItem(STORAGE_KEY, JSON.stringify([item]));
      const create = quick ? mockEquipmentCreateQuick : mockEquipmentCreate;
      const saved = new Set<string>();
      const insert = async (_org: string, _payload: unknown, key: string) => {
        if (!saved.has(key)) {
          saved.add(key);
          throw new TypeError('Failed to fetch');
        }
        return { success: true, data: { id: key } };
      };
      create.mockImplementationOnce(insert).mockImplementationOnce(insert);
      expect((await processor.processAll()).interrupted).toBe(true);
      const recovered = new OfflineQueueProcessor(new OfflineQueueService(USER_ID, ORG_ID), queryClient);
      expect((await recovered.processAll()).succeeded).toBe(1);
      expect((await recovered.processAll()).succeeded).toBe(0);
      expect([...saved]).toEqual([requestId]);
      expect(create).toHaveBeenCalledTimes(2);
    },
  );

  it('processes equipment_create via EquipmentService.createQuick()', async () => {
    const payload = { name: 'Loader', manufacturer: 'Cat', model: 'D6', serial_number: 'SN-001', team_id: 'team-1' };
    const item = createPendingItem({
      type: 'equipment_create',
      payload,
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify([item]));

    mockEquipmentCreateQuick.mockResolvedValueOnce({ success: true, data: { id: 'eq-new' } });

    const result = await processor.processAll();

    expect(result.succeeded).toBe(1);
    expect(mockEquipmentCreateQuick).toHaveBeenCalledWith(ORG_ID, payload, item.id);
    expect(queueService.getCount()).toBe(0);
  });

  it('processes equipment_create_full via EquipmentService.create()', async () => {
    const payload = makeEquipmentCreatePayload();
    const item = createPendingItem({
      type: 'equipment_create_full',
      payload,
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify([item]));

    mockEquipmentCreate.mockResolvedValueOnce({ success: true, data: { id: 'eq-full' } });

    const result = await processor.processAll();

    expect(result.succeeded).toBe(1);
    expect(mockEquipmentCreate).toHaveBeenCalledWith(ORG_ID, payload, item.id);
  });

  it('does not re-create equipment when the queue item already synced (idempotent replay)', async () => {
    const item = createPendingItem({
      type: 'equipment_create_full',
      syncedEquipmentId: 'eq-already-created',
      payload: makeEquipmentCreatePayload(),
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify([item]));

    const result = await processor.processAll();

    expect(result.succeeded).toBe(1);
    expect(result.failed).toBe(0);
    // Critical: the create RPC must NOT run again for an already-synced item.
    expect(mockEquipmentCreate).not.toHaveBeenCalled();
    expect(queueService.getCount()).toBe(0);
  });

  it('records syncedEquipmentId after a successful equipment_create_full so retries are idempotent', async () => {
    const itemId = crypto.randomUUID();
    const item = createPendingItem({
      id: itemId,
      type: 'equipment_create_full',
      retryCount: 0,
      maxRetries: 5,
      payload: makeEquipmentCreatePayload({ serial_number: 'SN-DUP' }),
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify([item]));

    mockEquipmentCreate.mockResolvedValueOnce({ success: true, data: { id: 'eq-dup-1', updated_at: 'v1' } });
    const markSynced = vi.spyOn(queueService, 'updateSyncedEquipmentId');
    const result = await processor.processAll();

    expect(result.succeeded).toBe(1);
    expect(mockEquipmentCreate).toHaveBeenCalledTimes(1);
    expect(markSynced).toHaveBeenCalledTimes(1);
    expect(markSynced).toHaveBeenCalledWith(itemId, 'eq-dup-1', 'v1');
    expect(queueService.getCount()).toBe(0);
  });

  it('recovers the equipment id and original revision if storing the remap fails', async () => {
    const scope = { userId: USER_ID, organizationId: ORG_ID };
    const parent = queueService.enqueue({ ...scope, type: 'equipment_create_full', payload: makeEquipmentCreatePayload() });
    queueService.enqueue({ ...scope, type: 'equipment_update', payload: {
      equipmentId: 'offline-equip-' + parent.id, data: { location: 'Yard' }, serverUpdatedAt: 'device',
    } });
    mockEquipmentCreate.mockResolvedValueOnce({
      success: true, data: { id: 'saved', created_at: 'created', updated_at: 'other-writer' },
    });
    vi.spyOn(queueService, 'applyPlaceholderRemap').mockImplementationOnce(() => { throw new Error('Storage full'); });
    await processor.processAll();
    expect(mockEquipmentUpdate).not.toHaveBeenCalled();
    const reopened = new OfflineQueueService(USER_ID, ORG_ID);
    expect(reopened.getById(parent.id)).toMatchObject({ syncedEquipmentId: 'saved', syncedEquipmentRevision: 'created' });
    mockEquipmentUpdate.mockResolvedValueOnce({ success: false, error: 'Equipment changed or unavailable' });
    expect(await new OfflineQueueProcessor(reopened, queryClient).processAll()).toMatchObject({ succeeded: 1, failed: 1 });
    expect(mockEquipmentCreate).toHaveBeenCalledTimes(1);
    expect(mockEquipmentUpdate.mock.calls[0]).toMatchObject([ORG_ID, 'saved', { location: 'Yard' }, 'created', expect.any(String)]);
  });

  it('processes equipment_update via EquipmentService.update()', async () => {
    const item = createPendingItem({
      type: 'equipment_update',
      payload: { equipmentId: 'eq-1', serverUpdatedAt: 'v1', data: { name: 'Updated Loader' } },
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify([item]));

    mockEquipmentUpdate.mockResolvedValueOnce({ success: true, data: { id: 'eq-1' } });

    const result = await processor.processAll();

    expect(result.succeeded).toBe(1);
    expect(mockEquipmentUpdate).toHaveBeenCalledWith(ORG_ID, 'eq-1', { name: 'Updated Loader' }, 'v1', item.id);
  });

  it('replays the same equipment request and chains its saved revision across restarts', async () => {
    const scope = { userId: USER_ID, organizationId: ORG_ID };
    const keys = [crypto.randomUUID(), crypto.randomUUID()];
    for (const [index, requestId] of keys.entries()) {
      queueService.enqueue({ ...scope, type: 'equipment_update', payload: {
        equipmentId: 'eq-1', data: { name: 'Loader ' + index }, serverUpdatedAt: 'v1', requestId,
      } });
    }
    mockEquipmentUpdate.mockResolvedValueOnce({ success: false, error: 'TypeError: Failed to fetch' })
      .mockResolvedValueOnce({ success: true, data: { updated_at: 'another writer' }, savedRevision: 'v2' })
      .mockResolvedValueOnce({ success: false, error: 'Equipment changed or unavailable' });
    expect((await processor.processAll()).interrupted).toBe(true);
    const reopen = () => new OfflineQueueService(USER_ID, ORG_ID);
    await new OfflineQueueProcessor(reopen(), queryClient, () => mockEquipmentUpdate.mock.calls.length < 2).processAll();
    expect(reopen().getAll()).toMatchObject([{ payload: { serverUpdatedAt: 'v2', requestId: keys[1] } }]);
    expect((await new OfflineQueueProcessor(reopen(), queryClient).processAll()).failed).toBe(1);
    expect(mockEquipmentUpdate.mock.calls.map(call => call.slice(3))).toEqual([
      ['v1', keys[0]], ['v1', keys[0]], ['v2', keys[1]],
    ]);
  });

  it('processes equipment_hours via updateEquipmentWorkingHours()', async () => {
    const payload = { equipmentId: 'eq-1', newHours: 500 };
    const item = createPendingItem({
      type: 'equipment_hours',
      payload,
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify([item]));

    mockUpdateWorkingHours.mockResolvedValueOnce(undefined);

    const result = await processor.processAll();

    expect(result.succeeded).toBe(1);
    expect(mockUpdateWorkingHours).toHaveBeenCalledWith({ ...payload, requestId: item.id }, ORG_ID);
  });

  it('chains cached meter readings and advances only edits that saw the pre-meter equipment revision', async () => {
    const scope = { userId: USER_ID, organizationId: ORG_ID };
    for (const newHours of [110, 120]) {
      queueService.enqueue({ ...scope, type: 'equipment_hours', payload: {
        equipmentId: 'eq-1', expectedHours: 100, newHours, requestId: crypto.randomUUID(),
      } });
    }
    for (const [equipmentId, serverUpdatedAt] of [['eq-1', 'v1'], ['eq-2', 'v1'], ['eq-3', 'stale']]) {
      queueService.enqueue({ ...scope, type: 'equipment_update', payload: {
        equipmentId, data: { location: 'Garage' }, serverUpdatedAt,
      } });
    }
    mockUpdateWorkingHours
      .mockResolvedValueOnce({ success: true, previousHours: 100, savedHours: 110, previousRevision: 'v1', savedRevision: 'v2' })
      .mockResolvedValueOnce({ success: true, previousHours: 110, savedHours: 120, previousRevision: 'v2', savedRevision: 'v3' });
    const first = new OfflineQueueProcessor(queueService, queryClient, () => !mockUpdateWorkingHours.mock.calls.length);
    await first.processAll();
    const reopened = new OfflineQueueService(USER_ID, ORG_ID);
    expect(reopened.getAll()[0].payload).toMatchObject({ expectedHours: 110, newHours: 120 });
    mockEquipmentUpdate.mockResolvedValue({ success: true, data: { id: 'eq-1' } });
    await new OfflineQueueProcessor(reopened, queryClient).processAll();
    expect(mockUpdateWorkingHours.mock.calls[1][0]).toMatchObject({ expectedHours: 110, newHours: 120 });
    expect(mockEquipmentUpdate.mock.calls.map(call => [call[1], call[3]]))
      .toEqual([['eq-1', 'v3'], ['eq-2', 'v1'], ['eq-3', 'stale']]);
  });

  it('keeps an unrelated equipment change visible to the conflict check after a meter update', async () => {
    const scope = { userId: USER_ID, organizationId: ORG_ID };
    queueService.enqueue({ ...scope, type: 'equipment_hours', payload: {
      equipmentId: 'eq-1', expectedHours: 100, newHours: 110, requestId: crypto.randomUUID(),
    } });
    queueService.enqueue({ ...scope, type: 'equipment_update', payload: {
      equipmentId: 'eq-1', data: { location: 'Garage' }, serverUpdatedAt: 'v1',
    } });
    mockUpdateWorkingHours.mockResolvedValueOnce({
      success: true, previousHours: 100, savedHours: 110, previousRevision: 'other', savedRevision: 'v3',
    });
    mockEquipmentUpdate.mockResolvedValueOnce({ success: false, error: 'Equipment changed or unavailable' });
    expect(await processor.processAll()).toMatchObject({ succeeded: 1, failed: 1 });
    expect(mockEquipmentUpdate.mock.calls[0][3]).toBe('v1');
  });

  it('M2 retains a rejected meter reading for immediate review', async () => {
    const item = createPendingItem({
      type: 'equipment_hours',
      payload: { equipmentId: 'eq-1', newHours: 500 },
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify([item]));
    mockUpdateWorkingHours.mockRejectedValueOnce(new SyncConflictError('Reading rejected'));

    const result = await processor.processAll();

    expect(result.succeeded).toBe(0);
    expect(queueService.getById(item.id)).toMatchObject({ status: 'failed', retryCount: 0 });
  });

  it('records a queued scan with the time it happened', async () => {
    const payload = {
      scanId: 'scan-1',
      equipmentId: 'eq-1',
      scannedAt: '2026-11-22T10:15:00.000Z',
      location: null,
    };
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([createPendingItem({ type: 'equipment_scan', payload })]),
    );
    mockInsertOfflineScan.mockResolvedValueOnce(undefined);

    const result = await processor.processAll();

    expect(result.succeeded).toBe(1);
    expect(mockInsertOfflineScan).toHaveBeenCalledWith(payload);
  });

  it('keeps a queued scan for the next sync when the connection drops again', async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([
        createPendingItem({
          type: 'equipment_scan',
          payload: { scanId: 'scan-1', equipmentId: 'eq-1', scannedAt: '2026-11-22T10:15:00.000Z' },
        }),
      ]),
    );
    mockInsertOfflineScan.mockRejectedValueOnce(new Error('TypeError: Failed to fetch'));

    const result = await processor.processAll();

    expect(result.succeeded).toBe(0);
    const [item] = new OfflineQueueService(USER_ID, ORG_ID).getAll();
    expect(item).toMatchObject({ type: 'equipment_scan', status: 'pending', retryCount: 0 });
  });

  it('processes equipment_note with empty images array', async () => {
    const item = createPendingItem({
      type: 'equipment_note',
      payload: { equipmentId: 'eq-1', content: 'Oil changed', hoursWorked: 2, isPrivate: false },
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify([item]));

    mockCreateEquipmentNote.mockResolvedValueOnce({ id: 'note-1' });

    const result = await processor.processAll();

    expect(result.succeeded).toBe(1);
    expect(mockCreateEquipmentNote).toHaveBeenCalledWith('eq-1', 'Oil changed', 2, false, [], ORG_ID, undefined, item.id);
  });

  it('processes work_order_note with empty images array', async () => {
    const item = createPendingItem({
      type: 'work_order_note',
      payload: { workOrderId: 'wo-1', content: 'Parts ordered', hoursWorked: 1, isPrivate: true },
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify([item]));

    mockCreateWorkOrderNote.mockResolvedValueOnce({ id: 'note-2' });

    const result = await processor.processAll();

    expect(result.succeeded).toBe(1);
    expect(mockCreateWorkOrderNote).toHaveBeenCalledWith('wo-1', 'Parts ordered', 1, true, [], ORG_ID, undefined, item.id);
  });

  it('invalidates equipment query cache after equipment sync', async () => {
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const item = createPendingItem({
      type: 'equipment_create',
      payload: { name: 'Loader', manufacturer: 'Cat', model: 'D6', serial_number: 'SN-001', team_id: 'team-1' },
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify([item]));

    mockEquipmentCreateQuick.mockResolvedValueOnce({ success: true, data: { id: 'eq-new' } });

    await processor.processAll();

    expect(invalidateSpy).toHaveBeenCalled();
    const calls = invalidateSpy.mock.calls.map(c => c[0]);
    const queryKeys = calls.map(c => (c as { queryKey: unknown[] }).queryKey);
    expect(queryKeys.some(k => Array.isArray(k) && k.includes('equipment'))).toBe(true);
  });

  it('fails note handlers when auth session is expired', async () => {
    // Override the default mock — no authenticated user
    mockSupabaseAuth.mockResolvedValue({ data: { claims: null }, error: null });

    const item = createPendingItem({
      type: 'equipment_note',
      payload: { equipmentId: 'eq-1', content: 'Test note', hoursWorked: 0, isPrivate: false },
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify([item]));

    const result = await processor.processAll();

    // Item should be retried (not yet exhausted), not succeeded
    expect(result.succeeded).toBe(0);
    const all = queueService.getAll();
    expect(all).toHaveLength(1);
    expect(all[0].retryCount).toBe(1);
    expect(all[0].lastError).toContain('Session expired');
  });

  it('P2 keeps a stale inspection removal for review after a zero-row delete', async () => {
    const item = createPendingItem({
      type: 'pm_delete',
      payload: { pmId: 'pm-123', reviewed: { version: 'v1', status: 'pending' } },
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify([item]));
    mockDeletePM.mockResolvedValueOnce(false);

    const result = await processor.processAll();
    expect(result.failed).toBe(1);
    expect(queueService.getById(item.id)).toMatchObject({ status: 'failed', lastError: expect.stringContaining('Review') });
  });

  it('processes pm_delete using tenant-scoped deletePM()', async () => {
    const item = createPendingItem({
      type: 'pm_delete',
      payload: { pmId: 'pm-123', reviewed: { version: 'v1', status: 'pending' } },
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify([item]));
    mockDeletePM.mockResolvedValueOnce(true);

    const result = await processor.processAll();

    expect(result.succeeded).toBe(1);
    expect(result.failed).toBe(0);
    expect(queueService.getCount()).toBe(0);
    expect(mockDeletePM).toHaveBeenCalledWith('pm-123', ORG_ID, { version: 'v1', status: 'pending' });
  });

  it('remaps offline equipment id before work order create replay', async () => {
    const equipItem = queueService.enqueue({
      type: 'equipment_create',
      payload: {
        name: 'Field Unit',
        manufacturer: 'CAT',
        model: '320',
        serial_number: 'SN-OFFLINE-1',
        working_hours: 100,
        team_id: 'team-1',
      },
      organizationId: ORG_ID,
      userId: USER_ID,
    });

    mockEquipmentCreateQuick.mockResolvedValueOnce({
      success: true,
      data: { id: 'server-equip-999' },
    });

    queueService.enqueue({
      type: 'work_order_create',
      payload: {
        title: 'Chained offline WO',
        description: 'After equip create',
        equipmentId: `offline-equip-${equipItem.id}`,
        priority: 'medium',
      },
      organizationId: ORG_ID,
      userId: USER_ID,
    });

    mockCreate.mockResolvedValueOnce({
      success: true,
      data: { id: 'server-wo-888' },
    });

    const result = await processor.processAll();

    expect(result.succeeded).toBe(2);
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ equipment_id: 'server-equip-999' }),
    );
    expect(queueService.getCount()).toBe(0);
  });

  // ── Weak signal / interrupted sync ──────────────────────────────────────

  function enqueueWorkOrderNote(workOrderId: string, content = 'Replaced filter') {
    return queueService.enqueue({
      type: 'work_order_note',
      payload: { workOrderId, content },
      organizationId: ORG_ID,
      userId: USER_ID,
    });
  }

  it('stops at a dropped connection without using up retries', async () => {
    const first = enqueueWorkOrderNote('wo-1');
    const second = enqueueWorkOrderNote('wo-2');
    mockCreateWorkOrderNote.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    const result = await processor.processAll();

    expect(result).toMatchObject({ succeeded: 0, failed: 0, remaining: 2, interrupted: true });
    expect(mockCreateWorkOrderNote).toHaveBeenCalledTimes(1);
    expect(queueService.getById(first.id)).toMatchObject({ status: 'pending', retryCount: 0 });
    expect(queueService.getById(second.id)).toMatchObject({ status: 'pending', retryCount: 0 });

    mockCreateWorkOrderNote.mockResolvedValue({ id: 'note-1' });
    const retry = await processor.processAll();

    expect(retry).toMatchObject({ succeeded: 2, failed: 0, remaining: 0, interrupted: false });
  });

  it('still counts a server rejection toward the retry limit', async () => {
    const item = enqueueWorkOrderNote('wo-1');
    mockCreateWorkOrderNote.mockRejectedValueOnce(new Error('Operation failed'));

    const result = await processor.processAll();

    expect(result.interrupted).toBe(false);
    expect(queueService.getById(item.id)).toMatchObject({ status: 'pending', retryCount: 1 });
  });

  it('syncs an item left in processing by an interrupted run', async () => {
    const stuck = createPendingItem({ status: 'processing' });
    localStorage.setItem(STORAGE_KEY, JSON.stringify([stuck]));
    mockCreate.mockResolvedValueOnce({ success: true, data: { id: 'server-wo-1' } });

    const result = await processor.processAll();

    expect(result.succeeded).toBe(1);
    expect(queueService.getCount()).toBe(0);
  });

  it('holds a dependent item until its parent create syncs', async () => {
    const parent = queueService.enqueue({
      type: 'work_order_create',
      payload: { title: 'Fix pump', description: 'Broken', equipmentId: 'equip-1', priority: 'high' },
      organizationId: ORG_ID,
      userId: USER_ID,
    });
    const note = enqueueWorkOrderNote(`offline-${parent.id}`);
    mockCreate.mockResolvedValueOnce({ success: false, data: null, error: 'Server error' });

    const first = await processor.processAll();

    expect(first).toMatchObject({ succeeded: 0, failed: 0 });
    expect(mockCreateWorkOrderNote).not.toHaveBeenCalled();
    expect(queueService.getById(note.id)).toMatchObject({ status: 'pending', retryCount: 0 });

    mockCreate.mockResolvedValueOnce({ success: true, data: { id: 'server-wo-7' } });
    mockCreateWorkOrderNote.mockResolvedValueOnce({ id: 'note-1' });

    const second = await processor.processAll();

    expect(second.succeeded).toBe(2);
    expect(mockCreateWorkOrderNote.mock.calls[0][0]).toBe('server-wo-7');
    expect(queueService.getCount()).toBe(0);
  });

  it('fails a dependent item once its parent create has failed for good', async () => {
    const parent = createPendingItem({ status: 'failed', retryCount: 5, timestamp: 1 });
    const note = createPendingItem({
      type: 'work_order_note',
      payload: { workOrderId: `offline-${parent.id}`, content: 'Replaced filter' },
      timestamp: 2,
    } as Partial<OfflineQueueItem>);
    localStorage.setItem(STORAGE_KEY, JSON.stringify([parent, note]));

    const result = await processor.processAll();

    expect(result.failed).toBe(1);
    expect(mockCreateWorkOrderNote).not.toHaveBeenCalled();
    expect(queueService.getById(note.id)?.status).toBe('failed');
  });

  it('drains a long queue in batches of 50', async () => {
    for (let i = 0; i < 60; i++) enqueueWorkOrderNote(`wo-${i}`, `Note ${i}`);
    mockCreateWorkOrderNote.mockResolvedValue({ id: 'note-1' });

    const first = await processor.processAll();

    expect(first).toMatchObject({ succeeded: 50, failed: 0, remaining: 10 });
    expect(mockCreateWorkOrderNote.mock.calls[0][0]).toBe('wo-0');

    const second = await processor.processAll();

    expect(second).toMatchObject({ succeeded: 10, failed: 0, remaining: 0 });
    expect(queueService.getCount()).toBe(0);
  });

  it.each(['completed', 'cancelled'])('preserves a newer %s PM against an offline sign-off', async (status) => {
    queueService.enqueue({
      type: 'pm_update',
      organizationId: ORG_ID,
      userId: USER_ID,
      payload: {
        pmId: 'pm-1', serverUpdatedAt: '2026-01-01T09:00:00Z', notes: 'Offline',
        status: 'completed', completedAt: '2026-01-01T10:00:00Z', completedBy: USER_ID,
      },
    });
    const row = { status, updated_at: '2026-01-01T12:00:00Z', completed_by: 'another-tech' };
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: row, error: null }),
      update: vi.fn().mockReturnThis(),
    };
    mockSupabaseFrom.mockReturnValue(query);
    const result = await processor.processAll();
    expect(query.update).not.toHaveBeenCalled();
    expect(result.conflicts).toMatchObject([{ type: 'status_conflict' }]);
    expect(result.remaining).toBe(0);
  });

  it('allows an explicit template reset only against the confirmed server revision', async () => {
    const serverUpdatedAt = '2026-01-01T10:00:00Z';
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      update: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({
        data: { status: 'completed', updated_at: serverUpdatedAt, work_order_id: 'wo-1' }, error: null,
      }),
    };
    mockSupabaseFrom.mockReturnValue(query);
    const payload = {
      pmId: 'pm-1', templateId: 't-1', status: 'pending' as const, completedAt: null, completedBy: null,
    };
    for (const baseline of ['2026-01-01T09:00:00Z', serverUpdatedAt]) {
      queueService.enqueue({
        type: 'pm_update', organizationId: ORG_ID, userId: USER_ID,
        payload: { ...payload, serverUpdatedAt: baseline },
      });
      const result = await processor.processAll();
      expect(result.conflicts).toHaveLength(baseline === serverUpdatedAt ? 0 : 1);
      expect(result.remaining).toBe(0);
    }
    expect(query.update).toHaveBeenCalledTimes(1);
    expect(query.eq).toHaveBeenCalledWith('updated_at', serverUpdatedAt);
  });

  describe('offline template replacement', () => {
    const reviewed = '2026-01-01T10:00:00Z';
    const next = '2026-01-01T11:00:00Z';
    const checklist = [{ id: 'belt', title: 'Belt', section: 'Engine', required: true, condition: null }];
    function enqueueChange() {
      const base = { organizationId: ORG_ID, userId: USER_ID, type: 'pm_update' as const };
      const reset = queueService.enqueue({ ...base, payload: {
        pmId: 'pm-1', serverUpdatedAt: reviewed, templateId: 'new', checklistData: checklist,
        status: 'pending', completedAt: null, completedBy: null,
      } });
      for (const notes of ['Initial', 'New work']) {
        queueService.enqueue({ ...base, payload: {
          pmId: 'pm-1', serverUpdatedAt: reviewed, notes, status: 'in_progress',
        } });
      }
      return reset;
    }

    function server(status = 'completed', updated_at = reviewed) {
      let row = { status, updated_at, work_order_id: 'wo-1', template_id: 'original', notes: '' };
      let reject = false;
      const writes = vi.fn();
      mockSupabaseFrom.mockImplementation(() => {
        let patch: Partial<typeof row> | undefined;
        const filters: [string, string][] = [];
        const query = {
          select: () => query,
          update: (values: Partial<typeof row>) => { patch = values; return query; },
          eq: (key: string, value: string) => { filters.push([key, value]); return query; },
          in: () => query,
          async single() {
            if (patch) {
              const expected = filters.find(([key]) => key === 'updated_at')?.[1];
              writes(patch, expected);
              if (reject || expected !== row.updated_at) return { data: null, error: { code: 'PGRST116' } };
              row = { ...row, ...patch, updated_at: next };
            }
            return { data: row, error: null };
          },
        };
        return query;
      });
      return { writes, read: () => row, reject: (value: boolean) => { reject = value; } };
    }

    it('persists the reviewed reset before the latest dependent edit, even after repeated compaction', async () => {
      const db = server();
      enqueueChange();
      queueService.compact();
      queueService.compact();
      expect(queueService.getAll().map(i => i.payload)).toMatchObject([
        { templateId: 'new', status: 'pending', completedAt: null, completedBy: null },
        { status: 'in_progress', notes: 'New work' },
      ]);
      expect(await processor.processAll()).toMatchObject({ conflicts: [], remaining: 0 });
      expect(db.writes.mock.calls).toEqual([
        [expect.objectContaining({ status: 'pending', template_id: 'new' }), reviewed],
        [expect.objectContaining({ status: 'in_progress', notes: 'New work' }), next],
      ]);
      expect(db.read()).toMatchObject({ template_id: 'new', notes: 'New work' });
      expect(queueService.getAll()).toEqual([]);
    });

    it('holds dependent edits across a rejected reset and retries the same revision', async () => {
      const db = server();
      const reset = enqueueChange();
      db.reject(true);
      await processor.processAll();
      expect(db.writes).toHaveBeenCalledTimes(1);
      expect(queueService.getById(reset.id)).toMatchObject({ status: 'pending', retryCount: 1 });
      expect(queueService.getAll()[1]).toMatchObject({ status: 'pending', retryCount: 0 });
      db.reject(false);
      await processor.processAll();
      expect(db.read()).toMatchObject({ template_id: 'new', notes: 'New work' });
      expect(queueService.getCount()).toBe(0);
    });

    it.each(['pending', 'completed'])('preserves the edit across restart if a %s PM changes after reset', async status => {
      const db = server();
      enqueueChange();
      const first = new OfflineQueueProcessor(queueService, queryClient, () => db.writes.mock.calls.length === 0);
      expect(await first.processAll()).toMatchObject({ succeeded: 1, interrupted: true, remaining: 1 });
      const reopened = new OfflineQueueService(USER_ID, ORG_ID);
      expect(reopened.getAll()).toMatchObject([
        { payload: { notes: 'New work', serverUpdatedAt: next } },
      ]);
      const external = server(status, '2026-01-01T12:00:00Z');
      const result = await new OfflineQueueProcessor(reopened, queryClient).processAll();
      expect(result.conflicts).toHaveLength(1);
      expect(external.writes).not.toHaveBeenCalled();
      expect(reopened.getAll()).toMatchObject([{ status: 'failed', payload: { notes: 'New work' } }]);
    });

    it.each(['in_progress', 'completed'])('retains both changes for review when the server moved to %s', async status => {
      const db = server(status, next);
      enqueueChange();
      const result = await processor.processAll();
      expect(result.conflicts).toHaveLength(1);
      expect(db.writes).not.toHaveBeenCalled();
      expect(queueService.getAll()).toMatchObject([
        { status: 'failed', payload: { templateId: 'new' } },
        { status: 'failed', payload: { notes: 'New work' } },
      ]);
    });
  });

  it('guards the replay write against a sign-off between read and update', async () => {
    queueService.enqueue({
      type: 'pm_update', organizationId: ORG_ID, userId: USER_ID,
      payload: { pmId: 'pm-1', status: 'completed', completedBy: USER_ID },
    });
    const row = { status: 'in_progress', updated_at: '2026-01-01T10:00:00Z', work_order_id: 'wo-1' };
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      update: vi.fn().mockReturnThis(),
      single: vi.fn()
        .mockResolvedValueOnce({ data: row, error: null })
        .mockResolvedValueOnce({ data: null, error: { code: 'PGRST116' } })
        .mockResolvedValueOnce({ data: { ...row, status: 'completed' }, error: null }),
    };
    mockSupabaseFrom.mockReturnValue(query);
    const result = await processor.processAll();
    expect(query.in).toHaveBeenCalledWith('status', ['pending', 'in_progress']);
    expect(query.eq).toHaveBeenCalledWith('updated_at', row.updated_at);
    expect(query.eq).toHaveBeenCalledWith('organization_id', ORG_ID);
    expect(result.conflicts).toMatchObject([{ type: 'status_conflict', workOrderId: 'wo-1' }]);
    expect(result.remaining).toBe(0);
  });

  it('P3 retries a selected checklist with the original parent id', async () => {
    const order = queueService.enqueue({
      type: 'work_order_create', organizationId: ORG_ID, userId: USER_ID,
      payload: { title: 'Pump service', description: 'Quarterly', equipmentId: 'pump',
        priority: 'medium', hasPM: true, pmTemplateId: 'pump-inspection' },
    });
    mockCreate.mockResolvedValueOnce({ success: true, data: { id: 'pump-job' } });
    loadTemplate.mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValueOnce({
      id: 'pump-inspection', organization_id: ORG_ID, name: 'Pump',
      template_data: [{ id: 'valve', title: 'Check pressure' }],
    });
    await processor.processAll();
    expect(mockCreatePM).not.toHaveBeenCalled();
    expect(queueService.getAll()).toMatchObject([{ type: 'pm_init', payload: { templateId: 'pump-inspection' } }]);
    mockCreatePM.mockResolvedValueOnce({ id: 'pump-checklist' });
    await processor.processAll();
    expect(mockCreate).toHaveBeenCalledOnce();
    expect(mockCreatePM).toHaveBeenCalledWith(expect.objectContaining({
      templateId: 'pump-inspection', checklistData: [expect.objectContaining({ id: 'valve' })],
    }), order.id);
  });

  it.each(['remove', 'replace'] as const)('preserves separate order and nested PM versions through a retried %s', async action => {
    const scope = { userId: USER_ID, organizationId: ORG_ID };
    const parent = queueService.enqueue({ ...scope, type: 'work_order_create',
      payload: { title: 'PM service', description: 'Quarterly', equipmentId: 'equip-1', priority: 'medium', hasPM: true } });
    const edit = queueService.enqueue({ ...scope, type: 'work_order_update', payload: {
      workOrderId: 'offline-' + parent.id, serverUpdatedAt: 'device-order', data: { title: 'Change' },
      inspection: { action, id: 'offline-pm-' + parent.id, status: 'pending', version: 'device-pm' },
    } });
    mockCreate.mockResolvedValueOnce({ success: true, data: { id: 'job', updated_at: 'order-v1' } });
    mockCreatePM.mockResolvedValueOnce(null);
    await processor.processAll();
    expect(queueService.getById(edit.id)?.payload).toMatchObject({
      workOrderId: 'job', serverUpdatedAt: 'order-v1', inspection: { version: 'device-pm' },
    });
    mockCreatePM.mockResolvedValueOnce({ id: 'pm', created_at: 'pm-v1', updated_at: 'later' });
    await new OfflineQueueProcessor(queueService, queryClient, () => mockCreatePM.mock.calls.length < 2).processAll();
    const reopened = new OfflineQueueService(USER_ID, ORG_ID);
    expect(reopened.getById(edit.id)?.payload).toMatchObject({
      workOrderId: 'job', serverUpdatedAt: 'order-v1', inspection: { id: 'pm', version: 'pm-v1' },
    });
    detailRpc.mockResolvedValueOnce({ data: { id: 'job', updated_at: 'order-v2' } });
    expect((await new OfflineQueueProcessor(reopened, queryClient).processAll()).succeeded).toBe(1);
    expect(detailRpc.mock.calls[0][1].p_body).toMatchObject({
      version: 'order-v1', pm: { action, id: 'pm', version: 'pm-v1' },
    });
  });

  it('resolves queued PM edits after the PM init is retried separately', async () => {
    const parent = queueService.enqueue({
      type: 'work_order_create',
      payload: {
        title: 'PM service',
        description: 'Quarterly',
        equipmentId: 'equip-1',
        priority: 'medium',
        hasPM: true,
      },
      organizationId: ORG_ID,
      userId: USER_ID,
    });
    const pmUpdate = queueService.enqueue({
      type: 'pm_update',
      payload: { pmId: `offline-pm-${parent.id}`, serverUpdatedAt: 'local-only', notes: 'Checked fluids' },
      organizationId: ORG_ID,
      userId: USER_ID,
    });
    mockCreate.mockResolvedValueOnce({ success: true, data: { id: 'server-wo-9' } });
    mockCreatePM.mockResolvedValueOnce(null); // PM init fails alongside the work order

    const first = await processor.processAll();

    expect(first.succeeded).toBe(1);
    const afterFirst = queueService.getAll();
    expect(afterFirst.map(i => i.type)).toEqual(['pm_init', 'pm_update']);
    expect(queueService.getById(pmUpdate.id)).toMatchObject({ status: 'pending', retryCount: 0 });

    mockCreatePM.mockResolvedValueOnce({ id: 'server-pm-3', updated_at: '2026-01-01T12:00:00Z' });
    const updateChain = {
      update: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({
        data: { id: 'server-pm-3', status: 'pending', updated_at: '2026-01-01T12:00:00Z' }, error: null,
      }),
    };
    mockSupabaseFrom.mockReturnValue(updateChain);

    const second = await processor.processAll();

    expect(second).toMatchObject({ succeeded: 2, failed: 0, remaining: 0 });
    expect(updateChain.eq).toHaveBeenCalledWith('id', 'server-pm-3');
    expect(updateChain.eq).toHaveBeenCalledWith('updated_at', '2026-01-01T12:00:00Z');
  });

  // ── Photos ──────────────────────────────────────────────────────────────

  function makeImageRefs(count: number) {
    return Array.from({ length: count }, (_, i) => ({
      blobKey: `photo-${i + 1}`,
      fileName: `photo-${i + 1}.jpg`,
      mimeType: 'image/jpeg',
      sizeBytes: 1000,
    }));
  }

  function uploadedFileNames(mock: typeof mockUploadWorkOrderNoteImage): string[] {
    return mock.mock.calls.map(call => (call[2] as File).name);
  }

  it('N1 retries the same note and photo IDs after both responses are lost', async () => {
    const item = queueService.enqueue({
      type: 'work_order_note', organizationId: ORG_ID, userId: USER_ID,
      payload: { workOrderId: 'wo-1', content: 'Repair', hoursWorked: 2, imageRefs: makeImageRefs(1) },
    });
    const notes = new Set<string>();
    const photos = new Set<string>();
    mockCreateWorkOrderNote.mockImplementation(async (...args) => {
      const id = args[7];
      if (!notes.has(id)) { notes.add(id); throw new TypeError('Failed to fetch'); }
      return { id };
    });
    mockUploadWorkOrderNoteImage.mockImplementation(async (...args) => {
      const id = args[4];
      if (!photos.has(id)) { photos.add(id); throw new TypeError('Failed to fetch'); }
      return { id };
    });
    expect((await processor.processAll()).interrupted).toBe(true);
    expect((await processor.processAll()).interrupted).toBe(true);
    expect((await processor.processAll()).succeeded).toBe(1);
    expect([...notes]).toEqual([item.id]);
    expect([...photos]).toEqual([expect.any(String)]);
    expect(mockCreateWorkOrderNote.mock.calls[1][2]).toBe(2);
  });

  it('resumes a 10-photo note from the photo where the connection dropped', async () => {
    const item = queueService.enqueue({
      type: 'work_order_note',
      payload: { workOrderId: 'wo-1', content: 'Site photos', imageRefs: makeImageRefs(10) },
      organizationId: ORG_ID,
      userId: USER_ID,
    });
    mockCreateWorkOrderNote.mockResolvedValue({ id: 'note-1' });
    mockUploadWorkOrderNoteImage
      .mockResolvedValueOnce({ id: 'img-1' })
      .mockResolvedValueOnce({ id: 'img-2' })
      .mockResolvedValueOnce({ id: 'img-3' })
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue({ id: 'img-n' });

    const first = await processor.processAll();

    expect(first).toMatchObject({ succeeded: 0, failed: 0, remaining: 1, interrupted: true });
    expect(queueService.getById(item.id)).toMatchObject({
      status: 'pending',
      retryCount: 0,
      payload: { syncedNoteId: 'note-1', uploadedBlobKeys: ['photo-1', 'photo-2', 'photo-3'] },
    });

    const stablePhoto = mockUploadWorkOrderNoteImage.mock.calls[3][4];
    expect(stablePhoto).toEqual(expect.any(String));
    mockUploadWorkOrderNoteImage.mockClear();
    const second = await processor.processAll();
    expect(mockUploadWorkOrderNoteImage.mock.calls[0][4]).toBe(stablePhoto);

    expect(second).toMatchObject({ succeeded: 1, failed: 0, remaining: 0 });
    expect(mockCreateWorkOrderNote).toHaveBeenCalledTimes(1); // note not created twice
    expect(uploadedFileNames(mockUploadWorkOrderNoteImage)).toEqual(
      [4, 5, 6, 7, 8, 9, 10].map(n => `photo-${n}.jpg`),
    );
    expect(mockUploadWorkOrderNoteImage.mock.calls[0].slice(0, 2)).toEqual(['wo-1', 'note-1']);
    expect(queueService.getCount()).toBe(0);
  });

  it('keeps a note queued when a photo is rejected by the server', async () => {
    const item = queueService.enqueue({
      type: 'equipment_note',
      payload: { equipmentId: 'equip-1', content: 'Damage', imageRefs: makeImageRefs(2) },
      organizationId: ORG_ID,
      userId: USER_ID,
    });
    mockCreateEquipmentNote.mockResolvedValue({ id: 'note-9' });
    mockUploadEquipmentNoteImage
      .mockResolvedValueOnce({ id: 'img-1' })
      .mockRejectedValueOnce(new Error('Storage quota exceeded'));

    const result = await processor.processAll();

    expect(result).toMatchObject({ succeeded: 0, interrupted: false });
    expect(queueService.getById(item.id)).toMatchObject({
      status: 'pending',
      retryCount: 1,
      lastError: 'Storage quota exceeded',
      payload: { syncedNoteId: 'note-9', uploadedBlobKeys: ['photo-1'] },
    });
  });

  it('persists the creation photo revision for a queued Start even after an interrupted upload', async () => {
    const scope = { userId: USER_ID, organizationId: ORG_ID };
    const parent = queueService.enqueue({ ...scope, type: 'work_order_create', payload: {
      title: 'Fix pump', description: 'Broken', equipmentId: 'equip-1', priority: 'high',
      imageRefs: makeImageRefs(1),
    } });
    const start = queueService.enqueue({ ...scope, type: 'work_order_status', payload: {
      workOrderId: `offline-${parent.id}`, newStatus: 'in_progress', serverUpdatedAt: 'device',
    } });
    mockCreate.mockResolvedValueOnce({ success: true, data: { id: 'server-wo-1', updated_at: 'created' } });
    mockCreateWorkOrderNote.mockResolvedValueOnce({ id: 'note-1' });
    mockUploadWorkOrderNoteImage.mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({ id: 'img-1' });
    mockSetWorkOrderPrimaryImage.mockResolvedValueOnce('with-photo');
    expect((await processor.processAll()).interrupted).toBe(true);
    const reopened = new OfflineQueueService(USER_ID, ORG_ID);
    const resumed = new OfflineQueueProcessor(reopened, queryClient, () => !mockSetWorkOrderPrimaryImage.mock.calls.length);
    await resumed.processAll();
    expect(mockSetWorkOrderPrimaryImage).toHaveBeenCalledWith('server-wo-1', ORG_ID, 'img-1', 'created');
    expect(new OfflineQueueService(USER_ID, ORG_ID).getById(start.id)?.payload)
      .toMatchObject({ workOrderId: 'server-wo-1', serverUpdatedAt: 'with-photo' });
  });

  it('resumes work order creation photos and sets the main image once', async () => {
    const item = queueService.enqueue({
      type: 'work_order_create',
      payload: {
        title: 'Fix pump',
        description: 'Broken',
        equipmentId: 'equip-1',
        priority: 'high',
        imageRefs: makeImageRefs(3),
      },
      organizationId: ORG_ID,
      userId: USER_ID,
    });
    mockCreate.mockResolvedValue({ success: true, data: { id: 'server-wo-1' } });
    mockCreateWorkOrderNote.mockResolvedValue({ id: 'note-1' });
    mockUploadWorkOrderNoteImage
      .mockResolvedValueOnce({ id: 'img-1' })
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({ id: 'img-2' })
      .mockResolvedValueOnce({ id: 'img-3' });

    const first = await processor.processAll();

    expect(first.interrupted).toBe(true);
    expect(mockSetWorkOrderPrimaryImage).not.toHaveBeenCalled();
    expect(queueService.getById(item.id)?.payload).toMatchObject({
      syncedWorkOrderId: 'server-wo-1',
      syncedNoteId: 'note-1',
      uploadedBlobKeys: ['photo-1'],
      creationPrimaryImageId: 'img-1',
    });

    const second = await processor.processAll();

    expect(second).toMatchObject({ succeeded: 1, remaining: 0 });
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockCreateWorkOrderNote).toHaveBeenCalledTimes(1);
    expect(mockUploadWorkOrderNoteImage).toHaveBeenCalledTimes(4);
    expect(mockSetWorkOrderPrimaryImage).toHaveBeenCalledTimes(1);
    expect(mockSetWorkOrderPrimaryImage).toHaveBeenCalledWith('server-wo-1', ORG_ID, 'img-1', undefined);
  });
});
