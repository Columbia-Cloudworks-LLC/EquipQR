import React, { useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from '@tanstack/react-table';
import { BulkTanstackTableShell } from '@/components/bulk-edit/BulkTanstackTableShell';
import { BulkGridSortableHeader } from '@/components/bulk-edit/BulkGridSortableHeader';
import { getBulkDisplayValue } from '@/hooks/bulkGridDisplayValue';
import { useBulkGridClickToSelect } from '@/hooks/useBulkGridClickToSelect';
import { useBulkGridPendingApply } from '@/hooks/useBulkGridPendingApply';
import { Checkbox } from '@/components/ui/checkbox';
import type { EquipmentListRow } from '@/features/equipment/services/EquipmentService';

import { BulkApplyConfirmDialog } from './BulkApplyConfirmDialog';
import {
  BulkEditableCell,
  type BulkEditableCellProps,
  type BulkEditableCellSelectOption,
} from './BulkEditableCell';

// TODO(#627): Add `react-window` virtualization when the grid is exercised
// against organizations with 500+ equipment rows. The headless TanStack Table
// already exposes `rows` as a flat array, so virtualization is a drop-in
// replacement of the `<TableBody>` map with a windowed renderer.

const STATUS_OPTIONS: BulkEditableCellSelectOption[] = [
  { value: 'active', label: 'Active' },
  { value: 'maintenance', label: 'Maintenance' },
  { value: 'inactive', label: 'Inactive' },
];

/**
 * Map from `EquipmentListRow` field key to the human-readable label shown in
 * the Bulk Apply confirmation dialog when AC#4 broadcasts a single-cell edit
 * across selected rows.
 */
const FIELD_LABELS: Partial<Record<keyof EquipmentListRow, string>> = {
  status: 'Status',
  manufacturer: 'Manufacturer',
  model: 'Model',
  serial_number: 'Serial #',
  working_hours: 'Hours',
  location: 'Location',
};

export interface BulkEquipmentGridProps {
  rows: EquipmentListRow[];
  sort: { field: string; direction: 'asc' | 'desc' };
  onSort: (field: string, direction: 'asc' | 'desc') => void;
  dirtyRows: Map<string, Partial<EquipmentListRow>>;
  selectedRowIds: Set<string>;
  onSetCellValue: <K extends keyof EquipmentListRow>(
    id: string,
    field: K,
    value: EquipmentListRow[K]
  ) => void;
  onSetCellValueOnRows: <K extends keyof EquipmentListRow>(
    ids: string[],
    field: K,
    value: EquipmentListRow[K]
  ) => void;
  onToggleSelected: (id: string) => void;
  onSelectAll: (ids: string[]) => void;
  onClearSelection: () => void;
}

/**
 * TanStack Table-driven bulk-edit grid (#627). Renders onto shadcn `<Table>`
 * primitives (intentionally NOT the project's wrapper `DataTable` from #633 —
 * TanStack provides its own state, sort, and selection model). v1 surfaces
 * the same static column set as the dense-table view: Name (read-only / link),
 * Status, Manufacturer, Model, Serial #, Hours, Location, and Team
 * (display-only). Custom attributes are deferred to a follow-up issue.
 *
 * Single-click on a cell toggles row selection; double-click mounts the
 * inline editor inside `BulkEditableCell`. When the edited row is part of a
 * multi-row selection (AC#4), `BulkApplyConfirmDialog` prompts the user
 * before broadcasting the change.
 */
export const BulkEquipmentGrid: React.FC<BulkEquipmentGridProps> = ({
  rows,
  sort,
  onSort,
  dirtyRows,
  selectedRowIds,
  onSetCellValue,
  onSetCellValueOnRows,
  onToggleSelected,
  onSelectAll,
  onClearSelection,
}) => {
  const sorting = [{ id: sort.field, desc: sort.direction === 'desc' }];

  const { cancelPendingSelection, handleRowClick } = useBulkGridClickToSelect(onToggleSelected);

  const {
    pendingApply,
    handleCellChange,
    handleApplyAll,
    handleApplyOne,
    clearPendingApply,
  } = useBulkGridPendingApply<keyof EquipmentListRow>({
    selectedRowIds,
    fieldLabels: FIELD_LABELS,
    onSetCellValue: (rowId, field, value) =>
      onSetCellValue(rowId, field, value as EquipmentListRow[keyof EquipmentListRow]),
    onSetCellValueOnRows: (ids, field, value) =>
      onSetCellValueOnRows(ids, field, value as never),
  });

  const getDisplayValue = useCallback(
    <K extends keyof EquipmentListRow>(row: EquipmentListRow, field: K): EquipmentListRow[K] =>
      getBulkDisplayValue(row, field, dirtyRows),
    [dirtyRows]
  );

  const columns = useMemo<ColumnDef<EquipmentListRow>[]>(() => {
    const editableTextCol = (
      key: 'manufacturer' | 'model' | 'serial_number' | 'location',
      title: string,
      extra: Partial<BulkEditableCellProps> = {}
    ): ColumnDef<EquipmentListRow> => ({
      id: key,
      accessorKey: key,
      header: ({ column }) => <BulkGridSortableHeader column={column} title={title} />,
      cell: ({ row }) => (
        <BulkEditableCell
          rowId={row.original.id}
          field={key}
          type="text"
          value={(getDisplayValue(row.original, key) as string | null) ?? null}
          initialValue={(row.original[key] as string | null) ?? null}
          onChange={(next) => handleCellChange(row.original.id, key, next as EquipmentListRow[typeof key])}
          onSelectRow={onToggleSelected}
          onCancelPendingSelect={cancelPendingSelection}
          {...extra}
        />
      ),
      enableSorting: true,
    });

    return [
      {
        id: 'select',
        header: () => {
          const allSelected = rows.length > 0 && rows.every((r) => selectedRowIds.has(r.id));
          const someSelected = rows.some((r) => selectedRowIds.has(r.id));
          const checked: boolean | 'indeterminate' = allSelected
            ? true
            : someSelected
              ? 'indeterminate'
              : false;
          return (
            <Checkbox
              checked={checked}
              onCheckedChange={(value) => {
                if (value === true) onSelectAll(rows.map((r) => r.id));
                else onClearSelection();
              }}
              aria-label="Select all rows"
            />
          );
        },
        cell: ({ row }) => (
          <Checkbox
            checked={selectedRowIds.has(row.original.id)}
            onCheckedChange={() => onToggleSelected(row.original.id)}
            aria-label={`Select ${row.original.name}`}
            onClick={(e) => e.stopPropagation()}
          />
        ),
        enableSorting: false,
      },
      {
        id: 'name',
        accessorKey: 'name',
        header: ({ column }) => <BulkGridSortableHeader column={column} title="Name" />,
        cell: ({ row }) => (
          <Link
            to={`/dashboard/equipment/${row.original.id}`}
            className="inline-flex min-h-8 items-center font-medium underline-offset-4 hover:underline focus-visible:outline-none focus-visible:underline focus-visible:ring-1 focus-visible:ring-ring rounded-sm"
            onClick={(e) => e.stopPropagation()}
          >
            {row.original.name}
          </Link>
        ),
        enableSorting: true,
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: ({ column }) => <BulkGridSortableHeader column={column} title="Status" />,
        cell: ({ row }) => (
          <BulkEditableCell
            rowId={row.original.id}
            field="status"
            type="select"
            selectOptions={STATUS_OPTIONS}
            value={getDisplayValue(row.original, 'status') as string}
            initialValue={row.original.status}
            formatDisplay={(v) =>
              STATUS_OPTIONS.find((o) => o.value === v)?.label ?? String(v ?? '')
            }
            onChange={(next) =>
              handleCellChange(row.original.id, 'status', next as EquipmentListRow['status'])
            }
            onSelectRow={onToggleSelected}
            onCancelPendingSelect={cancelPendingSelection}
          />
        ),
        enableSorting: true,
      },
      editableTextCol('manufacturer', 'Manufacturer'),
      editableTextCol('model', 'Model'),
      editableTextCol('serial_number', 'Serial #', { mono: true }),
      {
        id: 'working_hours',
        accessorKey: 'working_hours',
        header: ({ column }) => <BulkGridSortableHeader column={column} title="Hours" align="right" />,
        cell: ({ row }) => (
          <BulkEditableCell
            rowId={row.original.id}
            field="working_hours"
            type="number"
            align="right"
            mono
            value={(getDisplayValue(row.original, 'working_hours') as number | null) ?? null}
            initialValue={row.original.working_hours ?? null}
            formatDisplay={(v) => (typeof v === 'number' ? v.toLocaleString() : '—')}
            onChange={(next) =>
              handleCellChange(row.original.id, 'working_hours', (next as number | null))
            }
            onSelectRow={onToggleSelected}
            onCancelPendingSelect={cancelPendingSelection}
          />
        ),
        enableSorting: true,
      },
      editableTextCol('location', 'Location'),
      {
        id: 'team_name',
        accessorKey: 'team_name',
        header: ({ column }) => <BulkGridSortableHeader column={column} title="Team" />,
        cell: ({ row }) =>
          row.original.team_id && row.original.team_name ? (
            <Link
              to={`/dashboard/teams/${row.original.team_id}`}
              className="inline-flex min-h-8 items-center underline-offset-4 hover:underline focus-visible:outline-none focus-visible:underline focus-visible:ring-1 focus-visible:ring-ring rounded-sm"
              onClick={(e) => e.stopPropagation()}
            >
              {row.original.team_name}
            </Link>
          ) : (
            // TODO(#627): Make Team editable via a `<Select>` driven by the
            // org-teams query. v1 keeps Team display-only because team_id is a
            // foreign key — wiring an inline picker is a follow-up.
            <span className="text-muted-foreground">—</span>
          ),
        enableSorting: true,
      },
    ];
  }, [
    rows,
    selectedRowIds,
    onToggleSelected,
    onSelectAll,
    onClearSelection,
    getDisplayValue,
    handleCellChange,
    cancelPendingSelection,
  ]);

  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting },
    manualSorting: true,
    onSortingChange: change => {
      const [next] = typeof change === 'function' ? change(sorting) : change;
      if (next) onSort(next.id, next.desc ? 'desc' : 'asc');
    },
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => row.id,
  });

  return (
    <>
      <BulkTanstackTableShell
        table={table}
        columnCount={columns.length}
        emptyMessage="No equipment to edit."
        selectedRowIds={selectedRowIds}
        getRowId={(row) => row.id}
        isRowDirty={(row) => dirtyRows.has(row.id)}
        onRowClick={handleRowClick}
      />

      <BulkApplyConfirmDialog
        open={pendingApply !== null}
        fieldLabel={pendingApply?.fieldLabel ?? ''}
        selectedCount={selectedRowIds.size}
        onApplyAll={handleApplyAll}
        onApplyOne={handleApplyOne}
        onCancel={clearPendingApply}
      />
    </>
  );
};
