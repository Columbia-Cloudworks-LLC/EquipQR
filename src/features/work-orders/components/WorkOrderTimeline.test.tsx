import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import WorkOrderTimeline from '@/features/work-orders/components/WorkOrderTimeline';
import type { WorkOrder } from '@/features/work-orders/types/workOrder';

const mockUseWorkOrderTimeline = vi.fn();

vi.mock('@/hooks/useFormatTimestamp', () => ({
  useFormatTimestamp: () => ({
    formatDateTime: (value: string) => value,
  }),
}));

vi.mock('@/hooks/useResolvedAvatarUrl', () => ({
  useResolvedAvatarUrl: () => ({ data: null }),
}));

vi.mock('@/features/work-orders/hooks/useHistoricalWorkOrders', () => ({
  useWorkOrderTimeline: (...args: unknown[]) => mockUseWorkOrderTimeline(...args),
}));

const buildWorkOrder = (overrides: Partial<WorkOrder> = {}): WorkOrder => ({
  id: 'wo-1',
  organization_id: 'org-1',
  equipment_id: 'equipment-1',
  title: 'Work Order',
  description: 'Test',
  priority: 'medium',
  status: 'completed',
  created_by: 'user-1',
  created_date: '2024-01-01T08:00:00Z',
  updated_at: '2024-01-01T08:00:00Z',
  has_pm: false,
  pm_required: false,
  is_historical: false,
  acceptance_date: null,
  assignee_id: null,
  assignee_name: null,
  created_by_admin: null,
  created_by_name: null,
  completed_date: null,
  due_date: null,
  due_date_has_time: false,
  estimated_hours: null,
  historical_notes: null,
  historical_start_date: null,
  equipment_working_hours_at_creation: null,
  invoice_balance_cents: null,
  invoice_due_date: null,
  invoice_last_attempt_at: null,
  invoice_last_checked_at: null,
  invoice_last_synced_at: null,
  invoice_paid_at: null,
  invoice_sent_at: null,
  invoice_status: null,
  invoice_sync_error: null,
  primary_image_id: null,
  quickbooks_invoice_environment: null,
  quickbooks_invoice_id: null,
  quickbooks_invoice_number: null,
  quickbooks_realm_id: null,
  ...overrides,
});

