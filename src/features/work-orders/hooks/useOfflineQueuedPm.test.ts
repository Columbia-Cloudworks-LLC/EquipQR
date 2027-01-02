import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useOfflineQueuedPm } from './useOfflineQueuedPm';

const inputs = vi.hoisted(() => ({ queuedItems: [] as unknown[], templates: [] as unknown[] }));
vi.mock('@/contexts/OfflineQueueContext', () => ({ useOfflineQueueOptional: () => ({ queuedItems: inputs.queuedItems }) }));
vi.mock('@/features/offline-queue/utils/offlineSavedData', () => ({ useSavedCopy: () => inputs.templates }));
vi.mock('./useOfflineQueuedWorkOrder', () => ({ parseOfflineQueueItemId: () => 'parent' }));
vi.mock('@/features/pm-templates/services/preventativeMaintenanceService', () => ({
  defaultForkliftChecklist: [{ id: 'forklift' }],
}));

const parent = {
  id: 'parent', organizationId: 'shop', userId: 'tech', type: 'work_order_create',
  timestamp: 1234, status: 'pending', payload: { hasPM: true, pmTemplateId: 'pump' },
};
const inspect = (action: string) => ({
  type: 'work_order_update', status: 'pending', payload: { workOrderId: 'offline-parent',
    inspection: { action, id: 'offline-pm-parent', templateId: 'replacement', items: [{ id: 'valve' }] } },
});

describe('working on an inspection before its order syncs', () => {
  it('uses the saved template for this shop, then the latest replacement, answers and removal', () => {
    inputs.templates = [
      { id: 'pump', organization_id: 'other', template_data: [{ id: 'unrelated' }] },
      { id: 'pump', organization_id: 'shop', template_data: [{ id: 'motor' }] },
    ];
    inputs.queuedItems = [parent];
    const { result, rerender } = renderHook(() => useOfflineQueuedPm('offline-parent', 'eq'));
    expect(result.current).toMatchObject({
      template_id: 'pump', checklist_data: [{ id: 'motor' }], updated_at: new Date(1234).toISOString(),
    });
    inputs.queuedItems = [parent, inspect('replace'), { type: 'pm_update', status: 'pending',
      payload: { pmId: 'offline-pm-parent', notes: 'Checked the valve', status: 'in_progress' } }];
    rerender();
    expect(result.current).toMatchObject({
      template_id: 'replacement', notes: 'Checked the valve', status: 'in_progress', checklist_data: [{ id: 'valve' }],
    });
    inputs.queuedItems = [...inputs.queuedItems, inspect('remove')];
    rerender();
    expect(result.current).toBeNull();
  });

  it('never shows a forklift checklist for a missing pump template', () => {
    inputs.templates = [];
    inputs.queuedItems = [parent];
    expect(renderHook(() => useOfflineQueuedPm('offline-parent', 'eq')).result.current?.checklist_data).toEqual([]);
  });
});
