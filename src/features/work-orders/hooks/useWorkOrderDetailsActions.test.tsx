import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, waitFor } from '@vitest-harness/utils/test-utils';
import { QueryClient, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryKeys';
import { OfflineAwareWorkOrderService } from '@/services/offlineAwareService';
import { useWorkOrderDetailsActions } from './useWorkOrderDetailsActions';
import type { WorkOrderFormData } from '@/features/work-orders/schemas/workOrderSchema';
import type { PMChecklistItem } from '@/features/pm-templates/services/preventativeMaintenanceService';
import type { PMTemplate } from '@/features/pm-templates/services/pmChecklistTemplatesService';

// Mock dependencies
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'user-1' } }) }));
vi.mock('@/integrations/supabase/client', async () => {
  const { createMockSupabaseClient } = await import('@vitest-harness/utils/mock-supabase');
  return { supabase: createMockSupabaseClient() };
});

vi.mock('@/features/pm-templates/services/preventativeMaintenanceService', () => ({
  createPM: vi.fn(),
  updatePM: vi.fn(),
  deletePM: vi.fn(),
}));

vi.mock('@/features/pm-templates/services/pmChecklistTemplatesService', () => ({
  pmChecklistTemplatesService: {
    getTemplate: vi.fn(),
  },
}));

vi.mock('@/features/work-orders/hooks/useWorkOrderUpdate', () => ({
  useUpdateWorkOrder: vi.fn(),
}));

// Import mocked modules for assertions
import { createPM, updatePM, deletePM } from '@/features/pm-templates/services/preventativeMaintenanceService';
import { pmChecklistTemplatesService } from '@/features/pm-templates/services/pmChecklistTemplatesService';
import { useUpdateWorkOrder } from '@/features/work-orders/hooks/useWorkOrderUpdate';

// Mock checklist data
const mockChecklistData: PMChecklistItem[] = [
  {
    id: 'item-1',
    section: 'Engine',
    title: 'Check oil level',
    required: true,
    condition: null,
    notes: '',
  },
];

const mockPMTemplate: PMTemplate = {
  id: 'template-1',
  organization_id: 'org-1',
  name: 'Test Template',
  description: 'Test template description',
  is_protected: false,
  template_data: mockChecklistData,
  interval_value: null,
  interval_type: null,
  created_by: 'user-1',
  updated_by: null,
  created_at: '2024-01-01T00:00:00Z',
  updated_at: '2024-01-01T00:00:00Z',
};

type HookPMData = NonNullable<Parameters<typeof useWorkOrderDetailsActions>[2]>;

interface TestComponentProps {
  workOrderId: string;
  organizationId: string;
  pmData?: HookPMData | null;
  onReady?: (actions: ReturnType<typeof useWorkOrderDetailsActions>, client: QueryClient) => void;
}

const TestComponent = ({ workOrderId, organizationId, pmData, onReady }: TestComponentProps) => {
  const client = useQueryClient();
  const actions = useWorkOrderDetailsActions(workOrderId, organizationId, pmData && { status: 'pending', ...pmData }, 'order-v1');
  
  React.useEffect(() => {
    if (onReady) {
      onReady(actions, client);
    }
  }, [actions, client, onReady]);

  return (
    <div>
      <div data-testid="is-edit-open">{actions.isEditFormOpen.toString()}</div>
      <div data-testid="is-updating">{actions.isUpdating.toString()}</div>
    </div>
  );
};

