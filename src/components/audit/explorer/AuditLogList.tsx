/**
 * AuditLogList — dense, severity-tagged scrollable list for the audit
 * explorer (issue #641). Virtualizes via react-window above 100 entries
 * and falls back to a non-virtualized list for keyboard / screen-reader
 * friendliness on small datasets.
 *
 * Supports multi-select (#1166): row checkboxes, Ctrl/Cmd-click toggling,
 * and Shift-click range selection. Selection semantics live in
 * `auditSelection.ts`; this component only reports interactions upward.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { List, useListRef, type RowComponentProps } from 'react-window';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { ChangesSummary } from '@/components/audit/ChangesDiff';
import {
  ACTION_SEVERITY_COLOR,
  AuditAction,
  FormattedAuditEntry,
} from '@/types/audit';
import type { RowClickModifiers } from './auditSelection';

const ROW_HEIGHT = 36;

/**
 * Switching threshold between the non-virtualized and react-window paths.
 * Exported so the component test can assert the boundary.
 */
export const VIRTUALIZATION_THRESHOLD = 100;

export interface AuditLogListProps {
  entries: FormattedAuditEntry[];
  selectedIds: ReadonlySet<string>;
  onRowClick: (entry: FormattedAuditEntry, modifiers: RowClickModifiers) => void;
  onCheckboxToggle: (entry: FormattedAuditEntry) => void;
  onEscape?: () => void;
  height: number;
  isLoading?: boolean;
  emptyState?: React.ReactNode;
}

function getActionBadgeVariant(action: AuditAction) {
  switch (action) {
    case 'INSERT':
      return 'default' as const;
    case 'UPDATE':
      return 'secondary' as const;
    case 'DELETE':
      return 'destructive' as const;
    default:
      return 'outline' as const;
  }
}

function modifiersFromEvent(e: React.MouseEvent | React.KeyboardEvent): RowClickModifiers {
  return { ctrlOrMeta: e.ctrlKey || e.metaKey, shift: e.shiftKey };
}

interface RowProps {
  entry: FormattedAuditEntry;
  selected: boolean;
  onRowClick: (entry: FormattedAuditEntry, modifiers: RowClickModifiers) => void;
  onCheckboxToggle: (entry: FormattedAuditEntry) => void;
  createdAtLabel: string;
  style?: React.CSSProperties;
  rowIndex?: number;
}

type AuditVirtualRowProps = {
  entries: FormattedAuditEntry[];
  selectedIds: ReadonlySet<string>;
  formatDateTime: (iso: string) => string;
  onRowClick: (entry: FormattedAuditEntry, modifiers: RowClickModifiers) => void;
  onCheckboxToggle: (entry: FormattedAuditEntry) => void;
};

function AuditVirtualRow({
  index,
  style,
  entries,
  selectedIds,
  formatDateTime,
  onRowClick,
  onCheckboxToggle,
}: RowComponentProps<AuditVirtualRowProps>) {
  const entry = entries[index];
  if (!entry) return null;
  return (
    <AuditListRow
      style={style}
      rowIndex={index + 1}
      entry={entry}
      selected={selectedIds.has(entry.id)}
      onRowClick={onRowClick}
      onCheckboxToggle={onCheckboxToggle}
      createdAtLabel={formatDateTime(entry.created_at)}
    />
  );
}

