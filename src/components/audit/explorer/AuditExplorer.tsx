/**
 * AuditExplorer — top-level shell for the /audit-log experience (issues
 * #641, #1166). Composes the toolbar with time-range picker above a
 * customizable dashboard grid (key metrics, timeline histogram, events).
 * Owns the explorer's filters / preset / selection / pagination state.
 *
 * Selection model (#1166): the events table renders full-width until rows
 * are selected. A single selection opens the detail inspector; a multi
 * selection swaps it for the bulk-actions pane (export as Markdown, Excel,
 * or PDF).
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useDebounced } from '@/hooks/useDebounced';
import { useDefaultLayout, type LayoutStorage } from 'react-resizable-panels';
import { getPreferenceLocalStorage, setPreferenceLocalStorage } from '@/lib/cookieConsent';
import { formatInTimeZone } from 'date-fns-tz';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { History } from 'lucide-react';
import EmptyState from '@/components/ui/empty-state';
import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
} from '@/components/ui/resizable';
import { Button } from '@/components/ui/button';
import {
  useAuditExport,
  useAuditTimeline,
  useOrganizationAuditLog,
  deriveTimelineBucket,
} from '@/hooks/useAuditLog';
import { usePermissions } from '@/hooks/usePermissions';
import AuditLogToolbar from '@/components/audit/AuditLogToolbar';
import { LoadError } from '@/components/common/LoadError';
import { AuditStatsCards } from '@/components/audit/AuditStatsCards';
import {
  AUDIT_EXPORT_MAX_RECORDS,
  AuditLogFilters,
  AuditLogTimelineBucket,
  AuditLogTimePreset,
  DEFAULT_AUDIT_TIME_PRESET,
  FormattedAuditEntry,
} from '@/types/audit';
import { BUCKET_MS } from './aggregate-bucket';
import { runAuditExport } from './runAuditExport';
import { AuditTimelineHistogram } from './AuditTimelineHistogram';
import { AuditLogList } from './AuditLogList';
import { AuditLogDetailPanel } from './AuditLogDetailPanel';
import { AuditLogBulkActionsPanel } from './AuditLogBulkActionsPanel';
import { AuditDashboardGrid, type AuditDashboardWidgetDef } from './AuditDashboardGrid';
import {
  applyRowClick,
  pruneSelection,
  toggleSelection,
  EMPTY_AUDIT_SELECTION,
  type AuditSelectionState,
  type RowClickModifiers,
} from './auditSelection';

const PAGE_SIZE = 200;
/** Matches AuditLogList row height — minimum one visible row in the events widget. */
const AUDIT_LIST_ROW_HEIGHT = 36;

const AUDIT_EXPLORER_LAYOUT_ID = 'audit-explorer-split';
const AUDIT_EXPLORER_PANEL_IDS = ['audit-explorer-list', 'audit-explorer-detail'] as const;

// Rolling durations are exact. The first and last UTC chart buckets may be partial.
const PRESET_CONFIG: Record<
  Exclude<AuditLogTimePreset, 'custom' | 'all'>,
  { count: number; bucket: AuditLogTimelineBucket }
> = {
  last_15m: { count: 15, bucket: 'minute' },
  last_1h: { count: 60, bucket: 'minute' },
  last_24h: { count: 24, bucket: 'hour' },
  last_7d: { count: 7, bucket: 'day' },
  last_30d: { count: 30, bucket: 'day' },
};

function presetToRange(preset: Exclude<AuditLogTimePreset, 'custom'>): {
  dateFrom: string;
  dateTo: string;
} {
  const now = new Date();
  if (preset === 'all') {
    return {
      dateFrom: '1970-01-01T00:00:00.000Z',
      dateTo: now.toISOString(),
    };
  }
  const { count, bucket } = PRESET_CONFIG[preset];
  const span = BUCKET_MS[bucket];
  return {
    dateFrom: new Date(now.getTime() - count * span).toISOString(),
    dateTo: now.toISOString(),
  };
}