describe('useWorkOrderDetailsActions - Equipment ID Prioritization', () => {
  let invalidateSpy: ReturnType<typeof vi.spyOn>;
  let mockMutateAsync: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    invalidateSpy = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    
    // Mock useUpdateWorkOrder to return a mutation with mutateAsync
    mockMutateAsync = vi.fn().mockResolvedValue({ id: 'wo-1', title: 'Updated Work Order' });
    vi.mocked(useUpdateWorkOrder).mockReturnValue({
      mutateAsync: mockMutateAsync,
      isPending: false,
    } as unknown as ReturnType<typeof useUpdateWorkOrder>);

    // Mock pmChecklistTemplatesService.getTemplate
    vi.mocked(pmChecklistTemplatesService.getTemplate).mockResolvedValue(mockPMTemplate);

    // Mock createPM to return a successful PM record
    vi.mocked(createPM).mockResolvedValue({
      id: 'pm-1',
      work_order_id: 'wo-1',
      equipment_id: 'eq-1',
      organization_id: 'org-1',
      status: 'pending',
    } as Awaited<ReturnType<typeof createPM>>);
  });

  afterEach(() => {
    vi.clearAllMocks();
    invalidateSpy.mockRestore();
  });

  type PmFormDataOverrides = Partial<
    Omit<WorkOrderFormData, 'equipmentId'> & { equipmentId?: string | null }
  >;

  const buildPmFormData = (
    overrides: PmFormDataOverrides = {},
  ): WorkOrderFormData => ({
    title: 'Test Work Order',
    description: 'Test Description',
    priority: 'medium',
    hasPM: true,
    pmTemplateId: 'template-1',
    assigneeId: null,
    isHistorical: false,
    ...overrides,
  } as WorkOrderFormData);

  async function renderActionsHarness(
    pmData: TestComponentProps['pmData'] = null,
  ) {
    let capturedActions: ReturnType<typeof useWorkOrderDetailsActions> | undefined;

    render(
      <TestComponent
        workOrderId="wo-1"
        organizationId="org-1"
        pmData={pmData}
        onReady={(actions) => {
          capturedActions = actions;
        }}
      />,
    );

    await waitFor(() => {
      expect(capturedActions).toBeDefined();
    });

    return capturedActions!;
  }

  it.each([
    ['form', 'other', 'form'], [undefined, 'fallback', 'fallback'],
  ])('chooses the reviewed equipment for PM creation (%s, %s)', async (equipmentId, fallback, expected) => {
    const actions = await renderActionsHarness();
    await actions.handleUpdateWorkOrder(buildPmFormData({ equipmentId }), false, fallback);
    expect(mockMutateAsync.mock.calls[0][0].inspection.equipmentId).toBe(expected);
    expect(createPM).not.toHaveBeenCalled();
  });

  it.each([undefined, null, ''])('rejects a missing equipment id (%s) without changing has_pm', async equipmentId => {
    const actions = await renderActionsHarness();
    await expect(actions.handleUpdateWorkOrder(buildPmFormData({ equipmentId }), false)).rejects.toThrow();
    expect(mockMutateAsync).not.toHaveBeenCalled();
  });

  it('rejects a missing template before enabling PM', async () => {
    const actions = await renderActionsHarness();
    await expect(actions.handleUpdateWorkOrder(buildPmFormData({ pmTemplateId: null }), false, 'eq')).rejects.toThrow();
    expect(mockMutateAsync).not.toHaveBeenCalled();
  });
});

