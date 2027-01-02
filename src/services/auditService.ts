import type { Tables } from '@/integrations/supabase/types';
import { auditActionLabel, auditInvitation, auditNoteIds, auditValueText, normalizeAuditChanges } from '@/services/auditChanges';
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
import { applyAuditFilters, auditSearchPattern } from '@/services/auditFilters';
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
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  AuditLogFilters,
  AuditLogPagination,
  AuditLogQueryResult,
  AuditLogCsvRow,
  AuditLogTimelineBucket,
  AuditLogTimelineRow,
  ENTITY_TYPE_LABELS,
  FIELD_LABELS,
  AuditChanges,
} from '@/types/audit';

// ============================================
// Constants
// ============================================

type ServiceResponse<T> = ApiResponse<T>;
type DownloadRow = Omit<Tables<'audit_log'>, 'metadata' | 'changes'> & { changes: unknown; metadata?: unknown };

function readAction(value: string) {
  const action = Object.values(AUDIT_ACTIONS).find(item => item === value);
  if (!action) throw new Error('Unrecognized audit action.');
  return action;
}

function readEntityType(value: string) {
  const entityType = Object.values(AUDIT_ENTITY_TYPES).find(item => item === value);
  if (!entityType) throw new Error('Unrecognized audit entity type.');
  return entityType;
}

function readEntry(row: Tables<'audit_log'>): AuditLogEntry {
  const action = readAction(row.action);
  const metadata = row.metadata;
  if (!row.organization_id) throw new Error('Missing audit organization.');
  return {
    ...row,
    organization_id: row.organization_id,
    action,
    entity_type: readEntityType(row.entity_type),
    changes: normalizeAuditChanges(row.changes, action),
    metadata: metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : {},
  };
}

/**
 * Format changes object into a human-readable description
 */
function formatChangesDescription(changes: AuditChanges): string {
  const descriptions: string[] = [];
  
  for (const [field, change] of Object.entries(changes)) {
    const fieldLabel = FIELD_LABELS[field] || field;
    
    if (change.old === null && change.new === null) {
      descriptions.push(fieldLabel + ' (empty)');
    } else if (change.old === null && change.new !== null) {
      descriptions.push(`${fieldLabel}: set to "${auditValueText(change.new)}"`);
    } else if (change.old !== null && change.new === null) {
      descriptions.push(`${fieldLabel}: removed (was "${auditValueText(change.old)}")`);
    } else if (change.old !== change.new) {
      descriptions.push(`${fieldLabel}: "${auditValueText(change.old)}" → "${auditValueText(change.new)}"`);
    }
  }
  
  return descriptions.join('; ') || 'No changes recorded';
}

/**
 * Convert audit entries to CSV format.
 * Timestamps are emitted as ISO-8601 Zulu (UTC) for compliance exports — not
 * browser-local `toLocale*` rendering.
 */
