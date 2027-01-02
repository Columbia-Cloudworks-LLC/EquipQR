// Manual, preview-only maintenance. Never copy the Auth config (which includes
// credentials) into a request, diagnostic, workflow output or artifact.
import { runAsCliEntry } from '../lib/scriptRuntime.mjs';

const preview = 'uzvtxxvgjzstndbyrwxg';
const auth = '/config/auth';

export async function updatePreviewAuth(env = process.env, request = fetch) {
  if (env.GITHUB_REF !== 'refs/heads/preview' || env.GITHUB_EVENT_NAME !== 'workflow_dispatch'
      || env.SYNC_TARGET !== 'preview' || env.SUPABASE_PROJECT_REF !== preview || !env.SUPABASE_ACCESS_TOKEN) {
    throw new Error('Expected a manual run on the preview branch, environment and project.');
  }

  async function api(path, method = 'GET', body) {
    const response = await request('https://api.supabase.com/v1/projects/' + preview + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: { Authorization: 'Bearer ' + env.SUPABASE_ACCESS_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`Preview Auth maintenance failed with HTTP ${response.status}.`);
    if (method !== 'PATCH') {
      return response.json().catch(() => { throw new Error('Unreadable Supabase response.'); });
    }
  }

  const current = await api(auth);
  const { mailer_otp_length: digits, db_max_pool_size: size, db_max_pool_size_unit: unit } = current;
  if (!Number.isInteger(digits) || digits < 6 || !Number.isInteger(size) || size < 1 || size > 100) {
    throw new Error('Review unexpected preview email or pool settings before continuing.');
  }

  const changes = {};
  if (digits < 8) changes.mailer_otp_length = 8;
  if (unit !== 'percent') {
    // Convert the reviewed 10-connection allocation on a 60-connection instance.
    // Round up to preserve capacity. Stop if either baseline has changed.
    if (unit !== 'connections' || size !== 10) throw new Error('Preview Auth allocation has changed.');
    const rows = await api('/database/query', 'POST', {
      query: "select current_setting('max_connections')::int as max_connections",
      read_only: true,
    });
    if (rows?.[0]?.max_connections !== 60) throw new Error('Review preview database capacity.');
    changes.db_max_pool_size_unit = 'percent';
    changes.db_max_pool_size = Math.ceil(100 * size / rows[0].max_connections);
  }

  if (Object.keys(changes).length) {
    await api(auth, 'PATCH', changes);
    const saved = await api(auth);
    if (saved?.mailer_otp_length !== Math.max(digits, 8) || saved?.db_max_pool_size_unit !== 'percent'
        || saved?.db_max_pool_size !== (changes.db_max_pool_size ?? size)) {
      throw new Error('Supabase did not confirm the expected preview Auth settings.');
    }
  }
  console.log('Confirmed preview email code length and percentage-based Auth pool.');
  return 0;
}

runAsCliEntry(import.meta.url, () => updatePreviewAuth(), 'update-preview-auth');
