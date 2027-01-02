import type { InventoryListMetadata } from '@/features/inventory/types/inventory';
import { cn } from '@/lib/utils';

type InventoryHealthSummaryProps = {
  metadata: InventoryListMetadata;
  matched?: number;
  priced?: number;
  knownCost?: number;
  className?: string;
};

function formatCurrency(value: number): string {
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
  }).format(value);
}

export function InventoryHealthSummary({
  metadata,
  matched,
  priced,
  knownCost,
  className,
}: InventoryHealthSummaryProps) {
  const coverage = (n: number, total: number) => total > 0
    ? n + ' of ' + total + ' priced (' + (100 * n / total).toFixed(1) + '%)'
    : 'No items';
  const stats = [
    { label: 'Total', value: metadata.totalCount, tone: 'text-foreground' },
    { label: 'Low stock', value: metadata.lowStockCount, tone: 'text-warning' },
    { label: 'Out of stock', value: metadata.outOfStockCount, tone: 'text-destructive' },
    { label: 'Negative', value: metadata.negativeStockCount, tone: 'text-destructive' },
    {
      label: 'Missing fields',
      value:
        metadata.missingLocationCount +
        metadata.missingUnitCostCount +
        metadata.missingSkuCount,
      tone: 'text-muted-foreground',
    },
    {
      label: 'Known cost',
      value: metadata.missingUnitCostCount === metadata.totalCount ? '—' : formatCurrency(metadata.estimatedInventoryValue),
      tone: 'text-foreground',
    },
  ];

  return (<>
    <div className="space-y-1 text-sm">
      {matched != null && priced != null && knownCost != null && (
        <p>Current results · {coverage(priced, matched)} · Known cost {priced ? formatCurrency(knownCost) : 'unavailable'}</p>
      )}
      <p className="text-muted-foreground">Organization totals · {coverage(metadata.totalCount - metadata.missingUnitCostCount, metadata.totalCount)}</p>
    </div>
    <div
      className={cn(
        'grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6',
        className,
      )}
      aria-label="Inventory health summary"
    >
      {stats.map((stat) => (
        <div
          key={stat.label}
          className="rounded-md border bg-card px-3 py-2"
        >
          <p className="text-xs text-muted-foreground">{stat.label}</p>
          <p className={cn('text-sm font-semibold tabular-nums', stat.tone)}>
            {stat.value}
          </p>
        </div>
      ))}
    </div></>
  );
}
