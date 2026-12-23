import { describe, expect, it, vi } from 'vitest';
import { enableTurnstileAuth } from '@/dev/ci/enable-turnstile-auth.mjs';
import { sha256Hex } from '@/dev/ci/sync-deploy-config.mjs';

const base = {
  SYNC_TARGET: 'preview',
  SUPABASE_PROJECT_REF: 'uzvtxxvgjzstndbyrwxg',
  GITHUB_REF: 'refs/heads/preview',
  SUPABASE_ACCESS_TOKEN: 'access-fixture',
  PUBLIC_SITE_URL: 'https://preview.equipqr.app',
  TURNSTILE_SITEKEY: '0x' + 'A'.repeat(22),
  TURNSTILE_SECRET_KEY: '0x' + 'B'.repeat(33),
};

describe('native Turnstile activation', () => {
  it.each([
    { GITHUB_REF: 'refs/heads/main' }, { SUPABASE_PROJECT_REF: 'ymxkzronkhwxzcdcbnwq' },
    { PUBLIC_SITE_URL: 'https://equipqr.app' }, { TURNSTILE_SECRET_KEY: base.TURNSTILE_SITEKEY },
    { SYNC_TARGET: 'other' }, { SUPABASE_ACCESS_TOKEN: '' },
  ])('refuses a mismatched target or credential before network access', async override => {
    const request = vi.fn();
    await expect(enableTurnstileAuth({ ...base, ...override }, request)).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });

  it('does not activate Auth when the Edge credential is stale', async () => {
    const request = vi.fn().mockResolvedValue(Response.json([{ name: 'TURNSTILE_SECRET_KEY', value: 'stale' }]));
    await expect(enableTurnstileAuth(base, request)).rejects.toThrow('Edge credential');
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([base, {
    ...base, SYNC_TARGET: 'production', SUPABASE_PROJECT_REF: 'ymxkzronkhwxzcdcbnwq',
    GITHUB_REF: 'refs/heads/main', PUBLIC_SITE_URL: 'https://equipqr.app',
  }])('sets only the three CAPTCHA fields and confirms the result', async env => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json([{ name: 'TURNSTILE_SECRET_KEY', digest: sha256Hex(env.TURNSTILE_SECRET_KEY) }]))
      .mockResolvedValueOnce(Response.json({ security_captcha_enabled: false }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json({ security_captcha_enabled: true, security_captcha_provider: 'turnstile' }));
    expect(await enableTurnstileAuth(env, request)).toBe(0);
    const url = 'https://api.supabase.com/v1/projects/' + env.SUPABASE_PROJECT_REF + '/config/auth';
    expect(request).toHaveBeenNthCalledWith(3, url, expect.objectContaining({ method: 'PATCH', redirect: 'error' }));
    expect(JSON.parse(request.mock.calls[2][1].body)).toEqual({
      security_captcha_enabled: true, security_captcha_provider: 'turnstile',
      security_captcha_secret: env.TURNSTILE_SECRET_KEY,
    });
    expect(request).toHaveBeenNthCalledWith(4, url, expect.objectContaining({ method: 'GET' }));
  });
});
