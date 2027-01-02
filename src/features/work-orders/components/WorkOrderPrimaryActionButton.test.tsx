import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { WorkOrderPrimaryActionButton } from './WorkOrderPrimaryActionButton';
import { applyQueuedWorkOrderChanges } from '@/features/offline-queue/utils/queuedWorkOrderChanges';
import type { WorkOrder } from '@/features/work-orders/types/workOrder';
import type { OfflineQueueUpdateItem } from '@/services/offlineQueueService';
import { AutoAssignmentBanner } from './AutoAssignmentBanner';

const mocks = vi.hoisted(() => ({ mutate: vi.fn(), pm: vi.fn(() => ({})) }));
vi.mock('@/hooks/useSimpleOrganization', () => ({ useSimpleOrganizationSafe: () => null }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
vi.mock('../hooks/useWorkOrderPermissionLevels', () => ({
  useWorkOrderPermissionLevels: () => ({ isManager: true, isTechnician: false }),
}));
vi.mock('../hooks/useWorkOrderStatusUpdate', () => ({
  useWorkOrderStatusUpdate: () => ({ mutate: mocks.mutate, isPending: false }),
}));
vi.mock('../hooks/useWorkOrderAcceptance', () => ({ useWorkOrderAcceptance: () => ({ isPending: false }) }));
vi.mock('@/features/pm-templates/hooks/usePMData', () => ({ usePMByWorkOrderId: mocks.pm }));
vi.mock('./WorkOrderAcceptanceModal', () => ({
  default: ({ workOrder }: { workOrder: { title: string; equipment_id: string } }) =>
    <p>{workOrder.title} on {workOrder.equipment_id}</p>,
}));

const order = { id: 'job', title: 'Check brakes', description: 'Front axle', equipment_id: 'truck', updated_at: 'seen' };

describe('work order actions', () => {
  it('requires confirmation before completing a desktop card', () => {
    render(<WorkOrderPrimaryActionButton organizationId="shop" workOrder={{ ...order, status: 'in_progress' }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    expect(mocks.mutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Mark as Complete' }));
    expect(mocks.mutate).toHaveBeenCalledWith({ workOrderId: 'job', newStatus: 'completed', serverUpdatedAt: 'seen' });
    expect(mocks.pm).toHaveBeenCalledWith('');
  });

  it('enables Complete when the pending edit removes the unfinished checklist', () => {
    const original = { ...order, status: 'in_progress', has_pm: true } as WorkOrder;
    const edit: OfflineQueueUpdateItem = {
      id: 'remove', type: 'work_order_update', status: 'pending', organizationId: 'shop', userId: 'me',
      timestamp: 1, retryCount: 0, maxRetries: 5, payloadSizeBytes: 0,
      payload: { workOrderId: order.id, data: {}, inspection: { action: 'remove', id: 'pm', status: 'pending', version: 'v1' } },
    };
    const projected = applyQueuedWorkOrderChanges(original, [edit]);
    render(<WorkOrderPrimaryActionButton organizationId="shop" workOrder={{
      ...order, status: 'in_progress', has_pm: Boolean(projected.has_pm),
    }} />);
    expect(screen.getByRole('button', { name: 'Complete' })).toBeEnabled();
    expect(mocks.pm).toHaveBeenLastCalledWith('');
  });

  it('opens the acceptance dialog with job and equipment context on demand', () => {
    render(<WorkOrderPrimaryActionButton organizationId="shop" workOrder={{ ...order, status: 'submitted' }} />);
    expect(screen.queryByText('Check brakes on truck')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(screen.getByText('Check brakes on truck')).toBeInTheDocument();
  });

  it('reviews all-team scope and the exact batch before assigning', () => {
    const assign = vi.fn();
    render(<AutoAssignmentBanner unassignedCount={2} orders={[order]} onAssignAll={assign} isAssigning={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Review assignments' }));
    expect(screen.getByText(/Check brakes/)).toBeInTheDocument();
    expect(screen.getByText(/regardless of your search/i)).toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Assign 1 to Me' }));
    expect(assign).toHaveBeenCalledOnce();
  });
});
