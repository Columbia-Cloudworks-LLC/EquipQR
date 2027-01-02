/**
 * AuditStatsCards — key-metrics summary for the audit log dashboard.
 * Extracted from the AuditLog page so it can live inside the customizable
 * dashboard grid as a collapsible widget (#1166).
 */

import type { AuditLogTimelineRow } from '@/types/audit';

interface Props {
  totalCount: number;
  timeline?: AuditLogTimelineRow[];
}

export function AuditStatsCards({ totalCount, timeline }: Props) {
  const counts = [{ label: 'Total Entries', count: totalCount }];
  if (timeline) {
    const countFor = (action: string) => timeline.reduce(
      (total, row) => total + (row.action === action ? Number(row.count) : 0), 0,
    );
    counts.push(
      { label: 'Create events', count: countFor('INSERT') },
      { label: 'Update events', count: countFor('UPDATE') },
      { label: 'Delete events', count: countFor('DELETE') },
    );
  }

  return (
    <dl className="@container grid h-full grid-cols-[repeat(auto-fit,minmax(min(100%,114px),1fr))] items-center gap-x-3 gap-y-2" data-testid="audit-stats-cards">
      {counts.map(({ label, count }, index) => (
        <div key={label} className="flex min-w-0 flex-col gap-1 @2xl:pl-3">
          <dt className="text-xs text-muted-foreground @2xl:text-sm">{label}</dt>
          <dd className={index === 0 ? 'text-xl font-bold tabular-nums @2xl:text-2xl' : 'text-lg font-semibold tabular-nums @2xl:text-xl'}>{count.toLocaleString()}</dd>
        </div>
      ))}
    </dl>
  );
}
