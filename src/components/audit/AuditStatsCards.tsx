/**
 * AuditStatsCards — key-metrics summary for the audit log dashboard.
 * Extracted from the AuditLog page so it can live inside the customizable
 * dashboard grid as a collapsible widget (#1166).
 */

import React from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuditStats } from '@/hooks/useAuditLog';

export function AuditStatsCards({ organizationId }: { organizationId: string }) {
  const { data: stats, isLoading } = useAuditStats(organizationId);

  if (isLoading) return <Skeleton className="h-16 w-full" />;

  if (!stats) return null;

  const counts = [
    { label: 'Total Entries', count: stats.totalEntries },
    { label: 'Records Created', count: stats.byAction?.INSERT ?? 0 },
    { label: 'Records Updated', count: stats.byAction?.UPDATE ?? 0 },
    { label: 'Records Deleted', count: stats.byAction?.DELETE ?? 0 },
  ];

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