function convertToCsvRows(entries: DownloadRow[]): AuditLogCsvRow[] {
  return entries.map(entry => {
    const action = readAction(entry.action);
    const changes = normalizeAuditChanges(entry.changes, action);
    const noteIds = auditNoteIds(entry);
    const timestampUtc = formatIsoZulu(entry.created_at);
    return {
      date: timestampUtc,
      time: '',
      entityType: ENTITY_TYPE_LABELS[readEntityType(entry.entity_type)],
      entityName: entry.entity_name || 'Unknown',
      action: auditActionLabel(action, changes, noteIds.note_id),
      changedBy: entry.actor_name,
      changedByEmail: entry.actor_email || '',
      changesDescription: formatChangesDescription(changes),
      entryId: entry.id,
      entityId: entry.entity_id,
      invitation: auditInvitation(entry),
      ...noteIds,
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
    'Changes', 'Entry ID', 'Entity ID', 'Invitation ID', 'Invitation Role', 'Invitation Status', 'Note ID', 'Image ID',
  ];
  
  return arrayToCsv(headers, rows.map(row => [
    row.date, row.entityType, row.entityName, row.action,
    row.changedBy, row.changedByEmail, row.changesDescription, row.entryId, row.entityId,
    row.invitation?.id ?? '', row.invitation?.role ?? '', row.invitation?.status ?? '', row.note_id ?? '', row.image_id ?? '',
  ]));
}

const auditExportFields = [
  'id', 'organization_id', 'created_at', 'entity_type', 'entity_id', 'entity_name',
  'action', 'actor_id', 'actor_name', 'actor_email', 'changes',
] as const satisfies readonly (keyof AuditLogEntry)[];

export function auditJson(entries: DownloadRow[]): string {
  return JSON.stringify(entries.map(entry => ({
    ...Object.fromEntries(auditExportFields.map(field => [field, entry[field]])),
    invitation: auditInvitation(entry),
    ...auditNoteIds(entry),
  })), null, 2);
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
    pagination?: AuditLogPagination,
    signal?: AbortSignal,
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
      
      if (signal) query = query.abortSignal(signal);
      const { data, error, count } = await query;
      
      if (error) throw error;
      if (count == null) throw new Error('Missing audit event count. Refresh and try again.');

      return createServiceSuccessResponse(
        buildAuditLogQueryResult((data ?? []).map(readEntry), count, offset, pageSize),
      );
    } catch (error) {
      signal?.throwIfAborted();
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
        createdAtLte: new Date().toISOString(),
        onProgress,
      });

      const csvRows = convertToCsvRows(allEntries);
      const csvString = generateCsvString(csvRows);
      await logAuditExportNotification(organizationId, allEntries.length);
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
        createdAtLte: cutoff,
        onProgress,
      });

      const jsonString = auditJson(allEntries);
      await logAuditExportNotification(organizationId, allEntries.length);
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
    },
    signal?: AbortSignal,
  ): Promise<ServiceResponse<AuditLogTimelineRow[]>> {
    try {
      const { bucket, dateFrom, dateTo, filters } = params;

      // The timeline RPC has no entity ID parameter. For a record-specific
      // link, read only timestamps and actions with the same filters as Events.
      if (filters?.entityId) {
        const grouped = new Map<string, AuditLogTimelineRow>();
        const interval = { minute: 60_000, hour: 3_600_000, day: 86_400_000 }[bucket];
        // Aggregate as each page arrives. The download size limit does not apply to the chart.
        let offset = 0;
        for (;;) {
          const query = supabase.from('audit_log').select('id, created_at, action', { count: 'exact' })
            .eq('organization_id', organizationId)
            .order('created_at', { ascending: false }).order('id', { ascending: false })
            .range(offset, offset + 999);
          signal?.throwIfAborted();
          if (signal) query.abortSignal(signal);
          const { data, error, count } = await applyAuditFilters(query, { ...filters, dateFrom, dateTo });
          if (error) throw error;
          if (count == null) throw new Error('Missing audit timeline count.');
          for (const entry of data ?? []) {
            const start = new Date(Math.floor(Date.parse(entry.created_at) / interval) * interval).toISOString();
            const key = start + entry.action;
            const row = grouped.get(key) ?? { bucket: start, action: readAction(entry.action), count: 0 };
            row.count++;
            grouped.set(key, row);
          }
          offset += data?.length ?? 0;
          if (offset >= count) break;
          if (!data?.length) throw new Error('The audit log changed. Refresh the timeline.');
        }
        return createServiceSuccessResponse([...grouped.values()].reverse());
      }

      const paramsForRpc = {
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
        p_search: filters?.search ? auditSearchPattern(filters.search) : undefined,
      };

      // Each bucket can return three rows. Order both keys before paginating
      // so an action split across an API page boundary isn't dropped.
      const rows: AuditLogTimelineRow[] = [];
      const pageSize = 1000;
      for (;;) {
        signal?.throwIfAborted();
        const query = supabase.rpc('get_audit_log_timeline', paramsForRpc)
          .order('bucket').order('action').range(rows.length, rows.length + pageSize - 1);
        if (signal) query.abortSignal(signal);
        const { data, error } = await query;
        if (error) throw error;
        for (const row of data ?? []) rows.push({ ...row, action: readAction(row.action) });
        if (!data || data.length < pageSize) break;
      }
      return createServiceSuccessResponse(rows);
    } catch (error) {
      signal?.throwIfAborted();
      return createServiceErrorResponse(error, 'AuditService error');
    }
  },

};

// Export helper functions for use in components
export { formatChangesDescription, convertToCsvRows, generateCsvString };
