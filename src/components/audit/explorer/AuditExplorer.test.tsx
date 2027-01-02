import React from 'react';
import { render, screen, fireEvent, act, waitFor } from '@vitest-harness/utils/test-utils';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  AuditLogTimelineRow,
  FormattedAuditEntry,
} from '@/types/audit';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const exportToCsvMock = vi.fn();
const exportToJsonMock = vi.fn();
const useOrganizationAuditLogMock = vi.fn();
const useAuditTimelineMock = vi.fn();

vi.mock('@/hooks/useAuditLog', () => ({
  useOrganizationAuditLog: (...args: unknown[]) => useOrganizationAuditLogMock(...args),
  useAuditTimeline: (...args: unknown[]) => useAuditTimelineMock(...args),
  useAuditExport: () => ({ exportToCsv: exportToCsvMock, exportToJson: exportToJsonMock }),
  deriveTimelineBucket: () => 'hour' as const,
}));

vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({
    canManageOrganization: () => true,
  }),
}));

// Capture the histogram's onBucketClick prop so the test can fire it directly.
let capturedOnBucketClick: ((iso: string) => void) | undefined;
vi.mock('./AuditTimelineHistogram', () => ({
  AuditTimelineHistogram: ({
    onBucketClick,
  }: {
    onBucketClick?: (iso: string) => void;
  }) => {
    capturedOnBucketClick = onBucketClick;
    return <div data-testid="histogram-stub" />;
  },
}));

// Stub the resizable panels so the layout renders even without a real layout
// engine; we just want to verify the panels are present.
vi.mock('@/components/ui/resizable', () => ({
  ResizablePanelGroup: ({
    children,
    id,
  }: {
    children: React.ReactNode;
    id?: string;
  }) => (
    <div data-testid="resizable-panel-group" data-resizable-group-id={id}>
      {children}
    </div>
  ),
  ResizablePanel: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="resizable-panel">{children}</div>
  ),
  ResizableHandle: () => <div data-testid="resizable-handle" />,
}));

vi.mock('@/components/audit/AuditLogToolbar', () => ({
  default: ({ onTimeRangeChange, onClear, onExportCsv, onExportJson, onFilterChange, downloadDisabled }: React.ComponentProps<
    typeof import('@/components/audit/AuditLogToolbar').default
  >) => (
    <>
      <button data-testid="audit-log-toolbar" onClick={() => onTimeRangeChange('last_24h')}>Last 24 hours</button>
      <input aria-label="Search" onChange={event => onFilterChange({ search: event.target.value })} />
      <button onClick={() => onTimeRangeChange('custom', '2026-04-10T05:00:00.000Z', '2026-04-11T05:00:00.000Z')}>Today</button>
      <button onClick={onClear}>Reset filters</button>
      <button disabled={downloadDisabled} onClick={onExportCsv}>CSV</button>
      <button disabled={downloadDisabled} onClick={onExportJson}>JSON</button>
      <button onClick={() => onFilterChange({ entityType: 'equipment', entityId: 'linked' })}>Change type</button>
    </>
  ),
}));

// Import after mocks so the explorer pulls the mocked hooks.
import { AuditExplorer } from './AuditExplorer';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeEntry(id: string): FormattedAuditEntry {
  return {
    id,
    organization_id: 'org-1',
    entity_type: 'equipment',
    entity_id: 'ent-' + id,
    entity_name: 'Forklift ' + id,
    action: 'UPDATE',
    actor_id: 'actor-1',
    actor_name: 'Test User',
    actor_email: 'test@example.com',
    changes: {},
    metadata: {},
    created_at: '2026-04-20T10:00:00.000Z',
    actionLabel: 'Updated',
    entityTypeLabel: 'Equipment',
    changeCount: 0,
  };
}

const sampleTimeline: AuditLogTimelineRow[] = [
  { bucket: '2026-04-20T10:00:00.000Z', action: 'UPDATE', count: 3 },
];

