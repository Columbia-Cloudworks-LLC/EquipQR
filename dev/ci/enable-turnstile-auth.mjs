// Separate manual step after verifying the live app. The build must support
// native Turnstile before Supabase can require it for all password flows.
import { runAsCliEntry } from '../lib/scriptRuntime.mjs';
import { sha256Hex, validateTurnstileConfig } from './sync-deploy-config.mjs';

const environments = {
  production: { ref: 'ymxkzronkhwxzcdcbnwq', branch: 'main' },
  preview: { ref: 'uzvtxxvgjzstndbyrwxg', branch: 'preview' },
};

export async function enableTurnstileAuth(env = process.env, request = fetch) {
  const target = env.SYNC_TARGET;
  const expected = environments[target];
  if (!Object.hasOwn(environments, target) || env.GITHUB_REF !== 'refs/heads/' + expected.branch ||
      env.SUPABASE_PROJECT_REF !== expected.ref || !env.SUPABASE_ACCESS_TOKEN) {
    throw new Error('Auth activation requires the matching branch, project and environment.');
  }
  const secret = env.TURNSTILE_SECRET_KEY;
  validateTurnstileConfig(target, env.TURNSTILE_SITEKEY, env, {});
  const api = async (path, body) => {
    const response = await request('https://api.supabase.com/v1/projects/' + expected.ref + path, {
      method: body ? 'PATCH' : 'GET',
      headers: { Authorization: 'Bearer ' + env.SUPABASE_ACCESS_TOKEN, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(20000),
      redirect: 'error',
    });
    if (!response.ok) throw new Error(`Auth activation failed with HTTP ${response.status}.`);
    if (!body) return response.json();
  };

  const deployed = (await api('/secrets')).find(row => row.name === 'TURNSTILE_SECRET_KEY');
  if ((deployed?.digest ?? deployed?.value)?.toLowerCase().replace(/^sha256:/, '') !== sha256Hex(secret)) {
    throw new Error('Sync the verified Edge credential before enabling Auth.');
  }
  const settings = await api('/config/auth');
  if (settings.security_captcha_enabled && settings.security_captcha_provider !== 'turnstile') {
    throw new Error('Another CAPTCHA provider is active. Review the Auth configuration.');
  }

  await api('/config/auth', {
    security_captcha_provider: 'turnstile',
    security_captcha_secret: secret,
    security_captcha_enabled: true,
  });
  const current = await api('/config/auth');
  if (current.security_captcha_enabled !== true || current.security_captcha_provider !== 'turnstile') {
    throw new Error('Supabase did not confirm Turnstile activation.');
  }
  console.log(`Native Turnstile is enabled for ${target} Auth.`);
  return 0;
}

runAsCliEntry(import.meta.url, () => enableTurnstileAuth(), 'enable-turnstile-auth');
