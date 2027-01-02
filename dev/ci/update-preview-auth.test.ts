import { describe, expect, it, vi } from 'vitest';
import { updatePreviewAuth } from '@/dev/ci/update-preview-auth.mjs';

const env = {
  GITHUB_REF: 'refs/heads/preview',
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  SYNC_TARGET: 'preview',
  SUPABASE_PROJECT_REF: 'uzvtxxvgjzstndbyrwxg',
  SUPABASE_ACCESS_TOKEN: 'access-fixture',
};
const initial = { mailer_otp_length: 6, db_max_pool_size: 10, db_max_pool_size_unit: 'connections' };
const expected = { mailer_otp_length: 8, db_max_pool_size: 17, db_max_pool_size_unit: 'percent' };
const root = 'https://api.supabase.com/v1/projects/' + env.SUPABASE_PROJECT_REF;

describe('manual preview Auth maintenance', () => {
  it.each([
    { GITHUB_REF: 'refs/heads/main' }, { GITHUB_EVENT_NAME: 'push' }, { SYNC_TARGET: 'production' },
    { SUPABASE_PROJECT_REF: 'another-project' }, { SUPABASE_ACCESS_TOKEN: '' },
  ])('rejects mismatched inputs before network access', async override => {
    const request = vi.fn();
    await expect(updatePreviewAuth({ ...env, ...override }, request)).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });

  it('preserves ten connections and sends only the three reviewed fields', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ ...initial, mfa_phone_otp_length: 6, other: 'private' }))
      .mockResolvedValueOnce(Response.json([{ max_connections: 60 }]))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json(expected));
    expect(await updatePreviewAuth(env, request)).toBe(0);
    expect(request.mock.calls.map(([url, init]) => [url.slice(root.length), init.method, init.redirect])).toEqual([
      ['/config/auth', 'GET', 'error'], ['/database/query', 'POST', 'error'],
      ['/config/auth', 'PATCH', 'error'], ['/config/auth', 'GET', 'error'],
    ]);
    expect(JSON.parse(request.mock.calls[1][1].body).read_only).toBe(true);
    expect(JSON.parse(request.mock.calls[2][1].body)).toEqual(expected);
  });

  it('leaves longer codes and a valid percentage alone', async () => {
    const request = vi.fn().mockResolvedValueOnce(Response.json({ ...expected, mailer_otp_length: 10, db_max_pool_size: 22 }));
    expect(await updatePreviewAuth(env, request)).toBe(0);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('only patches short email codes when the pool is already configured', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ ...expected, mailer_otp_length: 7 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json(expected));
    expect(await updatePreviewAuth(env, request)).toBe(0);
    expect(JSON.parse(request.mock.calls[1][1].body)).toEqual({ mailer_otp_length: 8 });
  });

  it.each([
    { db_max_pool_size: 12 }, { db_max_pool_size_unit: 'unknown' },
    { mailer_otp_length: undefined }, { db_max_pool_size: null },
  ])('refuses to overwrite an unexpected configuration', async override => {
    const request = vi.fn().mockResolvedValueOnce(Response.json({ ...initial, ...override }));
    await expect(updatePreviewAuth(env, request)).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('stops when database capacity changed', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json(initial))
      .mockResolvedValueOnce(Response.json([{ max_connections: 120 }]));
    await expect(updatePreviewAuth(env, request)).rejects.toThrow('capacity');
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('requires readback even after a successful patch', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json(initial))
      .mockResolvedValueOnce(Response.json([{ max_connections: 60 }]))
      .mockResolvedValueOnce(Response.json(expected))
      .mockResolvedValueOnce(Response.json(initial));
    await expect(updatePreviewAuth(env, request)).rejects.toThrow('did not confirm');
  });

  it.each([new Response('private', { status: 400 }), new Response('private')])('redacts errors', async response => {
    const request = vi.fn().mockResolvedValueOnce(response);
    await expect(updatePreviewAuth(env, request)).rejects.toThrow(/HTTP 400\.$|^Unreadable Supabase response\.$/);
  });
});
