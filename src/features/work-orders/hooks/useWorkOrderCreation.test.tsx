import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { createRouterQueryClientWrapper } from '@vitest-harness/utils/query-client-wrapper';
import { useCreateWorkOrder, type CreateWorkOrderData } from './useWorkOrderCreation';

const {
  mockCreateWorkOrder,
  mockNavigate,
  mockRpc,
  mockSupabaseFrom,
  mockCreatePM,
  mockAttachWorkOrderCreationImages,
} = vi.hoisted(() => ({
  mockCreateWorkOrder: vi.fn(),
  mockNavigate: vi.fn(),
  mockRpc: vi.fn(),
  mockSupabaseFrom: vi.fn(),
  mockCreatePM: vi.fn(),
  mockAttachWorkOrderCreationImages: vi.fn(),
}));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
    warning: vi.fn(),
    success: vi.fn(),
    info: vi.fn(),
  },
}));

const shop = vi.hoisted(() => ({ memberCount: 2, userRole: 'owner', userStatus: 'active' }));
vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({
    currentOrganization: {
      id: 'org-1',
      ...shop,
    },
  }),
}));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    user: {
      id: 'user-1',
    },
  }),
}));

vi.mock('@/contexts/OfflineQueueContext', () => ({
  useOfflineQueueOptional: () => null,
}));

vi.mock('@/services/offlineAwareService', () => ({
  OfflineAwareWorkOrderService: vi.fn(function OfflineAwareWorkOrderServiceMock() {
    return {
      createWorkOrder: (...args: unknown[]) => mockCreateWorkOrder(...args),
    };
  }),
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: (...args: unknown[]) => mockSupabaseFrom(...args),
  },
}));

vi.mock('@/features/pm-templates/services/preventativeMaintenanceService', () => ({
  createPM: (...args: unknown[]) => mockCreatePM(...args),
  defaultForkliftChecklist: [],
}));

vi.mock('@/features/work-orders/services/workOrderNotesService', () => ({
  attachWorkOrderCreationImages: (...args: unknown[]) => mockAttachWorkOrderCreationImages(...args),
}));

vi.mock('@/utils/logger', () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  },
}));

function makeCreateData(overrides: Partial<CreateWorkOrderData> = {}): CreateWorkOrderData {
  return {
    title: 'QA 1481 Accepted assignee',
    description: 'Check accepted assignee flow',
    equipmentId: 'equipment-cat-320',
    priority: 'medium',
    assigneeId: 'user-tom',
    ...overrides,
  };
}

describe('useCreateWorkOrder', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    shop.memberCount = 2;
    mockRpc.mockResolvedValue({ error: null });
    mockSupabaseFrom.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: null }),
    });
    mockCreatePM.mockResolvedValue(null);
    mockAttachWorkOrderCreationImages.mockResolvedValue({ primaryImageId: null });
  });

  it('defaults only new solo jobs to the owner and stops when someone joins', async () => {
    shop.memberCount = 1;
    mockCreateWorkOrder.mockResolvedValue({ data: { id: 'wo-1' }, queuedOffline: false });
    const { result, rerender } = renderHook(() => useCreateWorkOrder(), { wrapper: createRouterQueryClientWrapper() });
    const data = makeCreateData({ assigneeId: undefined });
    await result.current.mutateAsync(data);
    expect(mockCreateWorkOrder).toHaveBeenLastCalledWith(data, 'user-1');
    shop.memberCount = 2;
    rerender();
    await result.current.mutateAsync(data);
    expect(mockCreateWorkOrder).toHaveBeenLastCalledWith(data, undefined);
  });

  it.each(['unavailable template', 'failed insert'])('reports a partial save for %s', async failure => {
    mockCreateWorkOrder.mockResolvedValueOnce({ data: { id: 'wo-1' }, queuedOffline: false });
    const { result } = renderHook(() => useCreateWorkOrder(), { wrapper: createRouterQueryClientWrapper() });
    await result.current.mutateAsync(makeCreateData({
      hasPM: true, pmTemplateId: failure === 'unavailable template' ? 'requested' : undefined,
    }));
    if (failure === 'unavailable template') expect(mockCreatePM).not.toHaveBeenCalled();
    else expect(mockCreatePM).toHaveBeenCalledOnce();
    expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining('without its maintenance checklist'), expect.anything());
    expect(toast.success).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledWith('/dashboard/work-orders/wo-1');
  });

  it('surfaces the real PostgREST-style create error message', async () => {
    const createError = {
      message: 'new row for relation "work_orders" violates check constraint "uzvt_work_orders_team_scope"',
    };
    mockCreateWorkOrder.mockRejectedValueOnce(createError);

    const { result } = renderHook(() => useCreateWorkOrder(), {
      wrapper: createRouterQueryClientWrapper(),
    });

    await result.current.mutateAsync(makeCreateData()).catch(() => undefined);

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        'Work Order Creation Failed',
        expect.objectContaining({
          description: expect.stringContaining(createError.message),
        }),
      );
    });

    expect(toast.error).not.toHaveBeenCalledWith('Failed to create work order');
  });

  it('keeps the success toast for a successful create with an empty description', async () => {
    const createdWorkOrder = {
      id: 'wo-1',
      title: 'QA 1481 Accepted assignee',
      description: '',
      status: 'assigned',
    };
    mockCreateWorkOrder.mockResolvedValueOnce({
      data: createdWorkOrder,
      queuedOffline: false,
    });

    const { result } = renderHook(() => useCreateWorkOrder(), {
      wrapper: createRouterQueryClientWrapper(),
    });

    const createData = makeCreateData({ description: '' });

    await expect(result.current.mutateAsync(createData)).resolves.toMatchObject({
      queuedOffline: false,
      workOrder: createdWorkOrder,
    });

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith('Work order created successfully');
    });

    expect(mockCreateWorkOrder).toHaveBeenCalledWith(createData, 'user-tom');
    expect(mockNavigate).toHaveBeenCalledWith('/dashboard/work-orders/wo-1');
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('does not navigate away when an offline calendar create provides onSuccess', async () => {
    const onSuccess = vi.fn();
    mockCreateWorkOrder.mockResolvedValueOnce({
      data: null,
      queuedOffline: true,
    });

    const { result } = renderHook(() => useCreateWorkOrder({ onSuccess }), {
      wrapper: createRouterQueryClientWrapper(),
    });

    await expect(result.current.mutateAsync(makeCreateData())).resolves.toMatchObject({
      queuedOffline: true,
      workOrder: null,
    });

    await waitFor(() => {
      expect(toast.info).toHaveBeenCalledWith(
        'Saved offline',
        expect.objectContaining({
          description: 'This work order will sync when your connection returns.',
        }),
      );
    });

    expect(onSuccess).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});
