import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import {
  WorkOrderDetailsMobileContent,
  type WorkOrderDetailsMobileAccess,
  type WorkOrderDetailsMobileContentProps,
} from '@/features/work-orders/components/WorkOrderDetailsMobileContent';
import {
  createPreventativeMaintenanceFixture,
  createWorkOrderFixture,
} from '@/features/work-orders/utils/createWorkOrderFixture';

vi.mock('@/features/work-orders/hooks/useWorkOrderStatusChangeHandlers', () => ({
  useWorkOrderStatusChangeHandlers: () => ({
    updateStatusMutation: { isPending: false, mutateAsync: vi.fn() },
    acceptanceMutation: { isPending: false },
    isManager: true,
    isTechnician: true,
    canPerformStatusActions: () => true,
    canCompleteWorkOrder: () => true,
  }),
}));

vi.mock('@/features/work-orders/components/MobileWorkOrderCompactSummary', () => ({
  MobileWorkOrderCompactSummary: () => <div>Compact summary</div>,
}));

vi.mock('@/features/work-orders/components/WorkOrderDetailsMobile', () => ({
  WorkOrderDetailsMobile: () => null,
}));

vi.mock('@/features/work-orders/components/PMChecklistComponent', () => ({
  default: ({ readOnly }: { readOnly: boolean }) => <button disabled={readOnly}>Edit checklist</button>,
}));

vi.mock('@/features/work-orders/components/WorkOrderImagesSection', () => ({
  default: () => null,
}));

vi.mock('@/features/work-orders/components/WorkOrderNotesSection', () => ({
  default: () => null,
}));

vi.mock('@/features/work-orders/components/WorkOrderCostsSection', () => ({
  default: ({hidePrices}: {hidePrices:boolean}) => <div>{hidePrices ? 'Service parts and labor' : 'Work order costs'}</div>,
}));

vi.mock('@/features/work-orders/components/WorkOrderDetailsPMInfo', () => ({
  WorkOrderDetailsPMInfo: () => null,
}));

vi.mock('@/features/work-orders/components/WorkOrderHistoricalTimelineSection', () => ({
  WorkOrderHistoricalTimelineSection: () => null,
}));

vi.mock('@/features/work-orders/components/WorkOrderPMManagementActions', () => ({
  WorkOrderPMManagementActions: () => null,
}));

vi.mock('@/features/teams/components/CustomerContactActions', () => ({
  default: ({ emptyLabel }: { emptyLabel?: string }) => (
    <p>{emptyLabel ?? 'Customer contact actions'}</p>
  ),
}));

const workOrder = createWorkOrderFixture({
  title: 'Hydraulic repair',
  status: 'in_progress',
  priority: 'high',
  has_pm: true,
  assignee_id: 'user-1',
  created_by: 'user-2',
  created_date: '2026-01-01T00:00:00Z',
  due_date: '2026-06-01T12:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
  equipmentTeamId: 'team-1',
});

const equipment = {
  id: 'eq-1',
  organization_id: 'org-1',
  name: 'Excavator 1',
  team_id: 'team-1',
  customer_id: 'cust-1',
};

const noop = vi.fn();
const emptyRef = { current: null };

function renderMobileContent(
  overrides: Partial<WorkOrderDetailsMobileContentProps> = {},
  accessOverrides: Partial<WorkOrderDetailsMobileAccess> = {},
) {
  render(
    <WorkOrderDetailsMobileContent
      workOrder={workOrder}
      equipment={equipment as WorkOrderDetailsMobileContentProps['equipment']}
      pmData={createPreventativeMaintenanceFixture({ status: 'in_progress' })}
      currentOrganization={{ id: 'org-1', name: 'Test Org' }}
      permissionLevels={{ isManager: true, isTechnician: true }}
      pmChecklist={{ progress: 1, total: 3 }}
      pmLoading={false}
      access={{
        isWorkOrderLocked: false,
        canAddNotes: true,
        canUsePrivateNotes: true,
        canUpload: true,
        canAddCosts: true,
        canEditCosts: true,
        canViewWorkOrderCosts: true,
        ...accessOverrides,
      }}
      hideInlineNoteAddButton={true}
      shouldAutoOpenNoteForm={false}
      openNoteFormTrigger={0}
      openCaptureTrigger={0}
      footerRoleEligible={true}
      syncState={{
        isOnline: true,
        isSyncing: false,
        pendingCount: 0,
        failedCount: 0,
      }}
      mobileReviewOpen={false}
      onMobileReviewOpenChange={noop}
      pmSectionRef={emptyRef}
      notesSectionRef={emptyRef}
      costsSectionRef={emptyRef}
      stagger={() => ({})}
      onAcceptWorkOrder={noop}
      onStartWork={noop}
      onResumeWork={noop}
      onPutAssignedOnHold={noop}
      onContinueChecklist={noop}
      onAddNote={noop}
      onAddPhoto={noop}
      onComplete={noop}
      onRetrySync={noop}
      baseCanAddNotes={false}
      {...overrides}
    />,
  );
}