describe('useWorkOrderDetailsActions - PM template management', () => {
  let mockMutateAsync: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    mockMutateAsync = vi.fn().mockResolvedValue({ id: 'wo-1', title: 'Updated Work Order' });
    vi.mocked(useUpdateWorkOrder).mockReturnValue({
      mutateAsync: mockMutateAsync,
      isPending: false,
    } as unknown as ReturnType<typeof useUpdateWorkOrder>);
    vi.mocked(pmChecklistTemplatesService.getTemplate).mockResolvedValue({ ...mockPMTemplate, id: 'template-2' });
    vi.mocked(createPM).mockResolvedValue({ id: 'pm-new' } as Awaited<ReturnType<typeof createPM>>);
    vi.mocked(updatePM).mockResolvedValue({ id: 'pm-1' } as Awaited<ReturnType<typeof updatePM>>);
    vi.mocked(deletePM).mockResolvedValue(true);
  });

  type PmFormDataOverrides = Partial<
    Omit<WorkOrderFormData, 'equipmentId'> & { equipmentId?: string | null }
  >;

  const buildPmFormData = (
    overrides: PmFormDataOverrides = {},
  ): WorkOrderFormData => ({
    title: 'Test Work Order',
    description: 'Test Description',
    priority: 'medium',
    hasPM: true,
    pmTemplateId: 'template-2',
    assigneeId: null,
    isHistorical: false,
    ...overrides,
  } as WorkOrderFormData);

  async function renderActionsHarness(
    pmData: TestComponentProps['pmData'] = null,
  ) {
    let capturedActions: ReturnType<typeof useWorkOrderDetailsActions> | undefined;

    render(
      <TestComponent
        workOrderId="wo-1"
        organizationId="org-1"
        pmData={pmData}
        onReady={(actions) => {
          capturedActions = actions;
        }}
      />,
    );

    await waitFor(() => {
      expect(capturedActions).toBeDefined();
    });

    return capturedActions!;
  }

  it('adds PM to an active work order without an existing PM row', async () => {
    const capturedActions = await renderActionsHarness(null);
    const formData = buildPmFormData({ equipmentId: 'eq-1' }) as WorkOrderFormData;

    await capturedActions.handleUpdateWorkOrder(formData, false, 'eq-1');

    expect(mockMutateAsync.mock.calls[0][0]).toMatchObject({
      serverUpdatedAt: 'order-v1', inspection: { action: 'create', equipmentId: 'eq-1', templateId: 'template-2' },
    });
    expect(createPM).not.toHaveBeenCalled();
  });

  it('changes PM template and resets PM checklist data only', async () => {
    const capturedActions = await renderActionsHarness({
      id: 'pm-1',
      equipment_id: 'eq-1',
      template_id: 'template-1',
      updated_at: 'reviewed',
    });

    const formData = buildPmFormData({
      equipmentId: 'eq-1',
      pmTemplateId: 'template-2',
    }) as WorkOrderFormData;

    await capturedActions.handleUpdateWorkOrder(formData, true, 'eq-1');

    expect(mockMutateAsync.mock.calls[0][0].inspection).toMatchObject({
      action: 'replace', id: 'pm-1', version: 'reviewed', templateId: 'template-2', status: 'pending',
    });
    expect(updatePM).not.toHaveBeenCalled();
  });

  it('P1/P2 submits the reviewed removal and work order as a single operation', async () => {
    const capturedActions = await renderActionsHarness({
      id: 'pm-1', equipment_id: 'eq-1', template_id: 'template-1', updated_at: 'reviewed',
    });

    const formData = buildPmFormData({
      hasPM: false,
      pmTemplateId: null,
      equipmentId: 'eq-1',
    }) as WorkOrderFormData;

    await capturedActions.handleUpdateWorkOrder(formData, true, 'eq-1');

    expect(deletePM).not.toHaveBeenCalled();
    expect(mockMutateAsync.mock.calls[0][0]).toMatchObject({
      data: { title: formData.title }, inspection: { action: 'remove', version: 'reviewed', status: 'pending' },
    });
  });

  it('returns confirmation_required when changing template on PM with meaningful data', async () => {
    const capturedActions = await renderActionsHarness({
      id: 'pm-1',
      equipment_id: 'eq-1',
      template_id: 'template-1',
      checklist_data: [{ id: 'item-1', condition: 'good' }],
    });

    const formData = buildPmFormData({
      equipmentId: 'eq-1',
      pmTemplateId: 'template-2',
    }) as WorkOrderFormData;

    const outcome = await capturedActions.handleUpdateWorkOrder(formData, true, 'eq-1');

    expect(outcome).toBe('confirmation_required');
    expect(updatePM).not.toHaveBeenCalled();
    expect(mockMutateAsync).not.toHaveBeenCalled();
  });

  it('returns completed after confirming a deferred PM template change', async () => {
    const capturedActions = await renderActionsHarness({
      id: 'pm-1',
      equipment_id: 'eq-1',
      template_id: 'template-1',
      checklist_data: [{ id: 'item-1', condition: 'good' }],
      updated_at: 'reviewed',
    });

    const formData = buildPmFormData({
      equipmentId: 'eq-1',
      pmTemplateId: 'template-2',
    }) as WorkOrderFormData;

    await capturedActions.handleUpdateWorkOrder(formData, true, 'eq-1');
    await capturedActions.handleConfirmPMChange();

    await waitFor(() => {
      expect(mockMutateAsync.mock.calls[0][0].inspection.version).toBe('reviewed');
      expect(mockMutateAsync).toHaveBeenCalled();
    });
  });

  it('requires an available offline template before queueing either change, then retries from the org cache', async () => {
    const connection = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const enqueue = vi.spyOn(OfflineAwareWorkOrderService.prototype, 'updatePM')
      .mockResolvedValue({ queuedOffline: true, data: null });
    try {
      let actions!: ReturnType<typeof useWorkOrderDetailsActions>;
      let cache!: QueryClient;
      render(<TestComponent
        workOrderId="wo-1"
        organizationId="org-1"
        pmData={{ id: 'pm-1', template_id: 'template-1', updated_at: 'v1', notes: 'Reviewed' }}
        onReady={(next, client) => { actions = next; cache = client; }}
      />);
      const template = { ...mockPMTemplate, id: 'template-2' };
      cache.setQueryData(queryKeys.pmTemplates.list('other-org'), [template]);
      vi.mocked(pmChecklistTemplatesService.getTemplate).mockRejectedValue(new Error('Offline'));
      const confirm = async () => {
        await actions.handleUpdateWorkOrder(buildPmFormData(), true, 'eq-1');
        return actions.handleConfirmPMChange();
      };
      expect(await confirm()).toBe(false);
      expect(mockMutateAsync).not.toHaveBeenCalled();
      expect(enqueue).not.toHaveBeenCalled();
      cache.setQueryData(queryKeys.pmTemplates.list('org-1'), [template]);
      expect(await confirm()).toBe(true);
      expect(mockMutateAsync).toHaveBeenCalledTimes(1);
      expect(mockMutateAsync.mock.calls[0][0].inspection).toMatchObject({
        version: 'v1', templateId: 'template-2', items: [expect.objectContaining({ id: 'item-1' })],
      });
      expect(enqueue).not.toHaveBeenCalled();
    } finally {
      connection.mockRestore();
      enqueue.mockRestore();
    }
  });

  it('refuses a replacement without a reviewed revision', async () => {
    const actions = await renderActionsHarness({ id: 'pm-1', template_id: 'template-1', notes: 'Reviewed' });
    await actions.handleUpdateWorkOrder(buildPmFormData(), true, 'eq-1');
    await actions.handleConfirmPMChange();
    expect(updatePM).not.toHaveBeenCalled();
    expect(mockMutateAsync).not.toHaveBeenCalled();
  });

  it('does not transfer confirmation to a newer signature during a refetch', async () => {
    const pm = { id: 'pm-1', template_id: 'template-1', updated_at: 'v1', notes: 'Reviewed' };
    let actions!: ReturnType<typeof useWorkOrderDetailsActions>;
    const props = {
      workOrderId: 'wo-1', organizationId: 'org-1',
      onReady: (value: typeof actions) => { actions = value; },
    };
    const view = render(<TestComponent {...props} pmData={pm} />);
    await actions.handleUpdateWorkOrder(buildPmFormData(), true, 'eq-1');
    view.rerender(<TestComponent {...props} pmData={{ ...pm, status: 'completed', updated_at: 'v2' }} />);
    await actions.handleConfirmPMChange();
    expect(updatePM).not.toHaveBeenCalled();
    expect(mockMutateAsync).not.toHaveBeenCalled();
  });

  it.each(['rejection', 'missing', 'empty', 'invalid'])('keeps the inspection on template %s and permits a fresh retry', async failure => {
    const actions = await renderActionsHarness({
      id: 'pm-1', template_id: 'template-1', updated_at: 'v1', notes: 'Reviewed',
    });
    const lookup = vi.mocked(pmChecklistTemplatesService.getTemplate);
    if (failure === 'rejection') lookup.mockRejectedValueOnce(new Error('unavailable'));
    else lookup.mockResolvedValueOnce(failure === 'missing' ? null : {
      ...mockPMTemplate, id: 'template-2',
      template_data: failure === 'empty' ? [] : [{ ...mockChecklistData[0], id: '' }],
    });
    const submit = () => actions.handleUpdateWorkOrder(buildPmFormData(), true, 'eq-1');
    await submit();
    await actions.handleConfirmPMChange();
    expect(updatePM).not.toHaveBeenCalled();
    expect(mockMutateAsync).not.toHaveBeenCalled();
    expect(await submit()).toBe('confirmation_required');
    await actions.handleConfirmPMChange();
    expect(updatePM).not.toHaveBeenCalled();
    expect(mockMutateAsync).toHaveBeenCalledTimes(1);
  });
});

