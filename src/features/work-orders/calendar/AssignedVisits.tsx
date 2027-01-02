import { ChevronDown } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import type { WorkOrder } from '../types/workOrder';
import { startReviewAt } from '../utils/workPlan';

type Props = {
  orders: readonly WorkOrder[];
  userId?: string;
  now: number;
};

export function AssignedVisits({ orders, userId, now }: Props) {
  const { formatDateTime, timeZone } = useFormatTimestamp(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const plans = orders.flatMap(order => {
    const plan = order.visitPlan;
    if (!userId || order.assignee_id !== userId || !plan || order.is_historical ||
        order.status === 'completed' || order.status === 'cancelled') return [];
    const reviewAt = startReviewAt(order, plan);
    const noStart = reviewAt !== undefined && reviewAt <= now;
    const at = Date.parse(plan.at);
    if (!noStart && (plan.kind === 'in_shop' || at <= now)) return [];
    return [{ order, plan, at, noStart }];
  }).sort((a, b) => a.at - b.at);
  if (!plans.length) return null;

  const waiting = plans.filter(p => p.noStart).length;
  const next = plans.find(p => !p.noStart);
  return (
    <details className="group mb-3 rounded-lg border bg-card px-3 text-sm">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 py-3">
        <span className="font-semibold">Assigned to you · All your teams</span>
        {waiting > 0 && <span className="font-medium text-destructive">No start recorded ({waiting})</span>}
        {next && <span>Next visit · {formatDateTime(next.plan.at)}</span>}
        <ChevronDown aria-hidden className="ml-auto size-4 shrink-0 group-open:rotate-180" />
      </summary>
      <p className="pb-2 text-xs text-muted-foreground">All dates, regardless of calendar filters. Times in {timeZone}.</p>
      <ul className="max-h-72 divide-y overflow-y-auto">
        {plans.map(({ order, plan, noStart }) => (
          <li key={order.id}>
            <Link className="block wrap-anywhere py-2 focus-visible:ring-2 focus-visible:ring-inset" to={`/dashboard/work-orders/${order.id}`}>
              <span className="font-medium text-primary underline">{order.title}</span>
              {order.equipmentName && <> · {order.equipmentName}</>}
              <span className="block">
                {plan.kind === 'scheduled' ? 'Visit' : 'In-shop plan posted'} · {formatDateTime(plan.at)}
                {noStart && <span className="font-medium text-destructive"> · No start recorded</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}