export interface AuditExplorerProps {
  organizationId: string;
  layoutScope?: string;
  /** Seed for the non-time filters, used by ?entityType/?entityId deep links. */
  onRecordFilterChange?: (filters: Pick<AuditLogFilters, 'entityType' | 'entityId'>) => void;
  initialFilters?: Omit<AuditLogFilters, 'dateFrom' | 'dateTo'>;
}

export function AuditExplorer({ organizationId, layoutScope, initialFilters, onRecordFilterChange }: AuditExplorerProps) {
  const { timeZone } = useFormatTimestamp();
  const rangeLabel = (iso: string) => formatInTimeZone(iso, timeZone, 'MMM d, yyyy HH:mm:ss.SSS xxx');
  const { canManageOrganization } = usePermissions();
  const canExport = canManageOrganization();

  const splitStorage = useMemo<LayoutStorage>(() => {
    const key = AUDIT_EXPLORER_LAYOUT_ID + ':' + layoutScope;
    return {
      getItem: () => layoutScope ? getPreferenceLocalStorage(key) : null,
      setItem: (_, value) => { if (layoutScope) setPreferenceLocalStorage(key, value); },
    };
  }, [layoutScope]);
  const explorerLayout = useDefaultLayout({
    id: AUDIT_EXPLORER_LAYOUT_ID,
    storage: splitStorage,
    onlySaveAfterUserInteractions: true,
    panelIds: [...AUDIT_EXPLORER_PANEL_IDS],
  });

  const initialPreset = initialFilters?.entityId ? 'all' : DEFAULT_AUDIT_TIME_PRESET;
  const [preset, setPreset] = useState<AuditLogTimePreset>(initialPreset);
  const [requestedRange, setRange] = useState(() => presetToRange(initialPreset));
  const [snapshot, setSnapshot] = useState(Date.now);
  // Keep the requested calendar end for the picker, but freeze the upper
  // bound shared by pages, the chart and downloads until explicit refresh.
  const range = useMemo(() => {
    if (preset !== 'custom' || Date.parse(requestedRange.dateTo) <= snapshot) return requestedRange;
    return {
      dateFrom: requestedRange.dateFrom,
      dateTo: new Date(Math.max(Date.parse(requestedRange.dateFrom), snapshot)).toISOString(),
    };
  }, [requestedRange, preset, snapshot]);
  const [actorName, setActorName] = useState<string>();

  // Non-time filters (entity type / action / actor / search). Pagination resets
  // whenever any filter or the time range changes.
  const [localFilters, setOtherFilters] = useState<
    Omit<AuditLogFilters, 'dateFrom' | 'dateTo'>
  >(() => initialFilters ?? {});
  const otherFilters = useMemo(() => onRecordFilterChange ? {
    ...localFilters,
    entityId: initialFilters?.entityId,
    entityType: initialFilters?.entityType,
  } : localFilters, [localFilters, initialFilters, onRecordFilterChange]);
  const [page, setPage] = useState(1);
  const [selection, setSelection] = useState<AuditSelectionState>(EMPTY_AUDIT_SELECTION);

  const filtersForQuery: AuditLogFilters = useMemo(
    () => ({
      ...otherFilters,
      dateFrom: range.dateFrom,
      dateTo: range.dateTo,
    }),
    [otherFilters, range]
  );

  const bucket = useMemo(
    () => deriveTimelineBucket(range.dateFrom, range.dateTo),
    [range.dateFrom, range.dateTo]
  );

  const settledSearch = useDebounced(otherFilters.search, 250);
  const searching = !!otherFilters.search && settledSearch !== otherFilters.search;
  const listQuery = useOrganizationAuditLog(organizationId, filtersForQuery, {
    page,
    pageSize: PAGE_SIZE,
  }, { enabled: !searching });
  const timelineQuery = useAuditTimeline(organizationId, {
    bucket,
    dateFrom: range.dateFrom,
    dateTo: range.dateTo,
    filters: otherFilters,
  }, { enabled: !searching });

  const eventsPaused = listQuery.isPaused && !listQuery.data;
  const timelinePaused = timelineQuery.isPaused && !timelineQuery.data;
  const entries = useMemo(
    () => listQuery.data?.data ?? [],
    [listQuery.data]
  );
  const totalCount = listQuery.data?.totalCount ?? 0;
  const overExportLimit = totalCount > AUDIT_EXPORT_MAX_RECORDS;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  const [isExporting, setIsExporting] = useState(false);
  const [exportProgressLabel, setExportProgressLabel] = useState<string | undefined>(
    undefined
  );
  const { exportToCsv, exportToJson } = useAuditExport(organizationId);

  // Drop selected ids that no longer exist when the entry list changes shape
  // so we never leave now-orphaned entries highlighted in the panels.
  const lastEntriesKeyRef = useRef<string>('');
  useEffect(() => {
    const key = entries.map((e) => e.id).join(',');
    if (key === lastEntriesKeyRef.current) return;
    lastEntriesKeyRef.current = key;
    setSelection((prev) => pruneSelection(prev, entries));
  }, [entries]);

  const selectedEntries = useMemo(
    () => entries.filter((e) => selection.ids.has(e.id)),
    [entries, selection.ids]
  );

  const selectedCount = selectedEntries.length;

  const clearSelection = () => setSelection(EMPTY_AUDIT_SELECTION);

  const handleRowClick = (entry: FormattedAuditEntry, modifiers: RowClickModifiers) => {
    setSelection((prev) => applyRowClick(prev, entries, entry, modifiers));
  };

  const handleCheckboxToggle = (entry: FormattedAuditEntry) => {
    setSelection((prev) => toggleSelection(prev, entry.id));
  };

  const handlePresetChange = (
    nextPreset: AuditLogTimePreset,
    isoFrom?: string,
    isoTo?: string
  ) => {
    setPreset(nextPreset);
    setPage(1);
    clearSelection();
    if (nextPreset === 'custom' && isoFrom && isoTo) {
      setSnapshot(Date.now());
      setRange({ dateFrom: isoFrom, dateTo: isoTo });
    } else if (nextPreset !== 'custom') {
      setRange(presetToRange(nextPreset));
    }
  };

  const handleBucketClick = (bucketIso: string) => {
    // Boundary bars can represent only a fraction of a UTC bucket.
    const start = Date.parse(bucketIso);
    const from = Math.max(start, Date.parse(range.dateFrom));
    const to = Math.min(start + BUCKET_MS[bucket], Date.parse(range.dateTo));
    if (from < to) {
      handlePresetChange('custom', new Date(from).toISOString(), new Date(to).toISOString());
    }
  };

  const handleFilterChange = (next: AuditLogFilters) => {
    // The time range is owned by the picker, not the filter popover, so we
    // intentionally drop dateFrom / dateTo when reading filter changes back.
    const nextRecord = {
      entityType: next.entityType,
      entityId: next.entityType === otherFilters.entityType ? next.entityId : undefined,
    };
    if (nextRecord.entityId !== otherFilters.entityId || nextRecord.entityType !== otherFilters.entityType) {
      onRecordFilterChange?.(nextRecord);
    }
    setOtherFilters({
      ...nextRecord,
      action: next.action,
      actorId: next.actorId,
      search: next.search,
    });
    setPage(1);
    clearSelection();
  };

  const handleClearFilters = () => {
    if (otherFilters.entityId || otherFilters.entityType) onRecordFilterChange?.({});
    setOtherFilters({});
    handlePresetChange(DEFAULT_AUDIT_TIME_PRESET);
  };

  const refreshRange = () => {
    if (preset === 'custom' && Date.parse(requestedRange.dateTo) > snapshot) {
      handlePresetChange('custom', requestedRange.dateFrom, requestedRange.dateTo);
    } else if (preset === 'custom') {
      void listQuery.refetch();
      void timelineQuery.refetch();
    } else {
      handlePresetChange(preset);
    }
  };

  const handleExportCsv = async () => {
    if (!canExport) return;
    await runAuditExport(
      (onProgress) => exportToCsv(filtersForQuery, onProgress),
      setExportProgressLabel,
      setIsExporting,
    );
  };

  const handleExportJson = async () => {
    if (!canExport) return;
    await runAuditExport(
      (onProgress) => exportToJson(filtersForQuery, onProgress),
      setExportProgressLabel,
      setIsExporting,
    );
  };

  const renderEventsWidget = (contentHeight: number, contentWidth: number) => {
    if (eventsPaused) return <p role="status" className="p-3">Reconnect to load audit events.</p>;
    if (listQuery.isError) return <LoadError label="audit events" retry={listQuery.refetch} />;
    const stacked = contentWidth < 760;
    const paginationHeight = totalPages > 1 ? (contentWidth < 520 ? 68 : 44) : 0;
    const available = contentHeight - paginationHeight - 2;
    const listHeight = Math.max(AUDIT_LIST_ROW_HEIGHT,
      stacked && selectedCount ? Math.floor(available * 0.36) : available);
    const inspector = selectedCount === 1 ? (
      <AuditLogDetailPanel
        key={selectedEntries[0].id}
        entry={selectedEntries[0]}
        onFilterActor={(actorId, name) => {
          setActorName(name);
          handleFilterChange({ ...otherFilters, actorId });
        }}
        onClearSelection={clearSelection}
      />
    ) : selectedCount > 1 ? (
      <AuditLogBulkActionsPanel entries={selectedEntries} onClearSelection={clearSelection} canExport={canExport} />
    ) : null;

    const list = (
      <AuditLogList
        entries={entries}
        selectedIds={selection.ids}
        onRowClick={handleRowClick}
        onCheckboxToggle={handleCheckboxToggle}
        onEscape={clearSelection}
        height={listHeight}
        isLoading={searching || listQuery.isLoading}
        emptyState={
          <EmptyState
            icon={History}
            title="No audit entries found"
            description="Try adjusting your filters or widening the time range."
            className="border-0 bg-transparent"
          />
        }
      />
    );

    return (
      <div className="h-full flex flex-col" data-testid="audit-events-widget">
        <div style={{ height: listHeight }}>
          <ResizablePanelGroup
            direction="horizontal"
            id={AUDIT_EXPLORER_LAYOUT_ID}
            defaultLayout={inspector && !stacked ? explorerLayout.defaultLayout : undefined}
            onLayoutChanged={inspector && !stacked ? explorerLayout.onLayoutChanged : undefined}
            resizeTargetMinimumSize={{ coarse: 20, fine: 8 }}
          >
            <ResizablePanel id={AUDIT_EXPLORER_PANEL_IDS[0]} defaultSize="60%" minSize={stacked ? 0 : 320}>
              {list}
            </ResizablePanel>
            {!stacked && inspector && <ResizableHandle withHandle />}
            {!stacked && inspector && (
              <ResizablePanel id={AUDIT_EXPLORER_PANEL_IDS[1]} defaultSize="40%" minSize={320}>
                {inspector}
              </ResizablePanel>
            )}
          </ResizablePanelGroup>
        </div>
        {stacked && inspector && <div className="min-h-0 flex-1 border-t">{inspector}</div>}

        {totalPages > 1 && (
          <div
            className="flex flex-wrap items-center justify-around gap-x-2 border-t px-1 shrink-0"
            style={{ height: paginationHeight }}
          >
            <span className="text-xs text-muted-foreground">
              Showing {((page - 1) * PAGE_SIZE) + 1}
              {'\u2013'}
              {Math.min(page * PAGE_SIZE, totalCount)} of {totalCount.toLocaleString()}{' '}
              entries
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={() => { clearSelection(); setPage((p) => Math.max(1, p - 1)); }}
                disabled={page === 1}
              >
                Previous
              </Button>
              <span className="text-xs text-muted-foreground">
                Page {page} of {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={() => { clearSelection(); setPage((p) => Math.min(totalPages, p + 1)); }}
                disabled={page === totalPages}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </div>
    );
  };

  const timelineCount = timelineQuery.data?.reduce((total, row) => total + Number(row.count), 0);
  const incomplete = !!listQuery.data && timelineCount !== undefined && timelineCount !== totalCount;

  const widgets: AuditDashboardWidgetDef[] = [
    {
      id: 'metrics',
      title: 'Key Metrics',
      defaultH: 5,
      minH: 4,
      render: () => (
        <div className="h-full overflow-y-auto p-3">
          {eventsPaused ? <p role="status">Reconnect to load totals.</p>
            : listQuery.isError ? <p role="status">Totals unavailable. Retry the events list.</p>
            : (searching || listQuery.isLoading) ? <p role="status">Loading totals…</p>
              : <AuditStatsCards totalCount={totalCount} timeline={incomplete || timelineQuery.isError ? undefined : timelineQuery.data} />}
        </div>
      ),
    },
    {
      id: 'timeline',
      title: 'Timeline (UTC)',
      defaultH: 5,
      minH: 3,
      render: (contentHeight) => timelinePaused ? (
        <p role="status" className="p-3">Reconnect to load the timeline.</p>
      ) : timelineQuery.isError ? (
        <div className="h-full overflow-y-auto">
          <LoadError label="the activity timeline" retry={timelineQuery.refetch} />
        </div>
      ) : incomplete ? (
        <div className="flex flex-wrap items-center gap-2 p-3 text-sm" role="status">
          Timeline counts differ from the event total. Refresh or narrow the date range.
        </div>
      ) : (
        <AuditTimelineHistogram
          data={timelineQuery.data ?? []}
          bucket={bucket}
          dateFrom={range.dateFrom}
          dateTo={range.dateTo}
          isLoading={searching || timelineQuery.isLoading}
          onBucketClick={handleBucketClick}
          height={Math.max(64, contentHeight)}
        />
      ),
    },
    {
      id: 'events',
      title: 'Events',
      defaultH: 14,
      minH: 11,
      render: renderEventsWidget,
    },
  ];

  return (
    <div
      className="flex flex-col gap-3 min-h-160"
      data-testid="audit-explorer"
    >
      <AuditLogToolbar
        filters={filtersForQuery}
        actorName={actorName}
        onFilterChange={handleFilterChange}
        onClear={handleClearFilters}
        onExportCsv={handleExportCsv}
        onExportJson={handleExportJson}
        isExporting={isExporting}
        exportProgressLabel={exportProgressLabel}
        canExport={canExport}
        downloadDisabled={overExportLimit || searching || listQuery.isPaused || listQuery.isLoading || listQuery.isError}
        resultCount={listQuery.isError ? undefined : listQuery.data?.totalCount}
        timePreset={preset}
        timeFromIso={preset === 'custom' ? range.dateFrom : undefined}
        timeToIso={preset === 'custom' ? requestedRange.dateTo : undefined}
        onTimeRangeChange={handlePresetChange}
      />

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        {canExport && overExportLimit && !searching && (
          <span role="status">
            Narrow the date range or add filters to download up to {AUDIT_EXPORT_MAX_RECORDS.toLocaleString()} entries.
          </span>
        )}
        {(listQuery.isPaused || timelineQuery.isPaused) && (
          <span role="status">Offline. Cached events may be out of date.</span>
        )}
        <span>
          {preset === 'all' ? 'All events before ' : rangeLabel(range.dateFrom) + ' to '}
          {rangeLabel(range.dateTo)} ({timeZone}{preset !== 'all' && ', end excluded'})
        </span>
        <Button variant="outline" onClick={refreshRange} disabled={searching || listQuery.isFetching || timelineQuery.isFetching}>
          Refresh
        </Button>
      </div>
      <AuditDashboardGrid widgets={widgets} layoutScope={layoutScope} />
    </div>
  );
}
