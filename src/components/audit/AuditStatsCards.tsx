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
      { label: 'Records Created', count: countFor('INSERT') },
      { label: 'Records Updated', count: countFor('UPDATE') },
      { label: 'Records Deleted', count: countFor('DELETE') },
    );
  }

  return (
    <dl className="flex flex-wrap items-baseline gap-x-8 gap-y-3 border-b pb-4" data-testid="audit-stats-cards">
      {counts.map(({ label, count }, index) => (
        <div key={label} className="flex items-baseline gap-2">
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className={index === 0 ? 'text-2xl font-bold' : 'font-semibold'}>{count.toLocaleString()}</dd>
        </div>
      ))}
    </dl>
  );
}