beforeEach(() => {
  exportToCsvMock.mockReset();
  exportToJsonMock.mockReset();
  capturedOnBucketClick = undefined;
  globalThis.localStorage?.clear();

  useOrganizationAuditLogMock.mockReturnValue({
    data: {
      data: [makeEntry('a'), makeEntry('b'), makeEntry('c')],
      totalCount: 3,
      hasMore: false,
    },
    isLoading: false,
    error: null,
  });

  useAuditTimelineMock.mockReturnValue({
    data: sampleTimeline,
    isLoading: false,
    error: null,
  });
});

describe('AuditExplorer', () => {
  it('explains the download limit before an oversized request', () => {
    useOrganizationAuditLogMock.mockReturnValue({ data: { data: [], totalCount: 10001 } });
    const { rerender } = render(<AuditExplorer organizationId="org-1" />);
    expect(screen.getByText(/add filters to download/i)).toHaveTextContent((10000).toLocaleString());
    expect(screen.getByText('CSV')).toBeDisabled();
    expect(screen.getByText('JSON')).toBeDisabled();
    useOrganizationAuditLogMock.mockReturnValue({ data: { data: [], totalCount: 10000 } });
    rerender(<AuditExplorer organizationId="org-1" />);
    expect(screen.getByText('CSV')).toBeEnabled();
  });

  it('shows the exact event count and withholds a partial timeline', () => {
    useOrganizationAuditLogMock.mockReturnValue({ data: { data: [], totalCount: 1201 } });
    render(<AuditExplorer organizationId="org-1" />);
    expect(screen.getByText((1201).toLocaleString())).toBeInTheDocument();
    expect(screen.getByText(/timeline counts differ/i)).toBeInTheDocument();
    expect(screen.queryByText('Create events')).not.toBeInTheDocument();
  });

  it('offers a retry when events fail instead of suggesting wider filters', () => {
    const refetch = vi.fn();
    useOrganizationAuditLogMock.mockReturnValue({ isError: true, refetch });
    render(<AuditExplorer organizationId="org-1" />);
    expect(screen.queryByText(/no audit entries/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it('keeps the full rolling 24 hours and advances both bounds on refresh', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-04-21T10:01:00Z'));
      render(<AuditExplorer organizationId="org-1" />);
      fireEvent.click(screen.getByText('Last 24 hours'));
      expect(useOrganizationAuditLogMock.mock.calls.at(-1)?.[1]).toMatchObject({
        dateFrom: '2026-04-20T10:01:00.000Z', dateTo: '2026-04-21T10:01:00.000Z',
      });
      vi.setSystemTime(new Date('2026-04-21T10:09:00Z'));
      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
      expect(useOrganizationAuditLogMock.mock.calls.at(-1)?.[1]).toMatchObject({
        dateFrom: '2026-04-20T10:09:00.000Z', dateTo: '2026-04-21T10:09:00.000Z',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a clicked partial bucket inside the visible period', () => {
    render(<AuditExplorer organizationId="org-1" />);
    const dateTo = useOrganizationAuditLogMock.mock.calls.at(-1)?.[1].dateTo;
    const start = Math.floor((Date.parse(dateTo) - 1) / 3600000) * 3600000;
    act(() => capturedOnBucketClick?.(new Date(start).toISOString()));
    expect(useOrganizationAuditLogMock.mock.calls.at(-1)?.[1]).toMatchObject({
      dateFrom: new Date(start).toISOString(), dateTo,
    });
  });

  it('uses the displayed snapshot for both downloads and clears record and time filters', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      render(<AuditExplorer organizationId="org-1" initialFilters={{ entityType: 'work_order', entityId: 'linked' }} />);
      fireEvent.click(screen.getByText('Last 24 hours'));
      const snapshot = useOrganizationAuditLogMock.mock.calls.at(-1)?.[1];
      vi.setSystemTime(Date.now() + 3600000);
      await act(async () => { fireEvent.click(screen.getByText('CSV')); });
      await act(async () => { fireEvent.click(screen.getByText('JSON')); });
      expect(exportToCsvMock).toHaveBeenCalledWith(snapshot, expect.any(Function));
      expect(exportToJsonMock).toHaveBeenCalledWith(snapshot, expect.any(Function));
      fireEvent.click(screen.getByText('Change type'));
      expect(useOrganizationAuditLogMock.mock.calls.at(-1)?.[1].entityId).toBeUndefined();
      fireEvent.click(screen.getByText('Reset filters'));
      const filters = useOrganizationAuditLogMock.mock.calls.at(-1)?.[1];
      expect(filters.entityType).toBeUndefined();
      expect(Date.parse(filters.dateTo) - Date.parse(filters.dateFrom)).toBe(30 * 86400000);
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens the full record history and filters the inspector by actor ID', () => {
    render(<AuditExplorer organizationId="org-1" initialFilters={{ entityId: 'linked' }} />);
    expect(useOrganizationAuditLogMock.mock.calls.at(-1)?.[1].dateFrom).toBe('1970-01-01T00:00:00.000Z');
    fireEvent.click(screen.getAllByTestId('audit-log-list-row')[0]);
    fireEvent.click(screen.getByText('Filter by this person'));
    expect(useOrganizationAuditLogMock.mock.calls.at(-1)?.[1]).toMatchObject({
      actorId: 'actor-1', entityId: 'linked',
    });
    fireEvent.click(screen.getByText('Reset filters'));
    expect(useOrganizationAuditLogMock.mock.calls.at(-1)?.[1].actorId).toBeUndefined();
  });

  it('does not show an empty result when offline without cached events', () => {
    useOrganizationAuditLogMock.mockReturnValue({ isPaused: true });
    render(<AuditExplorer organizationId="org-1" />);
    expect(screen.getByText(/Reconnect to load audit events/)).toBeInTheDocument();
    expect(screen.queryByText(/No audit entries found/)).not.toBeInTheDocument();
  });

  it('holds both searches until typing settles', () => {
    vi.useFakeTimers();
    try {
      render(<AuditExplorer organizationId="org-1" />);
      const input = screen.getByLabelText('Search');
      fireEvent.change(input, { target: { value: 'lo' } });
      act(() => vi.advanceTimersByTime(200));
      fireEvent.change(input, { target: { value: 'loader' } });
      act(() => vi.advanceTimersByTime(200));
      expect(useOrganizationAuditLogMock.mock.calls.at(-1)?.[3].enabled).toBe(false);
      expect(useAuditTimelineMock.mock.calls.at(-1)?.[2].enabled).toBe(false);
      act(() => vi.advanceTimersByTime(50));
      expect(useOrganizationAuditLogMock.mock.calls.at(-1)?.[3].enabled).toBe(true);
      expect(useAuditTimelineMock.mock.calls.at(-1)?.[2].enabled).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps today’s custom page boundary stable until an explicit refresh', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-04-10T12:00:00Z'));
      useOrganizationAuditLogMock.mockReturnValue({ data: { data: [makeEntry('a')], totalCount: 250 } });
      render(<AuditExplorer organizationId="org-1" />);
      fireEvent.click(screen.getByText('Today'));
      vi.setSystemTime(new Date('2026-04-10T15:00:00Z'));
      fireEvent.click(screen.getByText('Next'));
      expect(useOrganizationAuditLogMock.mock.calls.at(-1)?.[1].dateTo).toBe('2026-04-10T12:00:00.000Z');
      expect(useAuditTimelineMock.mock.calls.at(-1)?.[1].dateTo).toBe('2026-04-10T12:00:00.000Z');
      fireEvent.click(screen.getByText('Refresh'));
      expect(useOrganizationAuditLogMock.mock.calls.at(-1)?.[1].dateTo).toBe('2026-04-10T15:00:00.000Z');
      expect(useOrganizationAuditLogMock.mock.calls.at(-1)?.[2].page).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('starts keyboard selection at the first event of the next page', () => {
    useOrganizationAuditLogMock.mockImplementation((_org, _filters, pagination) => ({
      data: { data: [makeEntry('a' + pagination.page), makeEntry('b' + pagination.page)], totalCount: 202 },
    }));
    render(<AuditExplorer organizationId="org-1" />);
    fireEvent.keyDown(screen.getByRole('grid'), { key: 'ArrowDown' });
    fireEvent.click(screen.getByText('Next'));
    fireEvent.keyDown(screen.getByRole('grid'), { key: ' ' });
    expect(screen.getAllByRole('row')[0]).toHaveAttribute('aria-selected', 'true');
  });

  it('uses last_30d as the default time range preset', () => {
    render(<AuditExplorer organizationId="org-1" />);

    const initialQueryArgs = useOrganizationAuditLogMock.mock.calls.at(0)?.[1] as
      | { dateFrom?: string; dateTo?: string }
      | undefined;
    expect(initialQueryArgs?.dateFrom).toBeTruthy();
    expect(initialQueryArgs?.dateTo).toBeTruthy();
    const from = new Date(initialQueryArgs!.dateFrom!);
    const to = new Date(initialQueryArgs!.dateTo!);
    const spanDays = (to.getTime() - from.getTime()) / (24 * 60 * 60 * 1000);
    expect(spanDays).toBeGreaterThanOrEqual(29.5);
    expect(spanDays).toBeLessThanOrEqual(30.5);
  });

  it('renders the dashboard grid widgets (metrics, timeline, events)', () => {
    render(<AuditExplorer organizationId="org-1" />);

    expect(screen.getByTestId('audit-explorer')).toBeInTheDocument();
    expect(screen.getByTestId('audit-log-toolbar')).toBeInTheDocument();
    expect(screen.getByTestId('audit-dashboard-grid')).toBeInTheDocument();
    expect(screen.getByTestId('audit-widget-metrics')).toBeInTheDocument();
    expect(screen.getByTestId('audit-widget-timeline')).toBeInTheDocument();
    expect(screen.getByTestId('audit-widget-events')).toBeInTheDocument();
    expect(screen.getByTestId('histogram-stub')).toBeInTheDocument();
    expect(screen.getByTestId('audit-stats-cards')).toBeInTheDocument();
  });

  it('shows the events table full width until a row is selected (#1166)', () => {
    render(<AuditExplorer organizationId="org-1" />);

    // The list stays mounted, even as the inspector opens and closes.
    const grid = screen.getByRole('grid');
    grid.focus();
    expect(screen.queryByTestId('audit-detail-panel')).not.toBeInTheDocument();

    const rows = screen.getAllByTestId('audit-log-list-row');
    fireEvent.keyDown(grid, { key: 'ArrowDown' });
    expect(screen.getByRole('grid')).toBe(grid);
    expect(rows[1]).toHaveFocus();

    expect(screen.getByTestId('resizable-panel-group')).toBeInTheDocument();
    expect(screen.getByTestId('audit-detail-panel')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Forklift b/i })).toBeInTheDocument();
  });

  it('clicking the sole selected row again returns the table to full width', () => {
    render(<AuditExplorer organizationId="org-1" />);

    const rows = screen.getAllByTestId('audit-log-list-row');
    fireEvent.click(rows[0]);
    expect(screen.getByTestId('audit-detail-panel')).toBeInTheDocument();

    fireEvent.click(screen.getAllByTestId('audit-log-list-row')[0]);
    expect(screen.queryByTestId('audit-detail-panel')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('audit-log-list-row')[0]).toBe(rows[0]);
  });

  it('shows the bulk actions pane when multiple rows are selected (#1166)', () => {
    render(<AuditExplorer organizationId="org-1" />);

    const rows = screen.getAllByTestId('audit-log-list-row');
    fireEvent.click(rows[0]);
    fireEvent.click(screen.getAllByTestId('audit-log-list-row')[2], { ctrlKey: true });

    expect(screen.queryByTestId('audit-detail-panel')).not.toBeInTheDocument();
    expect(screen.getByTestId('audit-bulk-actions-panel')).toBeInTheDocument();
    expect(screen.getByText(/2 entries selected/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /markdown \(\.md\)/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /excel \(\.xlsx\)/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /pdf \(\.pdf\)/i })).toBeInTheDocument();

    // Clearing returns to the full-width table.
    fireEvent.click(screen.getByRole('button', { name: /clear/i }));
    expect(screen.queryByTestId('audit-bulk-actions-panel')).not.toBeInTheDocument();
  });

  it('selects nonadjacent events with the keyboard', () => {
    render(<AuditExplorer organizationId="org-1" />);
    const grid = screen.getByRole('grid');
    const rows = screen.getAllByTestId('audit-log-list-row');
    grid.focus();
    fireEvent.keyDown(grid, { key: ' ', ctrlKey: true });
    fireEvent.keyDown(grid, { key: 'ArrowDown', ctrlKey: true });
    fireEvent.keyDown(rows[1], { key: 'ArrowDown', ctrlKey: true });
    expect(rows[2]).toHaveFocus();
    fireEvent.keyDown(rows[2], { key: ' ', ctrlKey: true });
    expect(rows.map(row => row.getAttribute('aria-selected'))).toEqual(['true', 'false', 'true']);
  });

  it('supports shift-click range selection', () => {
    render(<AuditExplorer organizationId="org-1" />);

    const rows = screen.getAllByTestId('audit-log-list-row');
    fireEvent.click(rows[0]);
    fireEvent.click(screen.getAllByTestId('audit-log-list-row')[2], { shiftKey: true });

    expect(screen.getByText(/3 entries selected/i)).toBeInTheDocument();
  });

  it('narrows the time range when a histogram bar is clicked', async () => {
    render(<AuditExplorer organizationId="org-1" />);

    expect(capturedOnBucketClick).toBeTypeOf('function');
    const initialQueryArgs = useOrganizationAuditLogMock.mock.calls.at(-1)?.[1] as
      | { dateFrom?: string; dateTo?: string }
      | undefined;
    expect(initialQueryArgs?.dateFrom).toBeTruthy();
    expect(initialQueryArgs?.dateTo).toBeTruthy();
    const initialDateTo = initialQueryArgs?.dateTo;
    const start = Math.floor((Date.parse(initialDateTo!) - 7200000) / 3600000) * 3600000;

    await act(async () => {
      capturedOnBucketClick?.(new Date(start).toISOString());
    });

    await waitFor(() => {
      const updatedQueryArgs = useOrganizationAuditLogMock.mock.calls.at(-1)?.[1] as
        | { dateFrom?: string; dateTo?: string }
        | undefined;
      expect(updatedQueryArgs?.dateFrom).toBe(new Date(start).toISOString());
      // One bucket span (hour) after the bucket start.
      expect(updatedQueryArgs?.dateTo).toBe(new Date(start + 3600000).toISOString());
      expect(updatedQueryArgs?.dateTo).not.toBe(initialDateTo);
    });
  });

  it('collapses and expands dashboard widgets', () => {
    render(<AuditExplorer organizationId="org-1" />);

    expect(screen.getByTestId('audit-stats-cards')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('audit-widget-collapse-metrics'));
    expect(screen.queryByTestId('audit-stats-cards')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('audit-widget-collapse-metrics'));
    expect(screen.getByTestId('audit-stats-cards')).toBeInTheDocument();
  });

  it('offers a reset-layout control and drag handles for each widget', () => {
    render(<AuditExplorer organizationId="org-1" />);

    expect(screen.getByTestId('audit-dashboard-reset-layout')).toBeInTheDocument();
    expect(screen.getByTestId('audit-widget-drag-metrics')).toBeInTheDocument();
    expect(screen.getByTestId('audit-widget-drag-timeline')).toBeInTheDocument();
    expect(screen.getByTestId('audit-widget-drag-events')).toBeInTheDocument();
  });
});
