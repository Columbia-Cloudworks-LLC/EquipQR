import { LoadError } from '@/components/common/LoadError';
import React from 'react';
import { Link } from 'react-router-dom';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { ClipboardCheck, AlertTriangle, CheckCircle, Clock, Info } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import EmptyState from '@/components/ui/empty-state';
import { useOrganization } from '@/contexts/OrganizationContext';
import { usePMCompliance } from '@/features/dashboard/hooks/useDashboardWidgets';
import { useTeamBasedEquipment } from '@/features/teams/hooks/useTeamBasedDashboard';
import { getPMComplianceLevel, useDashboardPMStatuses } from '@/features/equipment/hooks/useEquipmentPMStatus';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

import {
  DonutWidgetChartSkeleton,
  DonutWidgetDesktopChart,
  DonutWidgetMobileBreakdown,
} from './dashboardDonutChartShared';
import {
  useDonutStatusChartData,
  useDonutStatusCountTotal,
  useDonutTooltipFormatter,
} from './useDonutStatusChartData';

interface CenterLabelProps {
  cx: number;
  cy: number;
  count: number;
}

const CenterLabel: React.FC<CenterLabelProps> = ({ cx, cy, count }) => (
  <>
    <text
      x={cx}
      y={cy - 6}
      textAnchor="middle"
      dominantBaseline="middle"
      style={{ fontSize: '1.25rem', fontWeight: 700, fill: 'hsl(var(--foreground))' }}
    >
      {count}
    </text>
    <text
      x={cx}
      y={cy + 13}
      textAnchor="middle"
      dominantBaseline="middle"
      style={{ fontSize: '0.65rem', fill: 'hsl(var(--muted-foreground))', textTransform: 'uppercase', letterSpacing: '0.05em' }}
    >
      {count === 1 ? 'Checklist' : 'Checklists'}
    </text>
  </>
);