describe('WorkOrderDetailsMobileContent', () => {
  it('keeps a technician on another team read-only for this checklist', () => {
    renderMobileContent({
      permissionLevels: { isManager: false, isTechnician: true },
      canManagePM: false,
    });

    expect(screen.getByRole('button', { name: 'Edit checklist' })).toBeDisabled();
  });

  it('enables mobile Start work when the accepted work order has an assignee', () => {
    renderMobileContent({
      workOrder: { ...workOrder, status: 'accepted', assignee_id: 'user-1' },
    });

    expect(screen.getByRole('button', { name: /^start work$/i })).toBeEnabled();
    expect(screen.queryByText('Select an assignee to enable starting work')).not.toBeInTheDocument();
  });

  it('disables mobile Start work with guidance when the accepted work order is unassigned', () => {
    renderMobileContent({
      workOrder: { ...workOrder, status: 'accepted', assignee_id: null },
    });

    expect(screen.getByRole('button', { name: /^start work$/i })).toBeDisabled();
    expect(screen.getByText('Select an assignee to enable starting work')).toBeInTheDocument();
  });

  it('keeps next step, note, photo, and parts directly reachable in field mode', () => {
    const onParts = vi.fn();
    renderMobileContent({ onParts });

    expect(screen.getByRole('heading', { name: /next step/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /continue checklist/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /add note/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /^photo$/i })).toBeEnabled();
    screen.getByRole('button', { name: /^parts$/i }).click();
    expect(onParts).toHaveBeenCalledTimes(1);
  });

  it('shows Reopen work order on a locked completed work order', () => {
    renderMobileContent({
      workOrder: { ...workOrder, status: 'completed' },
      baseCanAddNotes: true,
      footerRoleEligible: false,
    }, { isWorkOrderLocked: true });

    expect(screen.getByRole('button', { name: /reopen work order/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /revert to accepted/i })).not.toBeInTheDocument();
  });

  it('shows Customer Contacts for managers when the equipment has a customer', () => {
    renderMobileContent();

    expect(screen.getByRole('heading', { name: /customer contacts/i })).toBeInTheDocument();
    expect(screen.getByText('No QuickBooks contacts synced yet.')).toBeInTheDocument();
  });

  it('lets Events & Times use the full width on mobile', () => {
    renderMobileContent();

    expect(screen.getByRole('button', { name: /events & times/i })).not.toHaveClass('pr-12');
  });

  it('hides Customer Contacts from requestors', () => {
    renderMobileContent({
      permissionLevels: { isManager: false, isTechnician: false },
    });

    expect(screen.queryByRole('heading', { name: /customer contacts/i })).not.toBeInTheDocument();
  });

  it('does not show workflow CTAs for requestors on submitted work orders', () => {
    renderMobileContent({
      workOrder: { ...workOrder, status: 'submitted' },
      permissionLevels: { isManager: false, isTechnician: false },
      footerRoleEligible: true,
    });

    expect(screen.queryByRole('button', { name: /accept work order/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /start work/i })).not.toBeInTheDocument();
  });

  it('keeps work order costs hidden when the viewer cannot see shop costs', () => {
    renderMobileContent({
      permissionLevels: { isManager: false, isTechnician: false },
    }, { canViewWorkOrderCosts: false });

    expect(screen.queryByText('Work order costs')).not.toBeInTheDocument();
    expect(screen.getByText('Service parts and labor')).toBeInTheDocument();
  });
});
