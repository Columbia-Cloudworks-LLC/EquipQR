import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HistoricalTimelineEditor } from '@/features/work-orders/components/HistoricalTimelineEditor';
import { HistoricalTimelineEditorDialog } from '@/features/work-orders/components/HistoricalTimelineEditorDialog';
import type { WorkOrderTimelineHistoryRow } from '@/features/work-orders/services/historicalTimelineService';

vi.mock('@/features/work-orders/hooks/useWorkOrderContextualAssignment', () => ({
  useWorkOrderContextualAssignment: () => ({
    assignmentOptions: [{ id: 'user-1', name: 'Alex Tech', role: 'technician' }],
    isLoading: false,
    equipmentHasNoTeam: false,
  }),
}));

const replaceTimeline = vi.hoisted(() => vi.fn());

vi.mock('@/features/work-orders/hooks/useHistoricalWorkOrders', () => ({
  useReplaceHistoricalWorkOrderTimeline: () => ({
    mutateAsync: replaceTimeline,
    isPending: false,
  }),
  useConvertWorkOrderToHistorical: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
}));

vi.mock('@/features/work-orders/hooks/useWorkOrderPermissionLevels', () => ({
  useWorkOrderPermissionLevels: () => ({
    isManager: true,
  }),
}));

const submittedAcceptedEvents = [
  {
    newStatus: 'submitted' as const,
    changedAt: new Date('2024-01-01T08:00:00Z').toISOString(),
  },
  {
    newStatus: 'accepted' as const,
    changedAt: new Date('2024-01-02T08:00:00Z').toISOString(),
  },
];

const completedTimelineEvents = [
  {
    newStatus: 'submitted' as const,
    changedAt: new Date('2024-01-01T08:00:00Z').toISOString(),
  },
  {
    newStatus: 'accepted' as const,
    changedAt: new Date('2024-01-02T08:00:00Z').toISOString(),
  },
  {
    newStatus: 'assigned' as const,
    changedAt: new Date('2024-01-03T08:00:00Z').toISOString(),
    assigneeId: 'user-1',
  },
  {
    newStatus: 'in_progress' as const,
    changedAt: new Date('2024-01-04T08:00:00Z').toISOString(),
  },
  {
    newStatus: 'completed' as const,
    changedAt: new Date('2024-01-05T08:00:00Z').toISOString(),
  },
];

