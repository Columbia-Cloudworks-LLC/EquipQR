import React, { ReactNode, useEffect, useId, useRef, useState } from 'react';
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from 'react-router-dom';
import { cn } from "@/lib/utils";
import { TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { formatStatsCardSparklineDescription } from '@/features/dashboard/components/statsCardSparklineA11y';

function useCountUp(target: number, durationMs = 300): number {
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const [displayed, setDisplayed] = useState(prefersReducedMotion ? target : 0);
  const rafRef = useRef<number | null>(null);
  const startTimeRef = useRef<number | null>(null);

  useEffect(() => {
    if (prefersReducedMotion) {
      setDisplayed(target);
      return;
    }

    startTimeRef.current = null;

    const animate = (timestamp: number) => {
      if (startTimeRef.current === null) startTimeRef.current = timestamp;
      const elapsed = timestamp - startTimeRef.current;
      const progress = Math.min(elapsed / durationMs, 1);
      // ease-out cubic
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayed(Math.round(eased * target));
      if (progress < 1) {
        rafRef.current = requestAnimationFrame(animate);
      }
    };

    rafRef.current = requestAnimationFrame(animate);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [target, durationMs, prefersReducedMotion]);

  return displayed;
}

interface TrendData {
  direction: 'up' | 'down' | 'flat';
  delta: number;
  lowerIsBetter?: boolean;
}

interface StatsCardProps {
  icon: ReactNode;
  label: string;
  value: number | string;
  sublabel?: string;
  to?: string;
  trend?: TrendData;
  trendNote?: string;
  /** Optional 7-point sparkline data array for micro-chart visualization */
  sparkline?: number[];
  variant?: 'default' | 'warning' | 'danger';
  loading?: boolean;
  ariaDescription?: string;
}

const variantStyles = {
  default: {
    text: 'text-primary',
    chartColor: 'hsl(var(--primary))',
  },
  warning: {
    text: 'text-warning',
    chartColor: 'hsl(var(--warning))',
  },
  danger: {
    text: 'text-destructive',
    chartColor: 'hsl(var(--destructive))',
  },
};

const StatsCardSparkline = React.lazy(() => import('./StatsCardSparkline'));

export const StatsCard: React.FC<StatsCardProps> = ({
  icon,
  label,
  value,
  sublabel,
  to,
  trend,
  trendNote,
  sparkline,
  variant = 'default',
  loading = false,
  ariaDescription,
}) => {
  const styles = variantStyles[variant];
  const numericValue = typeof value === 'number' ? value : 0;
  const animatedValue = useCountUp(loading ? 0 : numericValue, 300);
  const displayValue = typeof value === 'number' ? animatedValue : value;
  const uid = useId();
  const gradientId = `sparkline-${uid.replace(/:/g, '')}`;
  const hasSparkline = sparkline && sparkline.length > 1;
  const sparklineDescription = hasSparkline
    ? formatStatsCardSparklineDescription(label, sparkline, trend, trendNote)
    : null;

  const content = (
    <div
      className={cn(
        'h-full min-w-0 p-3 transition-colors sm:p-4',
        variant === 'warning' && 'bg-warning/5',
        variant === 'danger' && 'bg-destructive/5',
        to && 'hover:bg-muted/60'
      )}
      role={ariaDescription ? 'group' : undefined}
      aria-label={ariaDescription}
    >
      {loading ? (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Skeleton className="h-4 w-4 rounded" />
            <Skeleton className="h-3 w-24" />
          </div>
          <Skeleton className="h-9 w-16" />
          <Skeleton className="h-3 w-20" />
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2 mb-2">
            <span className={cn("flex-shrink-0", styles.text)}>{icon}</span>
            <span className="text-[13px] font-medium text-muted-foreground">{label}</span>
          </div>
          <div
            className={cn(
              'font-bold tracking-tight',
              variant === 'default' ? 'text-2xl' : ['text-3xl', styles.text]
            )}
            data-testid={`${label.toLowerCase().replace(/\s+/g, '-')}-value`}
          >
            {displayValue}
          </div>
          {sublabel && <p className="mt-1 text-[13px] text-muted-foreground">{sublabel}</p>}
          {trend && (
            <div className={cn(
              "mt-1.5 flex items-center gap-1 text-xs font-medium",
              trend.direction === 'flat' ? 'text-muted-foreground'
                : (trend.direction === 'down') === Boolean(trend.lowerIsBetter) ? 'text-success' : 'text-destructive'
            )}>
              {trend.direction === 'up' && <TrendingUp className="h-3 w-3" aria-hidden />}
              {trend.direction === 'down' && <TrendingDown className="h-3 w-3" aria-hidden />}
              {trend.direction === 'flat' && <Minus className="h-3 w-3" aria-hidden />}
              {trend.delta}% this week
            </div>
          )}
          {trendNote && (
            <div className="mt-1.5 text-xs text-muted-foreground">{trendNote}</div>
          )}
          {hasSparkline && (
            <>
              <p className="sr-only">{sparklineDescription}</p>
              <React.Suspense
                fallback={
                  <div aria-hidden className="mt-2 h-10 w-full min-w-[4rem]">
                    <Skeleton className="h-10 w-full" />
                  </div>
                }
              >
                <StatsCardSparkline
                  data={sparkline!}
                  color={styles.chartColor}
                  gradientId={gradientId}
                />
              </React.Suspense>
            </>
          )}
        </>
      )}
    </div>
  );

  if (to && !loading) {
    return (
      <Link to={to} className="block min-w-0 cursor-pointer focus-visible:ring-2 focus-visible:ring-ring">
        {content}
      </Link>
    );
  }

  return content;
};
