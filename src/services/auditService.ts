import { arrayToCsv } from '@/utils/exportUtils';
/**
 * Audit Service
 * 
 * Provides methods to query audit log entries for compliance tracking,
 * entity history, and user activity reporting.
 */

import { supabase } from '@/integrations/supabase/client';
import { formatIsoZulu } from '@/utils/dateFormatter';
import { buildAuditLogQueryResult, resolveAuditPagination } from '@/services/auditPagination';
import { applyAuditFilters } from '@/services/auditFilters';
import type { ApiResponse } from '@/services/base/BaseService';
import {
  fetchAuditLogExportEntries,
  logAuditExportNotification,
} from '@/services/auditExportPagination';
import {
  createServiceErrorResponse,
  createServiceSuccessResponse,
} from '@/services/serviceResponseHelpers';
import {
  AuditLogEntry,
  AuditLogFilters,
  AuditLogPagination,
  AuditLogQueryResult,
  AuditLogCsvRow,
  AuditLogTimelineBucket,
  AuditLogTimelineRow,
  ENTITY_TYPE_LABELS,
  ACTION_LABELS,
  FIELD_LABELS,
  AuditChanges,
} from '@/types/audit';

// ============================================
// Constants
// ============================================

type ServiceResponse<T> = ApiResponse<T>;

/**
 * Format changes object into a human-readable description
 */
function formatChangesDescription(changes: AuditChanges): string {
  const descriptions: string[] = [];
  
  for (const [field, change] of Object.entries(changes)) {
    const fieldLabel = FIELD_LABELS[field] || field;
    
    if (change.old === null && change.new !== null) {
      descriptions.push(`${fieldLabel}: set to "${change.new}"`);
    } else if (change.old !== null && change.new === null) {
      descriptions.push(`${fieldLabel}: removed (was "${change.old}")`);
    } else if (change.old !== change.new) {
      descriptions.push(`${fieldLabel}: "${change.old}" → "${change.new}"`);
    }
  }
  
  return descriptions.join('; ') || 'No changes recorded';
}

/**
 * Convert audit entries to CSV format.
 * Timestamps are emitted as ISO-8601 Zulu (UTC) for compliance exports — not
 * browser-local `toLocale*` rendering.
 */
function convertToCsvRows(entries: AuditLogEntry[]): AuditLogCsvRow[] {
  return entries.map(entry => {
    const timestampUtc = formatIsoZulu(entry.created_at);
    return {
      date: timestampUtc,
      time: '',
      entityType: ENTITY_TYPE_LABELS[entry.entity_type] || entry.entity_type,
      entityName: entry.entity_name || 'Unknown',
      action: ACTION_LABELS[entry.action] || entry.action,
      changedBy: entry.actor_name,
      changedByEmail: entry.actor_email || '',
      changesDescription: formatChangesDescription(entry.changes),
    };
  });
}

/**
 * Generate CSV string from rows
 */
function generateCsvString(rows: AuditLogCsvRow[]): string {
  const headers = [
    'Timestamp (UTC)',
    'Entity Type',
    'Entity Name',
    'Action',
    'Changed By',
    'Email',
    'Changes',
  ];
  
  return arrayToCsv(headers, rows.map(row => [
    row.date, row.entityType, row.entityName, row.action,
    row.changedBy, row.changedByEmail, row.changesDescription,
  ]));
}

const auditExportFields = [
  'id', 'organization_id', 'created_at', 'entity_type', 'entity_id', 'entity_name',
  'action', 'actor_id', 'actor_name', 'actor_email', 'changes',
] as const satisfies readonly (keyof AuditLogEntry)[];

export function auditJson(entries: AuditLogEntry[]): string {
  return JSON.stringify(entries.map(entry =>
    Object.fromEntries(auditExportFields.map(field => [field, entry[field]]))), null, 2);
}

// ============================================
// Audit Service
// ============================================

