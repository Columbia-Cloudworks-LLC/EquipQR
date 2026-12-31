import { beginSubmission } from '@/utils/replayKey';
import { supabase } from '@/integrations/supabase/client';
import { logger } from '@/utils/logger';
import { getInvokeErrorPayload } from '@/services/google-workspace/invokeError';
import type { ReportType, ExportFilters, ExportRequest } from '@/features/reports/types/reports';
import { applyDateRangeFilter } from '@/features/reports/utils/applyDateRangeFilter';
import {
  buildEquipmentExportCountQuery,
  buildWorkOrderExportCountQuery,
} from '@/features/reports/utils/exportCountQueries';

/**
 * Export a report by calling the export-report edge function.
 * Equipment and work-orders use async jobs by default (#1193) when `asyncMode` is true.
 */
export async function exportReport(
  reportType: ReportType,
  organizationId: string,
  filters: ExportFilters,
  columns: string[],
  options?: { asyncMode?: boolean; requestId?: string },
): Promise<Blob | { async: true; jobId: string; status: string }> {
  const asyncMode =
    options?.asyncMode === true ||
    (options?.asyncMode !== false && (reportType === 'equipment' || reportType === 'work-orders'));

  const submission = asyncMode ? beginSubmission(['export', organizationId, reportType, columns, filters]) : null;
  const request: ExportRequest & { async?: boolean; requestId?: string } = {
    reportType,
    organizationId,
    filters,
    columns,
    format: 'csv',
    ...(asyncMode ? { async: true, requestId: options?.requestId ?? submission?.requestId } : {}),
  };

  logger.info('Initiating report export', {
    reportType,
    organizationId,
    columnCount: columns.length,
    asyncMode,
  });

  const invokeResult = await supabase.functions
    .invoke('export-report', {
      body: request,
    })
    .catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : 'Failed to invoke export-report';
      logger.error('Report export invoke failed', { error: msg });
      throw Object.assign(new Error(msg), { cause: err });
    });

  const { data, error: invokeError } = invokeResult;
  if (invokeError) {
    const errorPayload = await getInvokeErrorPayload(
      invokeError as Error & { context?: unknown },
    );
    const message = errorPayload?.error || invokeError.message || 'Failed to export report';
    logger.error('Report export failed', { error: message });
    throw Object.assign(new Error(message), { cause: invokeError });
  }

  if (data && typeof data === 'object' && 'error' in data) {
    const errorData = data as { error: string; details?: string };
    logger.error('Report export returned error', { error: errorData.error });
    throw new Error(errorData.details || errorData.error);
  }

  if (
    data &&
    typeof data === 'object' &&
    'async' in data &&
    (data as { async?: boolean }).async === true &&
    'jobId' in data
  ) {
    const job = data as { async: true; jobId: string; status: string };
    submission?.acknowledge();
    return { async: true, jobId: job.jobId, status: job.status };
  }

  if (typeof data === 'string') {
    return new Blob([data], { type: 'text/csv;charset=utf-8;' });
  }

  if (data instanceof Blob) {
    return data;
  }

  throw new Error('Unexpected response format from export function');
}

/**
 * Trigger a file download in the browser
 * 
 * @param blob - The file content as a Blob
 * @param filename - The desired filename
 */
export { downloadBlob } from '@/utils/exportUtils';

/**
 * Generate a filename for the export
 * 
 * @param reportType - The type of report
 * @param organizationName - The organization name (sanitized)
 * @returns A formatted filename
 */
export function generateExportFilename(
  reportType: ReportType,
  organizationName: string
): string {
  const sanitizedOrgName = organizationName.replace(/[^a-zA-Z0-9_-]/g, '_');
  const timestamp = new Date().toISOString().split('T')[0];
  const reportTypeLabel = reportType.replace('-', '_');
  return `${sanitizedOrgName}_${reportTypeLabel}_export_${timestamp}.csv`;
}

/**
 * Get record count for a report type (for preview before export)
 * This queries the database directly to show a count before initiating the export
 */
export async function getReportRecordCount(
  reportType: ReportType,
  organizationId: string,
  filters: ExportFilters,
  accessibleTeamIds?: string[],
): Promise<number> {
  try {
    switch (reportType) {
      case 'equipment': {
        const { count, error } = await buildEquipmentExportCountQuery(organizationId, filters);
        if (error) throw error;
        return count ?? 0;
      }

      case 'work-orders': {
        if (accessibleTeamIds !== undefined && accessibleTeamIds.length === 0) {
          return 0;
        }
        const { count, error } = await buildWorkOrderExportCountQuery(organizationId, {
          status: filters.status,
          teamId: filters.teamId,
          priority: filters.priority,
          dateRange: filters.dateRange,
        }, accessibleTeamIds);
        if (error) throw error;
        return count ?? 0;
      }

      case 'inventory': {
        if (filters.location) {
          const {data,error}=await supabase.rpc('inventory_window', {
            p_org: organizationId, p_filters: {locationContains:filters.location}, p_skip: 0, p_take: 1,
          });
          if (error) throw error;
          if (data && typeof data === 'object' && 'total' in data && typeof data.total === 'number') return data.total;
          throw new Error('Incomplete inventory count');
        }
        const query = supabase
          .from('inventory_items')
          .select('id', { count: 'exact', head: true })
          .eq('organization_id', organizationId);

        const { count, error } = await query;
        if (error) throw error;
        return count ?? 0;
      }

      case 'scans': {
        let query = supabase
          .from('scans')
          .select('id, equipment!inner(organization_id)', { count: 'exact', head: true })
          .eq('equipment.organization_id', organizationId);

        query = applyDateRangeFilter(query, 'scanned_at', filters.dateRange);

        const { count, error } = await query;
        if (error) throw error;
        return count ?? 0;
      }

      case 'operator-check-ins': {
        let query = supabase
          .from('operator_checkin_submissions')
          .select('id', { count: 'exact', head: true })
          .eq('organization_id', organizationId);

        query = applyDateRangeFilter(query, 'submitted_at', filters.dateRange);

        const { count, error } = await query;
        if (error) throw error;
        return count ?? 0;
      }

      case 'quick-forms': {
        let query = supabase
          .from('quick_form_submissions')
          .select('id', { count: 'exact', head: true })
          .eq('organization_id', organizationId);

        query = applyDateRangeFilter(query, 'submitted_at', filters.dateRange);

        const { count, error } = await query;
        if (error) throw error;
        return count ?? 0;
      }

      case 'alternate-groups': {
        const { count, error } = await supabase
          .from('part_alternate_group_members')
          .select('id, part_alternate_groups!inner(organization_id)', { count: 'exact', head: true })
          .eq('part_alternate_groups.organization_id', organizationId);
        if (error) throw error;
        return count ?? 0;
      }

      default:
        return 0;
    }
  } catch (error) {
    logger.error('Failed to get report record count', { error, reportType });
    throw error;
  }
}
