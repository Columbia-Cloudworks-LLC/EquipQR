import React from 'react';
import { CalendarDays, Clock, Gauge, User } from 'lucide-react';
import { PendingSyncBadge } from '@/features/offline-queue/components/PendingSyncBadge';
import { formatNoteHoursWorked, formatNoteMachineHours } from '@/components/common/noteFormatHelpers';

interface NoteEntryMetaProps {
  authorName: string;
  createdAt: string;
  formatDate: (isoDate: string) => string;
  hoursWorked?: number | null;
  machineHours?: number | null;
  showLaborHours?: boolean;
  showEditedBadge?: boolean;
  isPendingSync?: boolean;
  metaClassName?: string;
}

const NoteEntryMeta: React.FC<NoteEntryMetaProps> = ({
  authorName,
  createdAt,
  formatDate,
  hoursWorked,
  machineHours,
  showLaborHours = false,
  showEditedBadge = false,
  isPendingSync = false,
  metaClassName = 'text-sm text-muted-foreground',
}) => {
  const machineLabel = formatNoteMachineHours(machineHours);
  const laborLabel = showLaborHours ? formatNoteHoursWorked(hoursWorked) : null;
  const group = 'inline-flex items-center gap-1.5 whitespace-nowrap';

  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 ${metaClassName}`}>
      <span className="inline-flex min-w-0 items-center gap-1.5 wrap-anywhere">
        <User className="h-4 w-4 shrink-0" aria-hidden />
        <span className={showEditedBadge ? 'font-medium text-foreground' : undefined}>{authorName}</span>
      </span>
      {showEditedBadge ? (
        <span className="rounded border px-1.5 py-0 text-[10px]">Edited</span>
      ) : null}
      {isPendingSync ? <PendingSyncBadge /> : null}
      <span className={group}>
        <CalendarDays className="size-4" aria-hidden />
        <span>{formatDate(createdAt)}</span>
      </span>
      {laborLabel ? (
        <span className={group}>
          <Clock className="size-4" aria-hidden />
          <span title="Hours worked">{laborLabel} worked</span>
        </span>
      ) : null}
      {machineLabel ? (
        <span className={group}>
          <Gauge className="size-4" aria-hidden />
          <span title="Machine hours">{machineLabel} machine</span>
        </span>
      ) : null}
    </div>
  );
};

export default NoteEntryMeta;
