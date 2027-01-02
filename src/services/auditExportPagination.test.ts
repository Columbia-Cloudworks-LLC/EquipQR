import { expect, it, vi } from 'vitest';
import { auditService } from './auditService';
import { fetchAuditLogExportEntries } from './auditExportPagination';

const query = vi.hoisted(() => ({
  select: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  order: vi.fn().mockReturnThis(),
  range: vi.fn().mockReturnThis(),
  count: 0 as number | null,
  abortSignal: vi.fn().mockReturnThis(),
  gte: vi.fn().mockReturnThis(),
  lt: vi.fn().mockReturnThis(),
  data: [] as { id?: string; created_at: string; action: string }[],
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: () => query } }));

it('never reports incomplete audit exports as complete', async () => {
  const request = { organizationId: 'org' };
  query.count = 10001;
  await expect(fetchAuditLogExportEntries(request)).rejects.toThrow(/narrow/i);
  expect(query.range).not.toHaveBeenCalled();
  query.count = 1;
  await expect(fetchAuditLogExportEntries(request)).rejects.toThrow(/refresh/i);
  query.count = 0;
  await expect(fetchAuditLogExportEntries(request)).resolves.toEqual([]);
});

it('rejects duplicate offsets and late commits before completing a download', async () => {
  const row = { id: 'entry', created_at: '2026-04-10T10:00:00Z', action: 'UPDATE' };
  const request = { organizationId: 'org' };
  query.count = 2;
  query.range.mockReturnValueOnce({ data: [row] }).mockReturnValueOnce({ data: [row] });
  await expect(fetchAuditLogExportEntries(request)).rejects.toThrow(/changed during/i);
  query.range.mockImplementationOnce(() => {
    query.count = 3;
    return { data: [row, { ...row, id: 'second' }] };
  });
  await expect(fetchAuditLogExportEntries(request)).rejects.toThrow(/changed during/i);
  query.count = 2;
  query.range.mockReturnValueOnce({ data: [row] }).mockReturnValueOnce({ data: [{ ...row, id: 'second' }] });
  await expect(fetchAuditLogExportEntries(request)).resolves.toHaveLength(2);
});

it('does not invent zero totals for a missing event count', async () => {
  query.count = null;
  query.data = [{ action: 'UPDATE', created_at: '2026-04-10T10:00:00Z' }];
  const response = await auditService.getOrganizationAuditLog('org');
  expect(response.success).toBe(false);
  expect(response.error).toContain('Missing audit event count');
});

it('aggregates the entire record timeline beyond the export limit', async () => {
  query.range.mockClear().mockImplementation((start: number) => {
    query.data = Array.from({ length: Math.min(1000, 10001 - start) }, () => ({
      created_at: '2026-04-10T10:15:00.000Z', action: 'UPDATE',
    }));
    return query;
  });
  query.count = 10001;
  const result = await auditService.getAuditTimeline('org', {
    bucket: 'hour', filters: { entityId: 'linked' },
    dateFrom: '2026-04-10T00:00:00.000Z', dateTo: '2026-04-11T00:00:00.000Z',
  });
  expect(result.data).toEqual([{ bucket: '2026-04-10T10:00:00.000Z', action: 'UPDATE', count: 10001 }]);
  expect(query.range).toHaveBeenCalledTimes(11);
});

it('stops paging once a newer search supersedes record history', async () => {
  const controller = new AbortController();
  query.range.mockClear().mockImplementation(() => {
    controller.abort();
    query.data = [{ created_at: '2026-04-10T10:15:00.000Z', action: 'UPDATE' }];
    return query;
  });
  query.count = 10001;
  await expect(auditService.getAuditTimeline('org', {
    bucket: 'hour', filters: { entityId: 'linked' },
    dateFrom: '2026-04-10T00:00:00.000Z', dateTo: '2026-04-11T00:00:00.000Z',
  }, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  expect(query.range).toHaveBeenCalledTimes(1);
});