export const auditService = {
  /**
   * Get organization-wide audit log with filters
   */
  async getOrganizationAuditLog(
    organizationId: string,
    filters?: AuditLogFilters,
    pagination?: AuditLogPagination
  ): Promise<ServiceResponse<AuditLogQueryResult>> {
    try {
      const { pageSize, offset } = resolveAuditPagination(pagination, 50);
      
      // Build query
      let query = supabase
        .from('audit_log')
        .select('*', { count: 'exact' })
        .eq('organization_id', organizationId);
      
      query = applyAuditFilters(query, filters);

      // Apply pagination and ordering
      query = query
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(offset, offset + pageSize - 1);
      
      const { data, error, count } = await query;
      
      if (error) throw error;
      
      return createServiceSuccessResponse(
        buildAuditLogQueryResult((data ?? []) as unknown as AuditLogEntry[], count ?? 0, offset, pageSize),
      );
    } catch (error) {
      return createServiceErrorResponse(error, 'AuditService error');
    }
  },

  /**
   * Export audit log to CSV
   */
  async exportToCsv(
    organizationId: string,
    filters?: AuditLogFilters,
    onProgress?: (progress: { current: number; total: number }) => void
  ): Promise<ServiceResponse<string>> {
    try {
      const allEntries = await fetchAuditLogExportEntries({
        organizationId,
        filters,
        select:
          'id, created_at, entity_type, entity_name, action, actor_name, actor_email, changes',
        onProgress,
      });

      await logAuditExportNotification(organizationId, allEntries.length);

      const csvRows = convertToCsvRows(allEntries);
      const csvString = generateCsvString(csvRows);
      
      return createServiceSuccessResponse(csvString);
    } catch (error) {
      return createServiceErrorResponse(error, 'AuditService error');
    }
  },

  /**
   * Export audit log to JSON
   */
  async exportToJson(
    organizationId: string,
    filters?: AuditLogFilters,
    onProgress?: (progress: { current: number; total: number }) => void
  ): Promise<ServiceResponse<string>> {
    try {
      const cutoff = new Date().toISOString();

      const allEntries = await fetchAuditLogExportEntries({
        organizationId,
        filters,
        select: auditExportFields.join(','),
        createdAtLte: cutoff,
        onProgress,
      });

      await logAuditExportNotification(organizationId, allEntries.length);

      const jsonString = auditJson(allEntries);
      return createServiceSuccessResponse(jsonString);
    } catch (error) {
      return createServiceErrorResponse(error, 'AuditService error');
    }
  },

  /**
   * Get bucketed audit-event counts for the timeline histogram (issue #641).
   *
   * Calls the SECURITY DEFINER `get_audit_log_timeline` RPC, which mirrors
   * the audit_log SELECT RLS via an explicit organization_members guard.
   * The bucket parameter is whitelisted in SQL (`minute` / `hour` / `day`).
   */
  async getAuditTimeline(
    organizationId: string,
    params: {
      bucket: AuditLogTimelineBucket;
      dateFrom: string;
      dateTo: string;
      filters?: AuditLogFilters;
    }
  ): Promise<ServiceResponse<AuditLogTimelineRow[]>> {
    try {
      const { bucket, dateFrom, dateTo, filters } = params;

      // The timeline RPC has no entity ID parameter. For a record-specific
      // link, read only timestamps and actions with the same filters as Events.
      if (filters?.entityId) {
        const entries = await fetchAuditLogExportEntries({
          organizationId, filters: { ...filters, dateFrom, dateTo }, select: 'id, created_at, action',
        });
        const grouped = new Map<string, AuditLogTimelineRow>();
        const interval = { minute: 60_000, hour: 3_600_000, day: 86_400_000 }[bucket];
        for (const entry of entries) {
          const time = Date.parse(entry.created_at);
          const start = new Date(Math.floor(time / interval) * interval).toISOString();
          const key = start + entry.action;
          const row = grouped.get(key) ?? { bucket: start, action: entry.action, count: 0 };
          row.count++;
          grouped.set(key, row);
        }
        return createServiceSuccessResponse([...grouped.values()].reverse());
      }

      const { data, error } = await supabase.rpc('get_audit_log_timeline', {
        p_organization_id: organizationId,
        p_bucket: bucket,
        p_date_from: dateFrom,
        p_date_to: dateTo,
        p_entity_type:
          filters?.entityType && filters.entityType !== 'all'
            ? filters.entityType
            : undefined,
        p_action:
          filters?.action && filters.action !== 'all' ? filters.action : undefined,
        p_actor_id: filters?.actorId ?? undefined,
        p_search: filters?.search ?? undefined,
      });

      if (error) throw error;

      const rows = (data ?? []) as AuditLogTimelineRow[];
      return createServiceSuccessResponse(rows);
    } catch (error) {
      return createServiceErrorResponse(error, 'AuditService error');
    }
  },

};

// Export helper functions for use in components
export { formatChangesDescription, convertToCsvRows, generateCsvString };
