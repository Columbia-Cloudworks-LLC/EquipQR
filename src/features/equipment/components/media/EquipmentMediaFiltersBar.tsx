import React from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import type {
  EquipmentMediaFiltersState,
  EquipmentMediaSortField,
  EquipmentMediaSortOrder,
  EquipmentMediaSourceFilter,
} from '@/features/equipment/utils/equipmentMediaFilters';
import type { EquipmentMediaFilterHandlers } from '@/features/equipment/components/media/equipmentMediaFilterHandlers';

interface EquipmentMediaFiltersProps extends EquipmentMediaFilterHandlers {
  filters: EquipmentMediaFiltersState;
  activeFilterCount: number;
  onClear: () => void;
}

export function EquipmentMediaFiltersBar({
  filters,
  activeFilterCount,
  onSearchChange,
  onSourceChange,
  onUploaderChange,
  onDateFromChange,
  onDateToChange,
  onSortChange,
  onClear,
}: EquipmentMediaFiltersProps) {
  const [expanded, setExpanded] = React.useState(false);
  const id = React.useId();
  const filterCount = activeFilterCount - (filters.search.trim() ? 1 : 0);
  return (
    <div className="space-y-2 rounded-lg border bg-muted/30 p-2 sm:p-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="relative min-w-0 flex-1">
          <Label htmlFor={`${id}-search`} className="sr-only">
            Search media
          </Label>
          <Search
            className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            id={`${id}-search`}
            value={filters.search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search media…"
            className="h-11 pl-8 text-sm sm:h-8"
          />
        </div>

        <Button
          type="button"
          variant="outline"
          className="h-11 gap-1.5 px-3 sm:hidden"
          aria-expanded={expanded}
          aria-controls={`${id}-options ${id}-details`}
          onClick={() => setExpanded(open => !open)}
        >
          <SlidersHorizontal className="size-4" aria-hidden />
          Filters{filterCount > 0 && ` (${filterCount})`}
        </Button>
        <div
          id={`${id}-options`}
          className={`${expanded ? 'grid' : 'hidden'} w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-end`}
        >
          <div className="space-y-1">
            <Label htmlFor={`${id}-source`} className="text-[10px] uppercase tracking-wide text-muted-foreground">
              Source
            </Label>
            <Select
              value={filters.source}
              onValueChange={(value) => onSourceChange(value as EquipmentMediaSourceFilter)}
            >
              <SelectTrigger id={`${id}-source`} className="h-11 w-full min-w-0 sm:h-8 sm:w-[9.5rem]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All sources</SelectItem>
                <SelectItem value="equipment_note">Equipment notes</SelectItem>
                <SelectItem value="work_order_note">Work orders</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label htmlFor={`${id}-sort`} className="text-[10px] uppercase tracking-wide text-muted-foreground">
              Sort
            </Label>
            <Select
              value={`${filters.sortField}:${filters.sortOrder}`}
              onValueChange={(value) => {
                const [field, order] = value.split(':') as [
                  EquipmentMediaSortField,
                  EquipmentMediaSortOrder,
                ];
                onSortChange(field, order);
              }}
            >
              <SelectTrigger id={`${id}-sort`} className="h-11 w-full min-w-0 sm:h-8 sm:w-[11rem]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="created_at:desc">Newest first</SelectItem>
                <SelectItem value="created_at:asc">Oldest first</SelectItem>
                <SelectItem value="source:asc">Source A–Z</SelectItem>
                <SelectItem value="uploader:asc">Uploader A–Z</SelectItem>
                <SelectItem value="file_name:asc">File name A–Z</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      <div
        id={`${id}-details`}
        className={`${expanded ? 'grid' : 'hidden'} grid-cols-1 gap-2 sm:grid sm:grid-cols-3`}
      >
        <div className="space-y-1">
          <Label htmlFor={`${id}-uploader`} className="text-[10px] uppercase tracking-wide text-muted-foreground">
            Uploader
          </Label>
          <Input
            id={`${id}-uploader`}
            value={filters.uploader}
            onChange={(e) => onUploaderChange(e.target.value)}
            placeholder="Name or user…"
            className="h-11 min-w-0 text-sm sm:h-8"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-from`} className="text-[10px] uppercase tracking-wide text-muted-foreground">
            From
          </Label>
          <Input
            id={`${id}-from`}
            type="date"
            value={filters.dateFrom}
            onChange={(e) => onDateFromChange(e.target.value)}
            className="h-11 min-w-0 text-sm sm:h-8"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-to`} className="text-[10px] uppercase tracking-wide text-muted-foreground">
            To
          </Label>
          <Input
            id={`${id}-to`}
            type="date"
            value={filters.dateTo}
            onChange={(e) => onDateToChange(e.target.value)}
            className="h-11 min-w-0 text-sm sm:h-8"
          />
        </div>
      </div>

      {activeFilterCount > 0 && (
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <p className="text-xs text-muted-foreground">
            {activeFilterCount} active filter{activeFilterCount === 1 ? '' : 's'}
          </p>
          <Button type="button" variant="ghost" size="sm" className="h-11 px-2 text-sm sm:h-7 sm:text-xs" onClick={onClear}>
            <X className="mr-1 h-3 w-3" aria-hidden />
            Clear all
          </Button>
        </div>
      )}
    </div>
  );
}
