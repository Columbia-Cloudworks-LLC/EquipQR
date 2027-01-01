import { describe, expect, it, vi } from 'vitest';
import { checkAdvisors, countFindings } from './check-advisors.mjs';

const env = { SUPABASE_PROJECT_REF: 'abcdefghijklmnopqrst', SUPABASE_ACCESS_TOKEN: 'fixture' };

describe('Supabase release reports', () => {
  it('requires two complete reports, including informational findings', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(Response.json({ lints: [] }))
      .mockResolvedValueOnce(Response.json({ lints: [
        { name: 'unused_index', level: 'INFO', count: 69, findings: [{}] },
        { name: 'auth_db_connections_absolute', level: 'INFO' },
      ] }));
    expect(await checkAdvisors({ env, fetchImpl })).toEqual({ security: 0, performance: 70 });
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
