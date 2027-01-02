import { supabase } from '@/integrations/supabase/client';
import { logger } from '@/utils/logger';
import type { Tables } from '@/integrations/supabase/types';
import { AUDIT_EXPORT_MAX_RECORDS, type AuditLogFilters } from '@/types/audit';
import { applyAuditFilters } from '@/services/auditFilters';

const AUDIT_EXPORT_BATCH_SIZE = 5000;

type ExportRow = Omit<Tables<'audit_log'>, 'metadata'> & { metadata?: Record<string, unknown> };

type AuditExportPageConfig = {
  organizationId: string;
  filters?: AuditLogFilters;
  createdAtLte?: string;
  onProgress?: (progress: { current: number; total: number }) => void;
};

export async function fetchAuditLogExportEntries(
  config: AuditExportPageConfig,
): Promise<ExportRow[]> {
  const {
    organizationId,
    filters,
    createdAtLte,
    onProgress,
  } = config;

  let countQuery = supabase
    .from('audit_log')
    .select('*', { count: 'exact', head: true })
    .eq('organization_id', organizationId);

  if (createdAtLte) {
    countQuery = countQuery.lte('created_at', createdAtLte);
  }

  countQuery = applyAuditFilters(countQuery, filters);
  const { count, error: countError } = await countQuery;
  if (countError) throw countError;

  if (count == null) throw new Error('Could not confirm the number of audit entries. Retry the request.');
  if (count > AUDIT_EXPORT_MAX_RECORDS) {
    throw new Error('More than ' + AUDIT_EXPORT_MAX_RECORDS.toLocaleString() + ' entries match. Narrow the date range or add filters.');
  }
  const totalRecords = count;
  onProgress?.({ current: 0, total: totalRecords });

  const allEntries: ExportRow[] = [];
  const exportedIds = new Set<string>();
  const changed = 'The audit log changed during the request. Refresh and try again.';
  let offset = 0;

  while (offset < totalRecords) {
    const pageEnd = Math.min(offset + AUDIT_EXPORT_BATCH_SIZE - 1, totalRecords - 1);
    let pageQuery = supabase
      .from('audit_log')
      .select('id,organization_id,created_at,entity_type,entity_id,entity_name,action,actor_id,actor_name,actor_email,changes,invitation_id:metadata->>invitation_id,role:metadata->>role,status:metadata->>status,note_id:metadata->>note_id,image_id:metadata->>image_id')
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(offset, pageEnd);

    if (createdAtLte) {
      pageQuery = pageQuery.lte('created_at', createdAtLte);
    }

    pageQuery = applyAuditFilters(pageQuery, filters);

    const { data: pageData, error: pageError } = await pageQuery;
    if (pageError) throw pageError;

    const pageEntries = pageData ?? [];
    if (pageEntries.length === 0) {
      throw new Error(changed);
    }

    for (const { invitation_id, role, status, note_id, image_id, ...entry } of pageEntries) {
      if (exportedIds.has(entry.id)) throw new Error(changed);
      exportedIds.add(entry.id);
      allEntries.push({ ...entry, metadata: { invitation_id, role, status, note_id, image_id } });
    }
    offset += pageEntries.length;
    onProgress?.({ current: Math.min(offset, totalRecords), total: totalRecords });
  }

  // A transaction can start before the cutoff and commit after the count.
  // Recheck the same filters before a shifted result can be downloaded.
  if (totalRecords) {
    const final = await countQuery;
    if (final.error) throw final.error;
    if (final.count !== totalRecords) throw new Error(changed);
  }
  return allEntries;
}

export async function logAuditExportNotification(
  organizationId: string,
  exportedCount: number,
): Promise<void> {
  if (exportedCount <= 0) return;

  const { error: notificationError } = await supabase.rpc('log_audit_export_notification', {
    p_organization_id: organizationId,
    p_exported_count: exportedCount,
  });
  if (notificationError) {
    logger.warn('Failed to log audit export notification', notificationError);
    throw new Error('Could not notify the organization about this export. Please try again.');
  }
}
