import type { WorkOrderServiceFilters } from '@/features/work-orders/types/workOrder';
import {
  COLLECTIBLE_UNPAID_INVOICE_STATUSES,
  dueDateBounds,
  type WorkOrderListAccess,
  type WorkOrderListContract,
  type WorkOrderListTeam,
} from '@/features/work-orders/utils/workOrderListContract';

/**
 * Callable filter surface for this helper. Kept off the public generic
 * constraint so PostgrestFilterBuilder's generic `eq` stays assignable.
 */
type WorkOrderFilterQuery<T> = {
  eq: (column: string, value: string) => WorkOrderFilterQuery<T> & T;
  is: (column: string, value: null | boolean) => WorkOrderFilterQuery<T> & T;
  lt: (column: string, value: string) => WorkOrderFilterQuery<T> & T;
  lte: (column: string, value: string) => WorkOrderFilterQuery<T> & T;
  gte: (column: string, value: string) => WorkOrderFilterQuery<T> & T;
  not: (column: string, operator: string, value: string | null) => WorkOrderFilterQuery<T> & T;
  or: (filters: string) => WorkOrderFilterQuery<T> & T;
  in: (column: string, values: readonly string[]) => WorkOrderFilterQuery<T> & T;
};

/** Timed work is late after the deadline. All-day work is late after its local day. */
export function overdueDatePredicate(now: Date): string {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return `due_date.lt.${midnight.toISOString()},and(due_date_has_time.eq.true,due_date.lt.${now.toISOString()})`;
}

export type WorkOrderSupabaseFilterOptions = {
  /** When true, overdue filter excludes completed and cancelled statuses (dashboard list). */
  overdueExcludeTerminalStatuses?: boolean;
};

/**
 * Applies shared status / priority / assignee / due-date filters to a work_orders query.
 */
export function applyWorkOrderSupabaseFilters<T>(
  query: T,
  filters: Pick<
    WorkOrderServiceFilters,
    'status' | 'priority' | 'assigneeId' | 'dueDateFilter'
  >,
  options: WorkOrderSupabaseFilterOptions = {},
): T {
  const { overdueExcludeTerminalStatuses = false } = options;
  let next = query as T & WorkOrderFilterQuery<T>;

  if (filters.status && filters.status !== 'all') {
    next = next.eq('status', filters.status);
  }

  if (filters.priority && filters.priority !== 'all') {
    next = next.eq('priority', filters.priority);
  }

  if (filters.assigneeId && filters.assigneeId !== 'all') {
    if (filters.assigneeId === 'unassigned') {
      next = next.is('assignee_id', null);
    } else {
      next = next.eq('assignee_id', filters.assigneeId);
    }
  }

  if (filters.dueDateFilter) {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const weekFromNow = new Date(today);
    weekFromNow.setDate(weekFromNow.getDate() + 7);

    switch (filters.dueDateFilter) {
      case 'overdue': {
        next = next.or(overdueDatePredicate(now));
        if (overdueExcludeTerminalStatuses) {
          next = next
            .not('status', 'eq', 'completed')
            .not('status', 'eq', 'cancelled');
        }
        break;
      }
      case 'today': {
        const tomorrow = new Date(today);
        tomorrow.setDate(tomorrow.getDate() + 1);
        next = next
          .gte('due_date', today.toISOString())
          .lt('due_date', tomorrow.toISOString());
        break;
      }
      case 'this_week':
        next = next
          .gte('due_date', today.toISOString())
          .lt('due_date', weekFromNow.toISOString());
        break;
    }
  }

  return next;
}

/**
 * Filters by the work order's team, which is always its equipment's team.
 * Requires the equipment `!inner` join so `equipment.team_id` filters the parent rows.
 * Never put `equipment.*` columns inside a top-level `or()`: PostgREST rejects
 * embedded columns there with PGRST100.
 */
export function applyEffectiveTeamFilter<T>(query: T, team: WorkOrderListTeam): T {
  const next = query as T & WorkOrderFilterQuery<T>;

  switch (team.kind) {
    case 'all':
      return next;
    case 'unassigned':
      return next.is('equipment.team_id', null) as T;
    case 'team':
      return next.eq('equipment.team_id', team.teamId) as T;
    default: {
      const _exhaustive: never = team;
      return _exhaustive;
    }
  }
}

export function applyWorkOrderListAccess<T>(query: T, access: WorkOrderListAccess): T {
  const next = query as T & WorkOrderFilterQuery<T>;

  switch (access.kind) {
    case 'org_admin':
      return next;
    case 'none':
      return next;
    case 'teams':
      return next.in('equipment.team_id', access.teamIds) as T;
    default: {
      const _exhaustive: never = access;
      return _exhaustive;
    }
  }
}

export function applyWorkOrderListContract<T>(
  query: T,
  contract: WorkOrderListContract,
  now: Date = new Date(),
): T {
  let next = query as T & WorkOrderFilterQuery<T>;

  next = applyWorkOrderListAccess(next, contract.access) as T & WorkOrderFilterQuery<T>;
  next = applyEffectiveTeamFilter(next, contract.team) as T & WorkOrderFilterQuery<T>;

  if (contract.status === 'active') {
    next = next.not('status', 'in', '(completed,cancelled)');
  } else if (contract.status) {
    next = next.eq('status', contract.status);
  }

  if (contract.priority) {
    next = next.eq('priority', contract.priority);
  }

  switch (contract.assignee.kind) {
    case 'all':
      break;
    case 'mine':
    case 'user':
      next = next.eq('assignee_id', contract.assignee.userId);
      break;
    case 'unassigned':
      next = next.is('assignee_id', null);
      break;
    default: {
      const _exhaustive: never = contract.assignee;
      return _exhaustive;
    }
  }

  const bounds = dueDateBounds(contract.dueDate, now);
  if (contract.dueDate.kind === 'overdue' && bounds.endIso) {
    next = next.or(overdueDatePredicate(now));
  } else if (contract.dueDate.kind === 'today' && bounds.startIso && bounds.endIso) {
    next = next.gte('due_date', bounds.startIso).lt('due_date', bounds.endIso);
  } else if (contract.dueDate.kind === 'this_week' && bounds.startIso && bounds.endIso) {
    next = next.gte('due_date', bounds.startIso).lte('due_date', bounds.endIso);
  }

  if (bounds.excludeTerminal) {
    next = next.not('status', 'eq', 'completed').not('status', 'eq', 'cancelled');
  }

  switch (contract.invoice.kind) {
    case 'all':
      break;
    case 'paid':
      next = next.eq('invoice_status', 'paid');
      break;
    case 'overdue':
      next = next.eq('invoice_status', 'overdue');
      break;
    case 'not_exported':
      // Historical / already-billed records are flagged "do not sync" and must
      // never show up in the unbilled queue.
      next = next.is('quickbooks_invoice_id', null).is('quickbooks_sync_excluded', false);
      break;
    case 'unpaid':
      next = next
        .not('quickbooks_invoice_id', 'is', null)
        .or(
          `invoice_status.is.null,invoice_status.in.(${[...COLLECTIBLE_UNPAID_INVOICE_STATUSES].join(',')})`,
        );
      break;
    default: {
      const _exhaustive: never = contract.invoice;
      return _exhaustive;
    }
  }

  return next;
}