const PMComplianceWidget: React.FC = () => {
  const { currentOrganization } = useOrganization();
  const organizationId = currentOrganization?.id;

  const { data, isLoading, isError, isPaused, refetch } = usePMCompliance(organizationId);
  const equipment = useTeamBasedEquipment(organizationId);
  const scopedEquipment = equipment.data;
  const statuses = useDashboardPMStatuses(organizationId, scopedEquipment);
  const pmStatuses = statuses.data;
  const totalCount = useDonutStatusCountTotal(data);

  const intervalSummary = React.useMemo(() => {
    if (!pmStatuses || pmStatuses.length === 0) return null;
    let current = 0;
    let dueSoon = 0;
    let overdue = 0;
    let missingMeter = 0;
    for (const s of pmStatuses) {
      if (s.interval_type === 'hours' && s.hours_overdue == null) {
        missingMeter++;
        continue;
      }
      const level = getPMComplianceLevel(s);
      if (level === 'overdue') overdue++;
      else if (level === 'due_soon') dueSoon++;
      else if (level === 'current') current++;
    }
    return { current, dueSoon, overdue, missingMeter, total: current + dueSoon + overdue + missingMeter };
  }, [pmStatuses]);

  const totalEquipmentCount = scopedEquipment?.length ?? 0;
  const nonIntervalTrackedCount = Math.max((totalEquipmentCount || 0) - (intervalSummary?.total || 0), 0);

  const chartData = useDonutStatusChartData(data, (_status, entry) => entry.color ?? 'hsl(var(--muted))');
  const [selection, setSelection] = React.useState<string>();
  const selected = data?.find(item => item.status === selection);
  const machines = React.useMemo(() => new Map(scopedEquipment?.map(item => [item.id, item.name])), [scopedEquipment]);
  const tooltipContent = useDonutTooltipFormatter(
    totalCount,
    (count, percentage) => `${count} checklists (${percentage}%)`,
  );

  if (statuses.isError) return <LoadError label="maintenance intervals" retry={statuses.refetch} />;
  if (equipment.isError) return <LoadError label="equipment" retry={equipment.refetch} />;
  if ((isPaused && !data) || (statuses.isPaused && !statuses.data) || (equipment.isPaused && !equipment.data)) return <p role="status">Reconnect to load maintenance checklists.</p>;
  if (isError) return <LoadError label="preventive maintenance" retry={refetch} />;

  return (
    <Card className="h-full">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <ClipboardCheck className="h-4 w-4" />
          Maintenance checklists
        </CardTitle>
        <p className="text-xs text-muted-foreground">Template checklists created in the last two years</p>
      </CardHeader>
      <CardContent className="pb-4">
        {isLoading || statuses.isLoading || equipment.isLoading ? (
          <DonutWidgetChartSkeleton />
        ) : chartData && chartData.length > 0 ? (
          <div aria-label="Preventive maintenance checklists by status">
            <DonutWidgetMobileBreakdown
              data={chartData}
              totalCount={totalCount}
              mobileTestId="pm-compliance-mobile-summary"
              onSliceClick={setSelection}
              labelClassName="text-foreground"
              mobileSummary={
                <p className="text-sm text-muted-foreground">
                  <span className="font-semibold text-foreground">{totalCount}</span> {totalCount === 1 ? 'checklist' : 'checklists'}
                </p>
              }
            />
            <DonutWidgetDesktopChart
              data={chartData}
              totalCount={totalCount}
              tooltipContent={tooltipContent}
              onSliceClick={setSelection}
              legendLabelClassName="truncate text-muted-foreground"
              cellStrokeDasharray={(index) => (index % 2 === 0 ? '0' : '3 2')}
              centerLabel={<CenterLabel cx={80} cy={80} count={totalCount} />}
            />
            <Dialog open={Boolean(selected)} onOpenChange={open => { if (!open) setSelection(undefined); }}>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>{selected?.label} maintenance</DialogTitle>
                  <DialogDescription>Template checklists from the last two years. Open a work order to see the checklist.</DialogDescription>
                </DialogHeader>
                <ol className="max-h-[55dvh] divide-y overflow-y-auto">
                  {selected?.records.map(({ id, workOrderId, equipmentId }) => (
                    <li key={id}>
                      {workOrderId ? (
                        <Link to={'/dashboard/work-orders/' + workOrderId} className="flex min-h-12 flex-wrap items-center justify-between gap-x-2 py-2 text-sm underline">
                          <span className="wrap-anywhere">{machines.get(equipmentId ?? '') ?? 'Work order'}</span>
                          <span className="font-mono text-xs">#{workOrderId.slice(0, 8)}</span>
                        </Link>
                      ) : <span className="text-sm">No linked work order</span>}
                    </li>
                  ))}
                </ol>
              </DialogContent>
            </Dialog>
            <p className="sr-only">
              Checklist totals by status {chartData.map((entry) => `${entry.label} ${entry.count}`).join(', ')}.
            </p>
          </div>
        ) : (
          <EmptyState
            icon={ClipboardCheck}
            title="No maintenance checklists"
            description="Checklists appear here when a work order uses a maintenance template."
            className="py-6"
          />
        )}

        {intervalSummary && intervalSummary.total > 0 && (
          <div className="mt-3 border-t pt-3 space-y-1.5">
            <div className="mb-2 flex items-center gap-1.5">
              <p className="text-xs font-medium text-muted-foreground">Interval Tracking ({intervalSummary.total} equipment)</p>
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button type="button" className="text-muted-foreground transition-colors hover:text-foreground" aria-label="Explain interval tracking">
                      <Info className="h-3.5 w-3.5" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs text-xs">
                    Machines with maintenance due by calendar days or operating hours.
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <CheckCircle className="h-3.5 w-3.5 text-success flex-shrink-0" />
              <span>Current</span>
              <span className="ml-auto font-medium">{intervalSummary.current}</span>
            </div>
            {intervalSummary.missingMeter > 0 && (
              <div className="flex items-center gap-2 text-xs">
                <Info className="h-3.5 w-3.5" />
                <span>Missing meter readings</span>
                <span className="ml-auto font-medium">{intervalSummary.missingMeter}</span>
              </div>
            )}
            {intervalSummary.dueSoon > 0 && (
              <div className="flex items-center gap-2 text-xs">
                <Clock className="h-3.5 w-3.5 text-warning flex-shrink-0" />
                <span>Due Soon</span>
                <span className="ml-auto font-medium">{intervalSummary.dueSoon}</span>
              </div>
            )}
            {intervalSummary.overdue > 0 && (
              <div className="flex items-center gap-2 text-xs text-destructive">
                <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0" />
                <span>Overdue</span>
                <span className="ml-auto font-medium">{intervalSummary.overdue}</span>
              </div>
            )}
          </div>
        )}
        {!statuses.isLoading && !equipment.isLoading && nonIntervalTrackedCount > 0 && (
          <p className="pt-2 text-xs text-muted-foreground">
            Interval status unavailable for {nonIntervalTrackedCount} {nonIntervalTrackedCount === 1 ? 'machine' : 'machines'}.
            {' '}An interval policy and completed maintenance are required.
          </p>
        )}
      </CardContent>
    </Card>
  );
};

export default PMComplianceWidget;
