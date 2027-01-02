import { useEffect, useReducer } from 'react';
import type { WorkOrder } from '../types/workOrder';
import { startReviewAt } from '../utils/workPlan';

// One timer per visible screen, even on a calendar with many visits. The
// clock boundary must be noticed even if no rows changed on the server.
export function usePlanClock(orders: readonly Pick<WorkOrder, 'status' | 'is_historical' | 'visitPlan'>[]) {
  const [tick, refresh] = useReducer((i: number) => i + 1, 0);
  const now = Date.now();
  let next = Infinity;
  for (const order of orders) {
    const at = startReviewAt(order, order.visitPlan);
    if (at !== undefined && at > now && at < next) next = at;
  }
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timer = window.setTimeout(refresh, Math.min(next - Date.now(), 2_147_483_647));
    return () => window.clearTimeout(timer);
  }, [next, tick]);
  return now;
}
