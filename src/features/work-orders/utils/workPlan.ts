import type { WorkOrderStatus } from '../types/workOrder';

export type WorkPlan = { kind: 'scheduled' | 'in_shop'; at: string };

// Both reads order by created_at DESC, id DESC. Ignore unrelated updates, even
// when parts have changed since the visit was confirmed.
export function currentWorkPlan(updates: unknown): WorkPlan | undefined {
  if (!Array.isArray(updates)) return;
  for (const row of updates) {
    if (row?.milestone !== 'scheduled' && row?.milestone !== 'in_shop') continue;
    const at = row.milestone === 'scheduled' ? row.scheduled_for : row.created_at;
    if (typeof at !== 'string' || !Number.isFinite(Date.parse(at))) return;
    return { kind: row.milestone, at };
  }
}

export function startReviewAt(
  order: { status: WorkOrderStatus; is_historical?: boolean | null },
  plan?: WorkPlan,
) {
  if (!plan || order.is_historical || (order.status !== 'accepted' && order.status !== 'assigned')) return;
  // In-shop work has no appointment. Check after 24 elapsed hours.
  return Date.parse(plan.at) + (plan.kind === 'in_shop' ? 24 * 60 * 60 * 1000 : 0);
}