describe('HistoricalTimelineEditor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('syncs rows when initialEvents change after mount', () => {
    const { rerender } = render(
      <HistoricalTimelineEditor
        organizationId="org-1"
        equipmentId="equipment-1"
        initialEvents={[
          {
            newStatus: 'submitted',
            changedAt: new Date('2024-01-01T08:00:00Z').toISOString(),
          },
        ]}
      />,
    );

    expect(screen.getByLabelText('Timeline step 1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /remove timeline event 2/i })).not.toBeInTheDocument();

    rerender(
      <HistoricalTimelineEditor
        organizationId="org-1"
        equipmentId="equipment-1"
        initialEvents={[
          {
            newStatus: 'submitted',
            changedAt: new Date('2024-01-01T08:00:00Z').toISOString(),
          },
          {
            newStatus: 'accepted',
            changedAt: new Date('2024-01-02T08:00:00Z').toISOString(),
          },
        ]}
      />,
    );

    expect(screen.getByRole('button', { name: /remove timeline event 2/i })).toBeInTheDocument();
  });

  it('explains estimated events when converting incomplete history', async () => {
    render(
      <HistoricalTimelineEditorDialog
        open
        estimatedCount={3}
        mode="convert"
        onOpenChange={vi.fn()}
        workOrderId="wo-1"
        organizationId="org-1"
        equipmentId="equipment-1"
        initialEvents={completedTimelineEvents}
      />,
    );
    expect(await screen.findByText(/times marked Estimated/i)).toBeVisible();
    expect(screen.getAllByText('Estimated')).toHaveLength(3);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /remove timeline event 5/i }));
    expect(screen.getAllByText('Estimated')).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: /add event/i }));
    expect(screen.getAllByText('Estimated')).toHaveLength(4);
    await user.click(screen.getByRole('button', { name: /remove timeline event 5/i }));
    await user.click(screen.getByRole('button', { name: /remove timeline event 4/i }));
    expect(screen.getAllByText('Estimated')).toHaveLength(2);
  });

  it('shows numbered step indicators for each timeline event', () => {
    render(
      <HistoricalTimelineEditor
        organizationId="org-1"
        equipmentId="equipment-1"
        initialEvents={submittedAcceptedEvents}
      />,
    );

    expect(screen.getByLabelText('Timeline step 1')).toBeInTheDocument();
    const removeStep2 = screen.getByRole('button', { name: /remove timeline event 2/i });
    expect(removeStep2).toHaveTextContent('2');
  });

  it('shows contextual terminal-status guidance instead of an add control when the chain ends', () => {
    render(
      <HistoricalTimelineEditor
        organizationId="org-1"
        equipmentId="equipment-1"
        initialEvents={completedTimelineEvents}
      />,
    );

    expect(screen.queryByRole('button', { name: /add event/i })).not.toBeInTheDocument();
    expect(
      screen.getByRole('status', { name: /timeline ended at terminal status/i }),
    ).toBeInTheDocument();
  });

  it('does not render reason fields for timeline events', () => {
    render(
      <HistoricalTimelineEditor
        organizationId="org-1"
        equipmentId="equipment-1"
        initialEvents={submittedAcceptedEvents}
      />,
    );

    expect(screen.queryByLabelText(/^Reason$/i)).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/optional note about this status change/i)).not.toBeInTheDocument();
  });

  it('copies the previous event timestamp when adding a new row', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(
      <HistoricalTimelineEditor
        organizationId="org-1"
        equipmentId="equipment-1"
        initialEvents={submittedAcceptedEvents}
        onChange={onChange}
      />,
    );

    await user.click(screen.getByRole('button', { name: /add event/i }));

    const latestCall = onChange.mock.calls[onChange.mock.calls.length - 1];
    const latestEvents = latestCall?.[0];
    expect(latestEvents).toHaveLength(2);
    expect(latestEvents?.[1]?.changedAt).toBe(submittedAcceptedEvents[1].changedAt);
  });

  it('renders date/time shortcuts in the timeline editor', async () => {
    const user = userEvent.setup();

    render(
      <HistoricalTimelineEditor
        organizationId="org-1"
        equipmentId="equipment-1"
        initialEvents={submittedAcceptedEvents}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Jan 1, 2024/i }));

    expect(screen.getByRole('button', { name: 'Today' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Now' })).toBeInTheDocument();
  });
});

