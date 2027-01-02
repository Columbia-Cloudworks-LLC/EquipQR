import { CalendarClock } from 'lucide-react';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import type { WorkPlan } from '../utils/workPlan';

type Props = {
  plan: WorkPlan;
  noStart: boolean;
  timeZone?: string;
};

export function VisitSummary({ plan, noStart, timeZone }: Props) {
  const { formatDateTime, timeZone: zone } = useFormatTimestamp(timeZone);
  return (
    <div className="flex min-w-0 gap-2 rounded-md bg-primary/5 p-3 text-sm">
      <CalendarClock aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
      <div className="min-w-0 wrap-anywhere">
        <p className="font-semibold">{plan.kind === 'scheduled' ? 'Current visit' : 'In-shop work · No visit needed'}</p>
        <p>
          {plan.kind === 'in_shop' && 'Plan posted '}
          <time dateTime={plan.at}>{formatDateTime(plan.at)}</time> <span className="text-muted-foreground">({zone})</span>
        </p>
        {noStart && <p className="mt-1 font-semibold text-destructive">No start recorded</p>}
      </div>
    </div>
  );
}
