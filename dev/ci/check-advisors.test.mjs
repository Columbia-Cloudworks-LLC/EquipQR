import { describe, expect, it, vi } from 'vitest';
import review from './reviewed-unused-indexes.json' with { type: 'json' };
import { checkAdvisors, countFindings, reviewedUnusedIndexes } from './check-advisors.mjs';

const env = { SUPABASE_PROJECT_REF: 'abcdefghijklmnopqrst', SUPABASE_ACCESS_TOKEN: 'fixture' };

describe('Supabase release reports', () => {
  it('requires two complete reports, including informational findings', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(Response.json({ lints: [] }))
      .mockResolvedValueOnce(Response.json({ lints: [
        { name: 'unused_index', level: 'INFO', count: 69, findings: [{}] },
        { name: 'auth_db_connections_absolute', level: 'INFO' },
      ] }));
    expect(await checkAdvisors({ env, fetchImpl })).toEqual({ security: 0, performance: 70, reviewed: 0 });
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([
      'https://api.supabase.com/v1/projects/abcdefghijklmnopqrst/advisors/security',
      'https://api.supabase.com/v1/projects/abcdefghijklmnopqrst/advisors/performance',
    ]);
  });

  it('requires a real empty array for zero', () => {
    expect(countFindings({ lints: [] })).toBe(0);
    for (const bad of [null, {}, { lints: null }, { lints: [{}] }, { lints: [{ name: 'x', count: 0 }] }]) {
      expect(() => countFindings(bad)).toThrow();
    }
  });

  it('fails closed when one report is unavailable and omits response details', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(Response.json({ lints: [] }))
      .mockResolvedValueOnce(new Response('private upstream detail', { status: 403 }));
    await expect(checkAdvisors({ env, fetchImpl })).rejects.toThrow(/^Cannot read performance report \(HTTP 403\)\.$/);
  });

  it('rejects malformed project references without fetching', async () => {
    const fetchImpl = vi.fn();
    await expect(checkAdvisors({ env: { ...env, SUPABASE_PROJECT_REF: 'invalid' }, fetchImpl })).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('temporary preview index reviews', () => {
  const now = Date.parse('2027-01-03T00:00:00Z');
  const entry = (key) => {
    const [schema, name, index] = key.split('.');
    return {
      detail: 'Index `' + index + '` on table `' + schema + '.' + name + '` has not been used',
      metadata: { type: 'table', schema, name },
    };
  };
  const findings = Object.keys(review.indexes).map(entry);
  const item = { name: 'unused_index', level: 'INFO', ...findings[0] };
  const group = { name: 'unused_index', level: 'INFO', count: findings.length, findings };
  const accepted = (...lints) => reviewedUnusedIndexes({ lints }, review.projectRef, now);

  it('matches all 59 individually named notices in both API shapes', () => {
    expect(findings).toHaveLength(59);
    expect(accepted(group)).toBe(59);
    expect(accepted(...findings.map(f => ({ ...item, ...f })))).toBe(59);
    expect(accepted({ ...item, detail: item.detail.replaceAll('`', '\\`') })).toBe(1);
  });

  it('limits the review to the preview project and UTC window', () => {
    const report = { lints: [group] };
    expect(reviewedUnusedIndexes(report, 'anotherproject', now)).toBe(0);
    expect(reviewedUnusedIndexes(report, review.projectRef, Date.parse(review.reviewedAt) - 1)).toBe(0);
    expect(reviewedUnusedIndexes(report, review.projectRef, Date.parse('2027-01-16T00:00:00Z'))).toBe(0);
    expect(reviewedUnusedIndexes(report, review.projectRef, Number.NaN)).toBe(0);
  });

  it('blocks unknown objects, conflicting metadata, partial reports and higher severities', () => {
    expect(accepted(
      { ...item, ...entry('public.another_table.idx_organizations_provisioned_by') },
      { ...item, ...entry('public.organizations.new_index') },
      { ...item, metadata: { ...item.metadata, schema: 'other' } },
      { ...item, level: 'WARN' }, { ...item, name: 'different' }, { ...item, detail: 'unknown' },
      { ...group, count: 60 }, { ...group, findings: null }, { ...item, count: 2 },
      { ...group, count: 1, findings: [{ ...findings[0], level: 'ERROR' }] },
    )).toBe(0);
    expect(accepted(item, item)).toBe(1);
  });

  it('preserves all raw totals and only credits reviewed performance findings', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(Response.json({ lints: [item] }))
      .mockResolvedValueOnce(Response.json({ lints: [group, { name: 'unexpected', level: 'INFO' }] }));
    expect(await checkAdvisors({ env: { ...env, SUPABASE_PROJECT_REF: review.projectRef }, fetchImpl, now }))
      .toEqual({ security: 1, performance: 60, reviewed: 59 });
  });
});
