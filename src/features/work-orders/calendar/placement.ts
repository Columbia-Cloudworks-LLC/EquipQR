import { type WorkPlan, startReviewAt } from '../utils/workPlan';
import {
  applyDueWrite,
  isDueOverdue,
  parseDue,
  placeWorkOrder,
  todayLocal,
  type CalendarDay,
  type CalendarPlacement,
  type DueColumns,
  type DueDate,
  type DueWrite,
} from '@/features/work-orders/calendar/dueDate';
import type { CalendarEditability } from '@/features/work-orders/calendar/editability';
import type { WorkOrderPriority, WorkOrderStatus } from '@/features/work-orders/types/workOrder';

export type CalendarWorkOrderSource = DueColumns & {
  id: string;
  title: string;
  status: WorkOrderStatus;
  priority: WorkOrderPriority;
  teamId?: string | null;
  createdDate?: string;
  created_date?: string;
  estimatedHours?: number | null;
  estimated_hours?: number | null;
  _isPendingSync?: boolean;
  is_historical?: boolean | null;
  visitPlan?: WorkPlan;
};

export type CalendarItem = {
  readonly workOrderId: string;
  readonly title: string;
  readonly placement: CalendarPlacement | { kind: 'plan'; plan: WorkPlan; noStart: boolean };
  readonly editability: CalendarEditability;
  readonly status: WorkOrderStatus;
  readonly priority: WorkOrderPriority;
  readonly overdue: boolean;
};

export type CalendarDragResult =
  | { readonly kind: 'applied'; readonly due: DueDate }
  | { readonly kind: 'rejected' };

function createdEpochMsOf(source: CalendarWorkOrderSource): number | undefined {
  const raw = source.createdDate ?? source.created_date;
  if (raw == null || raw === '') return undefined;

  const epochMs = Date.parse(raw);
  return Number.isNaN(epochMs) ? undefined : epochMs;
}

function createdOnDay(source: CalendarWorkOrderSource): CalendarDay {
  const epochMs = createdEpochMsOf(source);
  if (epochMs == null) return todayLocal();

  const date = new Date(epochMs);
  return { y: date.getFullYear(), m: date.getMonth() + 1, d: date.getDate() };
}

function estimatedHoursOf(source: CalendarWorkOrderSource): number | null {
  const hours = source.estimatedHours ?? source.estimated_hours;
  return hours == null ? null : hours;
}

export function toCalendarItem(
  source: CalendarWorkOrderSource,
  editability: CalendarEditability,
  timeZone?: string,
  nowMs: number = Date.now(),
): CalendarItem {
  const due = parseDue(source);
  const createdEpochMs = createdEpochMsOf(source);
  return {
    workOrderId: source.id,
    title: source.title,
    placement: placeWorkOrder(due, createdOnDay(source), estimatedHoursOf(source), createdEpochMs),
    editability,
    status: source.status,
    priority: source.priority,
    overdue: isDueOverdue(due, source.status, nowMs, timeZone),
  };
}

// A plan is a read-only milestone. A deadline is separate and retains its own
// edit rules, even when both fall on the same day or at exactly the same time.
export function toCalendarItems(
  source: CalendarWorkOrderSource,
  editability: CalendarEditability,
  timeZone?: string,
  nowMs: number = Date.now(),
): CalendarItem[] {
  const deadline = toCalendarItem(source, editability, timeZone, nowMs);
  const plan = source.visitPlan;
  if (!plan || source.is_historical || source.status === 'cancelled' || source.status === 'completed') return [deadline];
  const reviewAt = startReviewAt(source, plan);
  const visit: CalendarItem = {
    ...deadline,
    editability: { kind: 'readOnly', reason: 'plan' },
    overdue: false,
    placement: { kind: 'plan', plan, noStart: reviewAt !== undefined && reviewAt <= nowMs },
  };
  return deadline.placement.kind === 'unscheduled' ? [visit] : [visit, deadline];
}

export function applyCalendarDrag(
  editability: CalendarEditability,
  current: DueDate,
  write: DueWrite,
): CalendarDragResult {
  if (editability.kind !== 'editable') return { kind: 'rejected' };
  return { kind: 'applied', due: applyDueWrite(current, write) };
}