describe('WorkOrderTimeline', () => {
  it('does not synthesize an updated_at event for historical work orders', () => {
    mockUseWorkOrderTimeline.mockReturnValue({
      data: [
        {
          id: 'history-1',
          work_order_id: 'wo-1',
          old_status: null,
          new_status: 'submitted',
          changed_by: 'user-1',
          changed_at: '2024-01-01T08:00:00Z',
          reason: 'Historical work order created',
          metadata: null,
          is_historical_creation: true,
          profiles: { name: 'Admin User' },
        },
        {
          id: 'history-2',
          work_order_id: 'wo-1',
          old_status: 'submitted',
          new_status: 'completed',
          changed_by: 'user-1',
          changed_at: '2024-01-05T16:00:00Z',
          reason: 'Historical status recorded',
          metadata: null,
          is_historical_creation: true,
          profiles: { name: 'Admin User' },
        },
      ],
      isLoading: false,
    });

    render(
      <WorkOrderTimeline
        workOrder={buildWorkOrder({
          title: 'Historical WO',
          updated_at: '2026-06-29T12:00:00Z',
          is_historical: true,
        })}
        showDetailedHistory
      />,
    );

    expect(screen.getByTestId('timeline-edited-indicator')).toBeInTheDocument();
    expect(screen.getByLabelText('Edited timeline')).toBeInTheDocument();
    expect(screen.getByText('2024-01-05T16:00:00Z')).toBeInTheDocument();
    expect(screen.queryByText('2026-06-29T12:00:00Z')).not.toBeInTheDocument();
    expect(screen.getAllByText('Admin User')).toHaveLength(2);
    expect(screen.getByText('Timeline').closest('div')).not.toHaveClass('pr-12');
    expect(screen.getByText('2024-01-05T16:00:00Z').closest('div')?.parentElement).not.toHaveClass('pr-12');
  });

  it('uses the completion date when there is no status history and no known actor', () => {
    mockUseWorkOrderTimeline.mockReturnValue({ data: [], isLoading: false });
    const completed = '2026-12-18T14:00:00Z';
    render(<WorkOrderTimeline workOrder={buildWorkOrder({
      status: 'completed',
      completed_date: completed,
      updated_at: '2026-12-28T12:00:00Z',
    })} />);
    expect(screen.getByText('Work completed')).toBeInTheDocument();
    expect(screen.getByText(completed)).toBeInTheDocument();
    expect(screen.getByText('Created')).toBeInTheDocument();
    expect(screen.queryByText('2026-12-28T12:00:00Z')).not.toBeInTheDocument();
  });

  it('shows the service date when a backfilled job starts with a completion event', () => {
    mockUseWorkOrderTimeline.mockReturnValue({
      data: [{
        id: 'paperwork',
        metadata: { reported_performer: 'Lee' },
        profiles: { name: 'Alex' },
        old_status: null,
        new_status: 'completed',
        is_historical_creation: true,
        changed_at: '2026-11-25T12:00:00Z',
      }],
      isLoading: false,
    });

    render(<WorkOrderTimeline workOrder={buildWorkOrder({
      status: 'completed',
      is_historical: true,
      created_date: '2026-12-27T12:00:00Z',
    })} />);

    expect(screen.getByText('Service date')).toBeInTheDocument();
    expect(screen.getByText('Recorded by')).toBeInTheDocument();
    expect(screen.getByText(/Reported performer · Lee/)).toBeVisible();
    expect(screen.getByText('Alex')).toBeVisible();
    expect(screen.getByText('2026-11-25T12:00:00Z')).toBeInTheDocument();
    expect(screen.queryByText(/created|was submitted/i)).not.toBeInTheDocument();
  });

  it('shows one consolidated creation event for a fresh assigned work order', () => {
    mockUseWorkOrderTimeline.mockReturnValue({
      data: [],
      isLoading: false,
    });

    render(
      <WorkOrderTimeline
        workOrder={buildWorkOrder({
          id: 'wo-2',
          title: 'Fresh WO',
          status: 'assigned',
          created_date: '2026-07-14T15:39:00Z',
          updated_at: '2026-07-14T15:39:00Z',
          createdByName: 'Nicholas King',
          assigneeName: 'Nicholas King',
        })}
        showDetailedHistory
      />,
    );

    expect(screen.getByText('Created & Assigned')).toBeInTheDocument();
    expect(screen.getAllByText(/Nicholas King/)).toHaveLength(1);
    expect(
      screen.getByText('Submitted by Nicholas King • Assigned to Nicholas King'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Created', { exact: true })).not.toBeInTheDocument();
    expect(screen.getAllByText('Created & Assigned')).toHaveLength(1);
  });

  it('adds a distinct current status event when history ends before the live status', () => {
    mockUseWorkOrderTimeline.mockReturnValue({
      data: [
        {
          id: 'history-1',
          work_order_id: 'wo-3',
          old_status: null,
          new_status: 'submitted',
          changed_by: 'user-1',
          changed_at: '2026-07-14T10:00:00Z',
          reason: null,
          metadata: null,
          is_historical_creation: false,
          profiles: { name: 'Nicholas King' },
        },
        {
          id: 'history-2',
          work_order_id: 'wo-3',
          old_status: 'submitted',
          new_status: 'assigned',
          changed_by: 'user-1',
          changed_at: '2026-07-14T11:00:00Z',
          reason: null,
          metadata: null,
          is_historical_creation: false,
          profiles: { name: 'Nicholas King' },
        },
      ],
      isLoading: false,
    });

    render(
      <WorkOrderTimeline
        workOrder={buildWorkOrder({
          id: 'wo-3',
          title: 'In progress WO',
          status: 'in_progress',
          created_date: '2026-07-14T10:00:00Z',
          updated_at: '2026-07-14T12:00:00Z',
          assigneeName: 'Nicholas King',
        })}
        showDetailedHistory
      />,
    );

    expect(screen.getByText('Work Started')).toBeInTheDocument();
    expect(screen.getByText('Work Assigned')).toBeInTheDocument();
    expect(screen.queryByText('Created & Assigned')).not.toBeInTheDocument();
    expect(screen.queryByTestId('timeline-edited-indicator')).not.toBeInTheDocument();
  });
});