describe('HistoricalTimelineEditorDialog', () => {
  it('edits a paper completion in place without inventing a submission or changing its status', async () => {
    const user = userEvent.setup();
    const original = new Date(2026, 10, 25, 6, 0);
    const close = vi.fn();
    render(
      <HistoricalTimelineEditorDialog
        open
        onOpenChange={close}
        workOrderId="wo-1"
        organizationId="org-1"
        equipmentId="equipment-1"
        historyRows={[{
          id: 'paper', work_order_id: 'wo-1', old_status: null, new_status: 'completed',
          changed_by: 'user-1', changed_at: original.toISOString(), is_historical_creation: true,
          reason: 'Original slip', metadata: null,
        }]}
      />,
    );

    expect(screen.getByText('Completed · Service date and time')).toBeInTheDocument();
    expect(screen.queryByText(/invalid transition/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'Save service date' });
    expect(save).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /Nov 25, 2026/i }));
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '06:01' } });
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(save).toBeEnabled();
    await user.click(save);
    expect(replaceTimeline).toHaveBeenCalledWith({
      workOrderId: 'wo-1',
      events: [{ newStatus: 'completed', changedAt: new Date(2026, 10, 25, 6, 1).toISOString() }],
    });
    expect(close).toHaveBeenCalledWith(false);
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('keeps a newly added status event row visible in create mode', async () => {
    const user = userEvent.setup();

    render(
      <HistoricalTimelineEditorDialog
        open
        onOpenChange={vi.fn()}
        workOrderId="create-mode"
        organizationId="org-1"
        equipmentId="equipment-1"
        title="Build historical timeline"
        mode="create"
        initialEvents={submittedAcceptedEvents}
      />,
    );

    expect(screen.getByLabelText('Timeline step 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /remove timeline event 2/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /remove timeline event 3/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /add event/i }));

    expect(screen.getByRole('button', { name: /remove timeline event 3/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /save timeline/i })).toBeDisabled();
  });

  it('seeds editor state when history rows arrive after the dialog opens', async () => {
    const historyRows: WorkOrderTimelineHistoryRow[] = [
      {
        id: 'hist-1',
        work_order_id: 'wo-1',
        old_status: null,
        new_status: 'submitted',
        changed_by: 'user-1',
        changed_at: '2024-01-01T08:00:00.000Z',
        reason: 'Created',
        metadata: null,
        is_historical_creation: true,
      },
      {
        id: 'hist-2',
        work_order_id: 'wo-1',
        old_status: 'submitted',
        new_status: 'accepted',
        changed_by: 'user-1',
        changed_at: '2024-01-02T08:00:00.000Z',
        reason: 'Accepted',
        metadata: null,
        is_historical_creation: true,
      },
    ];

    const { rerender } = render(
      <HistoricalTimelineEditorDialog
        open
        onOpenChange={vi.fn()}
        workOrderId="wo-1"
        organizationId="org-1"
        equipmentId="equipment-1"
        historyRows={[]}
        historyReady={false}
      />,
    );

    rerender(
      <HistoricalTimelineEditorDialog
        open
        onOpenChange={vi.fn()}
        workOrderId="wo-1"
        organizationId="org-1"
        equipmentId="equipment-1"
        historyRows={historyRows}
        historyReady
      />,
    );

    expect(screen.getByRole('button', { name: /remove timeline event 2/i })).toBeInTheDocument();
  });

  it('asks before discarding incomplete rows and allows the user to leave', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();

    render(
      <HistoricalTimelineEditorDialog
        open
        onOpenChange={onOpenChange}
        workOrderId="create-mode"
        organizationId="org-1"
        equipmentId="equipment-1"
        mode="create"
        initialEvents={submittedAcceptedEvents}
      />,
    );

    await user.click(screen.getByRole('button', { name: /add event/i }));
    await user.click(screen.getByRole('button', { name: /^cancel$/i }));

    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /discard changes/i }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('shows an in-app discard confirmation when closing with unsaved valid edits', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();

    render(
      <HistoricalTimelineEditorDialog
        open
        onOpenChange={onOpenChange}
        workOrderId="wo-1"
        organizationId="org-1"
        equipmentId="equipment-1"
        initialEvents={submittedAcceptedEvents}
      />,
    );

    await user.click(screen.getByRole('button', { name: /remove timeline event 2/i }));
    await user.click(screen.getByRole('button', { name: /^cancel$/i }));

    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(screen.getByText(/discard timeline changes/i)).toBeInTheDocument();
  });

  it('closes after confirming discard of unsaved valid edits', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();

    render(
      <HistoricalTimelineEditorDialog
        open
        onOpenChange={onOpenChange}
        workOrderId="wo-1"
        organizationId="org-1"
        equipmentId="equipment-1"
        initialEvents={submittedAcceptedEvents}
      />,
    );

    await user.click(screen.getByRole('button', { name: /remove timeline event 2/i }));
    await user.click(screen.getByRole('button', { name: /^cancel$/i }));
    await user.click(screen.getByRole('button', { name: /discard changes/i }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('closes immediately when cancel is clicked with no unsaved changes', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();

    render(
      <HistoricalTimelineEditorDialog
        open
        onOpenChange={onOpenChange}
        workOrderId="wo-1"
        organizationId="org-1"
        equipmentId="equipment-1"
        initialEvents={submittedAcceptedEvents}
      />,
    );

    await user.click(screen.getByRole('button', { name: /^cancel$/i }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('allows cancel while edit-mode history is still loading', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();

    render(
      <HistoricalTimelineEditorDialog
        open
        onOpenChange={onOpenChange}
        workOrderId="wo-1"
        organizationId="org-1"
        equipmentId="equipment-1"
        mode="edit"
        historyRows={[]}
        historyReady={false}
      />,
    );

    expect(screen.getByText(/loading historical timeline/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^cancel$/i }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
