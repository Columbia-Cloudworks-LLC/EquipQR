import type { AuditLogFilters } from '@/types/audit';

/**
 * Normalize the dateTo filter into an exclusive upper bound for `created_at`.
 */
export function normalizeAuditDateTo(dateTo: string): string {
  if (dateTo.includes('T')) {
    return dateTo;
  }
  const endDate = new Date(dateTo);
  endDate.setUTCDate(endDate.getUTCDate() + 1);
  return endDate.toISOString();
}

// Match literal percent signs, underscores and backslashes in names.
// PostgREST also accepts * as a wildcard, so pass that same pattern to the RPC.
export function auditSearchPattern(search: string): string {
  return search.replace(/[\\%_]/g, '\\$&').replaceAll('*', '%');
}

type AuditFilterQuery<T> = T & {
  eq: (column: string, value: string) => AuditFilterQuery<T>;
  gte: (column: string, value: string) => AuditFilterQuery<T>;
  lt: (column: string, value: string) => AuditFilterQuery<T>;
  or: (query: string) => AuditFilterQuery<T>;
};

export function applyAuditFilters<T>(query: T, filters?: AuditLogFilters): T {
  let filteredQuery = query as AuditFilterQuery<T>;

  if (filters?.entityType && filters.entityType !== 'all') {
    filteredQuery = filteredQuery.eq('entity_type', filters.entityType);
  }

  if (filters?.action && filters.action !== 'all') {
    filteredQuery = filteredQuery.eq('action', filters.action);
  }

  if (filters?.entityId) {
    filteredQuery = filteredQuery.eq('entity_id', filters.entityId);
  }

  if (filters?.actorId) {
    filteredQuery = filteredQuery.eq('actor_id', filters.actorId);
  }

  if (filters?.dateFrom) {
    filteredQuery = filteredQuery.gte('created_at', filters.dateFrom);
  }

  if (filters?.dateTo) {
    filteredQuery = filteredQuery.lt('created_at', normalizeAuditDateTo(filters.dateTo));
  }

  if (filters?.search) {
    // A quoted operand keeps names such as "Lift (West), #2" in one value.
    const searchTerm = JSON.stringify('%' + auditSearchPattern(filters.search) + '%');
    filteredQuery = filteredQuery.or(
      `entity_name.ilike.${searchTerm},actor_name.ilike.${searchTerm}`,
    );
  }

  return filteredQuery;
}
