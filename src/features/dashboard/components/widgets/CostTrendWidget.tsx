import { format, startOfWeek, subMonths, subWeeks } from 'date-fns';
import { LoadError } from '@/components/common/LoadError';
import React, { useState, useMemo } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { DollarSign } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import EmptyState from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useCostTrend } from '@/features/dashboard/hooks/useDashboardWidgets';

type Period = 'weekly' | 'monthly';

interface CostDataPoint {
  period: string;
  totalCents: number;
}

function formatCurrency(cents: number, digits = 0): string {
  return `$${(cents / 100).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

/**
 * Line chart showing work order cost trends over time.
 * Toggle between weekly and monthly aggregation.
 */
const CostTrendWidget: React.FC = () => {
  const { currentOrganization } = useOrganization();
  const organizationId = currentOrganization?.id;
  const [period, setPeriod] = useState<Period>('monthly');

  const { data: rawData, dataUpdatedAt, isLoading, isError, isPaused, refetch } = useCostTrend(organizationId);

  const chartData = useMemo((): CostDataPoint[] => {
    if (!rawData || rawData.length === 0) return [];

    const now = new Date(dataUpdatedAt || Date.now());
    const weekly = period === 'weekly';
    const keyFor = (date: Date) => weekly
      ? format(startOfWeek(date, { weekStartsOn: 1 }), 'yyyy-MM-dd')
      : format(date, 'yyyy-MM');

    const buckets = new Map<string, number>();
    for (let i = 11; i >= 0; i--) {
      buckets.set(keyFor(weekly ? subWeeks(now, i) : subMonths(now, i)), 0);
    }
    for (const row of rawData) {
      const key = keyFor(new Date(row.createdAt));
      const current = buckets.get(key);
      if (current !== undefined) buckets.set(key, current + row.totalPriceCents);
    }
    return Array.from(buckets, ([period, totalCents]) => ({ period, totalCents }));
  }, [rawData, period, dataUpdatedAt]);

  if (isPaused && !rawData) return <p role="status">Reconnect to load work order costs.</p>;
  return (
    <Card className="h-full">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <DollarSign className="h-4 w-4" />
              Cost Trend
            </CardTitle>
            <CardDescription className="text-xs">Last 12 {period === 'weekly' ? 'weeks' : 'months'}, including the current period</CardDescription>
          </div>
          <div className="flex gap-1">
            <Button
              variant={period === 'weekly' ? 'default' : 'ghost'}
              size="sm"
              className="h-7 text-xs px-2"
              onClick={() => setPeriod('weekly')}
            >
              Week
            </Button>
            <Button
              variant={period === 'monthly' ? 'default' : 'ghost'}
              size="sm"
              className="h-7 text-xs px-2"
              onClick={() => setPeriod('monthly')}
            >
              Month
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="pb-4">
        {isError ? (
          <LoadError label="work order costs" retry={refetch} />
        ) : isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-40 w-full" />
          </div>
        ) : chartData.length > 0 ? (
          <div className="h-[180px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 5, right: 10, left: 10, bottom: 5 }}>
              <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" />
              <XAxis
                dataKey="period"
                stroke="hsl(var(--muted-foreground))"
                tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 10 }}
                tickFormatter={(v: string) => {
                  if (period === 'monthly') {
                    const parts = v.split('-');
                    return `${parts[1]}/${parts[0].slice(2)}`;
                  }
                  return v.slice(5); // MM-DD for weekly
                }}
              />
              <YAxis
                stroke="hsl(var(--muted-foreground))"
                tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 10 }}
                tickFormatter={(v: number) => formatCurrency(v)}
              />
              <Tooltip
                formatter={(value) => [formatCurrency(Number(value), 2), 'Total Cost']}
                contentStyle={{
                  backgroundColor: 'hsl(var(--popover))',
                  borderColor: 'hsl(var(--border))',
                  borderRadius: '6px',
                  color: 'hsl(var(--popover-foreground))',
                  fontSize: '12px',
                }}
              />
              <Line
                type="monotone"
                dataKey="totalCents"
                stroke="hsl(var(--primary))"
                strokeWidth={2}
                dot={{ fill: 'hsl(var(--primary))', r: 3 }}
                activeDot={{ r: 5 }}
              />
            </LineChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <EmptyState
            icon={DollarSign}
            title="No cost data"
            description="Costs will appear when work orders have recorded expenses."
            className="py-6"
          />
        )}
      </CardContent>
    </Card>
  );
};

export default CostTrendWidget;
