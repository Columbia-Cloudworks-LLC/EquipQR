import React from 'react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Activity, Forklift, ClipboardList, AlertTriangle, CheckCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { TeamEquipmentStats, TeamWorkOrderStats } from '@/features/teams/services/teamStatsService';

interface TeamActivitySummaryProps {
  teamId: string;
  equipmentStats: TeamEquipmentStats | undefined;
  workOrderStats: TeamWorkOrderStats | undefined;
  isLoading: boolean;
}

interface StatItemProps {
  label: string;
  value: number | undefined;
  icon: React.ReactNode;
  href?: string;
  variant?: 'default' | 'warning' | 'success';
  isLoading?: boolean;
}

const StatItem: React.FC<StatItemProps> = ({
  label,
  value,
  icon,
  href,
  variant = 'default',
  isLoading = false,
}) => {
  const content = (
    <div className={cn('flex items-center gap-3 py-3', href && 'hover:bg-muted/50')}>
      <span className={cn(
        'text-muted-foreground',
        variant === 'warning' && (value ?? 0) > 0 && 'text-warning',
        variant === 'success' && 'text-success'
      )} aria-hidden>
        {icon}
      </span>
      <span className="flex-1 text-sm">{label}</span>
      {isLoading ? (
        <Skeleton className="h-8 w-12 mb-1" />
      ) : (
        <span className={cn(
          'text-lg font-semibold tabular-nums',
          variant === 'warning' && (value ?? 0) > 0 && 'text-warning'
        )}>
          {value ?? '—'}
        </span>
      )}
    </div>
  );

  if (href && !isLoading) {
    return (
      <Link to={href} className="block">
        {content}
      </Link>
    );
  }

  return content;
};

/**
 * Activity summary component showing key team metrics
 */
const TeamActivitySummary: React.FC<TeamActivitySummaryProps> = ({
  teamId,
  equipmentStats,
  workOrderStats,
  isLoading,
}) => {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-lg">
          <Activity className="h-5 w-5" />
          Team Activity
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="divide-y">
          {/* Equipment Count */}
          <StatItem
            label="Total Equipment"
            value={equipmentStats?.totalEquipment}
            icon={<Forklift className="h-5 w-5" />}
            href={`/dashboard/equipment?team=${teamId}`}
            isLoading={isLoading}
          />
          
          {/* Active Work Orders */}
          <StatItem
            label="Active Work Orders"
            value={workOrderStats?.activeWorkOrders}
            icon={<ClipboardList className="h-5 w-5" />}
            href={`/dashboard/work-orders?team=${teamId}&status=active`}
            isLoading={isLoading}
          />
          
          {/* Overdue Work Orders */}
          <StatItem
            label="Overdue"
            value={workOrderStats?.overdueWorkOrders}
            icon={<AlertTriangle className="h-5 w-5" />}
            href={`/dashboard/work-orders?team=${teamId}&date=overdue`}
            variant="warning"
            isLoading={isLoading}
          />
          
          {/* Completed Work Orders */}
          <StatItem
            label="Completed"
            value={workOrderStats?.completedWorkOrders}
            icon={<CheckCircle className="h-5 w-5" />}
            href={`/dashboard/work-orders?team=${teamId}&status=completed`}
            variant="success"
            isLoading={isLoading}
          />
        </div>
      </CardContent>
    </Card>
  );
};

export default TeamActivitySummary;