describe('useWorkOrderDetailsActions - handleStatusUpdate cache refresh (#1278)', () => {
  let invalidateSpy: ReturnType<typeof vi.spyOn>;
  let mockMutateAsync: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    invalidateSpy = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    mockMutateAsync = vi.fn().mockResolvedValue({ id: 'wo-1' });
    vi.mocked(useUpdateWorkOrder).mockReturnValue({
      mutateAsync: mockMutateAsync,
      isPending: false,
    } as unknown as ReturnType<typeof useUpdateWorkOrder>);
  });

  afterEach(() => {
    invalidateSpy.mockRestore();
  });

  it('invalidates workOrderKeys.detail so Reopen work order refreshes the details page', async () => {
    let capturedActions: ReturnType<typeof useWorkOrderDetailsActions> | undefined;

    render(
      <TestComponent
        workOrderId="wo-1"
        organizationId="org-1"
        pmData={null}
        onReady={(actions) => {
          capturedActions = actions;
        }}
      />,
    );

    await waitFor(() => {
      expect(capturedActions).toBeDefined();
    });

    invalidateSpy.mockClear();
    capturedActions!.handleStatusUpdate();

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['work-orders', 'detail', 'org-1', 'wo-1'],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['work-orders', 'list'],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['preventativeMaintenance', 'wo-1'],
    });
  });
});