function AuditListRow({
  entry,
  selected,
  onRowClick,
  onCheckboxToggle,
  createdAtLabel,
  style,
  rowIndex,
}: RowProps) {
  const handleClick = (e: React.MouseEvent) => {
    onRowClick(entry, modifiersFromEvent(e));
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      onRowClick(entry, modifiersFromEvent(e));
    }
  };

  return (
    <div
      role="row"
      style={style}
      aria-rowindex={rowIndex}
      aria-selected={selected}
      aria-label={[createdAtLabel, entry.entityTypeLabel, entry.entity_name, entry.actionLabel, entry.actor_name].join(', ')}
      data-testid="audit-log-list-row"
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      tabIndex={-1}
      className={cn(
        'group @container flex items-center gap-2 h-9 px-2 cursor-pointer text-xs select-none',
        'border-b border-border/40 last:border-b-0 transition-colors',
        selected ? 'bg-accent/60' : 'hover:bg-muted/40'
      )}
    >
      <span role="gridcell" className="flex shrink-0">
        <Checkbox
          checked={selected}
          tabIndex={-1}
          onCheckedChange={() => onCheckboxToggle(entry)}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') e.stopPropagation(); }}
          aria-label={`Select audit entry for ${entry.entity_name ?? 'unknown entity'}`}
          className="h-3.5 w-3.5 shrink-0"
          data-testid="audit-log-row-checkbox"
        />
      </span>
      <div role="gridcell" className="flex min-w-0 flex-1 items-center gap-2">
        <span
          data-testid="audit-log-severity-stripe"
          className="block w-1 h-5 rounded-sm shrink-0"
          style={{ backgroundColor: ACTION_SEVERITY_COLOR[entry.action] }}
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="hidden @lg:inline font-mono tabular-nums text-[11px] text-muted-foreground shrink-0">
              {createdAtLabel}
            </span>
            <Badge
              variant="outline"
              className="hidden @2xl:inline-flex text-[10px] py-0 px-1.5 h-4 font-normal shrink-0"
            >
              {entry.entityTypeLabel}
            </Badge>
            <Badge
              variant={getActionBadgeVariant(entry.action)}
              className="text-[10px] py-0 px-1.5 h-4 font-normal shrink-0"
            >
              {entry.actionLabel}
            </Badge>
            <span className="flex-1 font-medium truncate min-w-0">
              {entry.entity_name ?? 'Unknown'}
            </span>
            <span className="hidden @lg:block text-muted-foreground truncate min-w-0 basis-24">
              {entry.actor_name}
            </span>
            <span className="hidden @4xl:block text-muted-foreground/80 truncate min-w-0 flex-1">
              {Object.keys(entry.changes).length > 0 ? (
                <ChangesSummary changes={entry.changes} />
              ) : (
                <span className="italic">No changes</span>
              )}
            </span>
          </div>
          <div className="flex gap-2 text-[10px] leading-4 text-muted-foreground @lg:hidden">
            <span className="truncate tabular-nums">{createdAtLabel}</span>
            <span className="min-w-0 flex-1 truncate">{entry.actor_name}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AuditLogList({
  entries,
  selectedIds,
  onRowClick,
  onCheckboxToggle,
  onEscape,
  height,
  isLoading = false,
  emptyState,
}: AuditLogListProps) {
  const { formatDateTime } = useFormatTimestamp();

  const helpId = React.useId();
  const keyboardHelp = (
    <span id={helpId} className="sr-only">
      Use arrow keys to select and Shift to extend. Hold Control or Command with arrows to move
      without selecting, or with Space to toggle. Escape clears the selection.
    </span>
  );

  const firstSelectedId = useMemo(() => {
    if (selectedIds.size !== 1) return null;
    const first = entries.find((e) => selectedIds.has(e.id));
    return first?.id ?? null;
  }, [entries, selectedIds]);

  const [activeIndex, setActiveIndex] = useState(() =>
    Math.max(
      0,
      entries.findIndex((e) => e.id === firstSelectedId)
    )
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const listRef = useListRef(null);

  const scrollToIndex = useCallback(
    (index: number) => {
      if (entries.length >= VIRTUALIZATION_THRESHOLD) {
        listRef.current?.scrollToRow({ index, align: 'smart' });
        return;
      }
      const container = containerRef.current;
      const row = container?.querySelector<HTMLElement>('[aria-rowindex="' + (index + 1) + '"]');
      if (!container || !row) return;
      // Keep the selected row inside the list when a stacked inspector opens.
      // Scrolling only this element avoids jumping the surrounding page.
      const bounds = container.getBoundingClientRect();
      const item = row.getBoundingClientRect();
      if (item.bottom > bounds.bottom) container.scrollTop += item.bottom - bounds.bottom;
      else if (item.top < bounds.top) container.scrollTop -= bounds.top - item.top;
    },
    [entries.length, listRef]
  );

  const auditRowProps: AuditVirtualRowProps = useMemo(
    () => ({
      entries,
      selectedIds,
      formatDateTime,
      onRowClick,
      onCheckboxToggle,
    }),
    [entries, selectedIds, formatDateTime, onRowClick, onCheckboxToggle]
  );

  useEffect(() => {
    // A different page or filter starts at the first event, independent of
    // the last keyboard position on the previous result set.
    setActiveIndex(0);
    if (entries.length) scrollToIndex(0);
    if (containerRef.current) containerRef.current.scrollTop = 0;
  }, [entries, scrollToIndex]);

  useEffect(() => {
    const idx = entries.findIndex((e) => e.id === firstSelectedId);
    if (idx >= 0) {
      setActiveIndex(idx);
      scrollToIndex(idx);
    }
  }, [firstSelectedId, entries, height, scrollToIndex]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onEscape?.();
      return;
    }
    if (entries.length === 0) return;
    const focused = (e.target as HTMLElement).closest('[aria-rowindex]');
    const index = focused ? Number(focused.getAttribute('aria-rowindex')) - 1
      : Math.min(entries.length - 1, activeIndex);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = index + (e.key === 'ArrowDown' ? 1 : -1);
      if (!entries[next]) return;
      setActiveIndex(next);
      if (e.shiftKey || !(e.ctrlKey || e.metaKey)) {
        onRowClick(entries[next], { ctrlOrMeta: false, shift: e.shiftKey });
      }
      scrollToIndex(next);
      const row = containerRef.current?.querySelector<HTMLElement>('[aria-rowindex="' + (next + 1) + '"]');
      if (row) row.focus();
      else containerRef.current?.focus();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (entries[index]) {
        onRowClick(entries[index], modifiersFromEvent(e));
      }
    }
  };

  if (isLoading) {
    return (
      <div className="flex flex-col" style={{ height }}>
        {Array.from(
          { length: Math.max(6, Math.floor(height / ROW_HEIGHT)) },
          (_, i) => (
            <div
              key={i}
              className="h-9 border-b border-border/40 animate-pulse bg-muted/30"
            />
          )
        )}
      </div>
    );
  }

  if (entries.length === 0) {
    return (
      <div style={{ height }} className="flex items-center justify-center">
        {emptyState}
      </div>
    );
  }

  // Each row has its own checkbox. A listbox option cannot contain an
  // interactive control, so both renderers expose the same multiselect grid.
  if (entries.length < VIRTUALIZATION_THRESHOLD) {
    return (
      <div
        ref={containerRef}
        role="grid"
        aria-label="Audit log entries"
        aria-describedby={helpId}
        aria-multiselectable="true"
        tabIndex={0}
        onKeyDown={handleKeyDown}
        data-testid="audit-log-list-static"
        className="overflow-y-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
        style={{ height }}
      >
        {keyboardHelp}
        {entries.map((entry, index) => (
          <AuditListRow
            key={entry.id}
            rowIndex={index + 1}
            entry={entry}
            selected={selectedIds.has(entry.id)}
            onRowClick={onRowClick}
            onCheckboxToggle={onCheckboxToggle}
            createdAtLabel={formatDateTime(entry.created_at)}
          />
        ))}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      role="grid"
      aria-label="Audit log entries"
      aria-describedby={helpId}
      aria-multiselectable="true"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      aria-rowcount={entries.length}
      data-testid="audit-log-list-virtual"
      className="w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
      style={{ height }}
    >
      {keyboardHelp}
      <List
        role="rowgroup"
        tabIndex={-1}
        listRef={listRef}
        rowComponent={AuditVirtualRow}
        rowCount={entries.length}
        rowHeight={ROW_HEIGHT}
        rowProps={auditRowProps}
        style={{ height, width: '100%' }}
      />
    </div>
  );
}
