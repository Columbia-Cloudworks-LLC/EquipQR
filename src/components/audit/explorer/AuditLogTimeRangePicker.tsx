/**
 * AuditLogTimeRangePicker — segmented control for the audit explorer's time
 * range. Emits ISO-precision timestamps so the histogram and list queries
 * agree on the same boundary even at sub-day granularity (issue #641).
 */

import React, { useEffect, useState } from 'react';
import { Calendar } from 'lucide-react';
import { formatInTimeZone } from 'date-fns-tz';
import { dateInputToLocalStartIso, dateInputToExclusiveEndIso } from '@/utils/localDateInputIso';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { AuditLogTimePreset } from '@/types/audit';
const PRESET_BUTTONS: Array<{
  value: Exclude<AuditLogTimePreset, 'custom'>;
  label: string;
  ariaLabel: string;
}> = [
  { value: 'last_15m', label: '15m', ariaLabel: 'Last 15 minutes' },
  { value: 'last_1h', label: '1h', ariaLabel: 'Last 1 hour' },
  { value: 'last_24h', label: '24h', ariaLabel: 'Last 24 hours' },
  { value: 'last_7d', label: '7d', ariaLabel: 'Last 7 days' },
  { value: 'last_30d', label: '30d', ariaLabel: 'Last 30 days' },
  { value: 'all', label: 'All', ariaLabel: 'All time' },
];

export interface AuditLogTimeRangePickerProps {
  preset: AuditLogTimePreset;
  /** ISO timestamp; only meaningful when preset === 'custom'. */
  isoFrom?: string;
  /** ISO timestamp; only meaningful when preset === 'custom'. */
  isoTo?: string;
  onChange: (preset: AuditLogTimePreset, isoFrom?: string, isoTo?: string) => void;
}

export function AuditLogTimeRangePicker({
  preset,
  isoFrom,
  isoTo,
  onChange,
}: AuditLogTimeRangePickerProps) {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const { timeZone } = useFormatTimestamp();
  const startDate = isoFrom ? formatInTimeZone(isoFrom, timeZone, 'yyyy-MM-dd') : '';
  const endDate = isoTo ? formatInTimeZone(Date.parse(isoTo) - 1, timeZone, 'yyyy-MM-dd') : '';
  const [draftFrom, setDraftFrom] = useState(startDate);
  const [draftTo, setDraftTo] = useState(endDate);

  useEffect(() => {
    setDraftFrom(startDate);
    setDraftTo(endDate);
  }, [startDate, endDate, popoverOpen]);

  const partialRange = !!isoFrom && !!isoTo && draftFrom === startDate && draftTo === endDate && (
    Date.parse(isoFrom) !== Date.parse(dateInputToLocalStartIso(startDate, timeZone)) ||
    Date.parse(isoTo) !== Date.parse(dateInputToExclusiveEndIso(endDate, timeZone))
  );
  const today = formatInTimeZone(new Date(), timeZone, 'yyyy-MM-dd');
  const future = draftFrom > today || draftTo > today;
  const reversed = Boolean(draftFrom && draftTo && draftFrom > draftTo);
  const customLabel = preset === 'custom' && startDate && endDate
    ? startDate + ' – ' + endDate : 'Custom';

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <ToggleGroup
        type="single"
        size="sm"
        value={preset === 'custom' ? '' : preset}
        onValueChange={(v) => {
          if (!v) return;
          onChange(v as AuditLogTimePreset);
        }}
        className="flex-wrap"
        aria-label="Time range preset"
      >
        {PRESET_BUTTONS.map((btn) => (
          <ToggleGroupItem
            key={btn.value}
            value={btn.value}
            className="h-8 whitespace-nowrap px-2 text-xs data-[state=on]:bg-primary data-[state=on]:font-semibold data-[state=on]:text-primary-foreground"
            aria-label={btn.ariaLabel}
          >
            {btn.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>

      <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
        <PopoverTrigger asChild>
          <Button
            variant={preset === 'custom' ? 'default' : 'outline'}
            size="sm"
            className="min-h-8 max-w-full gap-1.5 whitespace-normal px-2 text-xs"
            aria-label="Custom date range"
          >
            <Calendar className="h-3 w-3" />
            {customLabel}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72 p-3">
          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Custom range ({timeZone})
            </p>
            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1">
                <span className="text-[10px] text-muted-foreground">From</span>
                <Input
                  type="date"
                  max={today}
                  value={draftFrom}
                  onChange={(e) => setDraftFrom(e.target.value)}
                  className="h-8 text-xs"
                  aria-label="Custom range start date"
                />
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[10px] text-muted-foreground">To</span>
                <Input
                  type="date"
                  max={today}
                  value={draftTo}
                  onChange={(e) => setDraftTo(e.target.value)}
                  className="h-8 text-xs"
                  aria-label="Custom range end date"
                />
              </div>
            </div>
            {future && !reversed && (
              <p role="alert" className="text-xs text-destructive">Choose today or an earlier date.</p>
            )}
            {reversed && (
              <p role="alert" className="text-xs text-destructive">End date must be on or after the start date.</p>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs"
                onClick={() => setPopoverOpen(false)}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                className="h-7 text-xs"
                disabled={!draftFrom || !draftTo || reversed || future}
                onClick={() => {
                  const fromIso = dateInputToLocalStartIso(draftFrom, timeZone);
                  const toIso = dateInputToExclusiveEndIso(draftTo, timeZone);
                  onChange('custom', fromIso, toIso);
                  setPopoverOpen(false);
                }}
              >
                {partialRange ? 'Use full days' : 'Apply'}
              </Button>
            </div>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

