#!/usr/bin/env node
/**
 * Sync deployment configuration from a GitHub Environment to Vercel and Supabase.
 *
 * GitHub Environments (`preview`, `production`) are the only source of truth:
 * public values are environment variables, secrets are environment secrets.
 * This script is the only writer of Vercel env vars and Supabase Edge secrets.
 *
 * - Vercel: `VITE_<NAME>` for every NAME in VERCEL_PUBLIC_KEYS that GitHub defines
 *   as an environment **variable**. Secrets are never read for Vercel, because
 *   VITE_ values ship in the browser bundle. Both targets require a live Turnstile
 *   site key. Other keys missing in GitHub are skipped,
 *   never deleted. For preview, an existing override scoped to the `preview` git
 *   branch is kept equal to the same GitHub value.
 * - Supabase: every NAME in EDGE_REQUIRED_KEYS / EDGE_OPTIONAL_KEYS. Production
 *   always; preview only when the preview environment sets the variable
 *   SYNC_PREVIEW_EDGE=true (persistent preview branch) and its
 *   SUPABASE_PROJECT_REF is not the production project.
 *   IMMUTABLE_EDGE_KEYS must pass the Edge runtime entropy rules and are never
 *   overwritten once set; rotating them needs a re-encryption plan, so a
 *   mismatch fails the run before any write.
 *
 * Nothing is written until every check passes. Output lists names and statuses only.
 *
 * Env:
 *   SYNC_TARGET            preview | production (required)
 *   SYNC_MODE              check | apply (default check; check exits 1 on drift)
 *   SYNC_VARS_JSON         ${{ toJSON(vars) }} (variables are not secret)
 *   SYNC_SECRET_<NAME>     one env var per GitHub secret the sync manages, e.g.
 *                          SYNC_SECRET_RESEND_API_KEY: ${{ secrets.RESEND_API_KEY }}.
 *                          Workflows list each secret explicitly; never pass
 *                          toJSON(secrets), which hands the step every secret.
 *   VERCEL_TOKEN           required
 *   VERCEL_TEAM_ID / VERCEL_PROJECT_ID  optional overrides
 *   SUPABASE_ACCESS_TOKEN  required when Edge secrets are synced
 *   SUPABASE_PROJECT_REF   default from SYNC_VARS_JSON.SUPABASE_PROJECT_REF
 *   SYNC_REDEPLOY_BRANCH   preview: git branch whose Vercel overrides are managed and
 *                          whose newest deployment is redeployed after changes
 *                          production: main, with GITHUB_SHA for the source build
 */

import { createHash } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { waitForReadyDeployment } from '../release/wait-for-vercel-deployment.mjs';
import { reportPreviewFunctions } from './preview-function-inventory.mjs';
import { runAsCliEntry } from '../lib/scriptRuntime.mjs';

const DEFAULT_TEAM = 'team_78VeGDURoofThjZNJOKEBpP5';
const DEFAULT_PROJECT = 'prj_P9hRun4B2OdGy8ACCnb0f7jNG6UA';
const VERCEL_API = 'https://api.vercel.com';
const SUPABASE_API = 'https://api.supabase.com';
const PRODUCTION_PROJECT_REF = 'ymxkzronkhwxzcdcbnwq';

/** Browser-visible values. Vercel key is `VITE_` + name. */
export const VERCEL_PUBLIC_KEYS = [
  'SUPABASE_URL',
  'SUPABASE_ANON_KEY',
  'TURNSTILE_SITEKEY',
  'INTUIT_CLIENT_ID',
  'GOOGLE_WORKSPACE_CLIENT_ID',
  'GOOGLE_PICKER_API_KEY',
  'GOOGLE_PICKER_APP_ID',
  'GW_OAUTH_REDIRECT_BASE_URL',
  'QB_OAUTH_REDIRECT_BASE_URL',
  'CLARITY_PROJECT_ID',
  'GA_MEASUREMENT_ID',
  'GBP_REVIEW_URL',
  'DOCUMENTATION_URL',
  'ENABLE_MFA',
  'ENABLE_OFFLINE_QUEUE',
  'PREVIEW_QUICK_LOGIN',
];

export const EDGE_REQUIRED_KEYS = [
  'RESEND_API_KEY',
  'TURNSTILE_SECRET_KEY',
  'TOKEN_ENCRYPTION_KEY',
  'KDF_SALT',
  'INTUIT_CLIENT_ID',
  'INTUIT_CLIENT_SECRET',
  'GOOGLE_WORKSPACE_CLIENT_ID',
  'GOOGLE_WORKSPACE_CLIENT_SECRET',
  'GOOGLE_MAPS_SERVER_KEY',
  'GOOGLE_MAPS_BROWSER_KEY',
  'GOOGLE_MAPS_MAP_ID',
  'VAPID_PUBLIC_KEY',
  'VAPID_PRIVATE_KEY',
  'VAPID_SUBJECT',
  'PUBLIC_SITE_URL',
];

// A preview job must never keep a production heartbeat alive.
export const PRODUCTION_HEARTBEATS = [
  'BETTER_STACK_QUEUE_HEARTBEAT_URL',
  'BETTER_STACK_QUICKBOOKS_HEARTBEAT_URL',
  'BETTER_STACK_INVOICE_SYNC_HEARTBEAT_URL',
];

export const EDGE_OPTIONAL_KEYS = [
  ...PRODUCTION_HEARTBEATS,
  'GITHUB_PAT',
  'GITHUB_WEBHOOK_SECRET',
  'DFY_OPERATOR_USER_IDS',
  'PRODUCTION_URL',
  'GW_OAUTH_REDIRECT_BASE_URL',
  'QB_OAUTH_REDIRECT_BASE_URL',
];

/**
 * Access-granting keys: when GitHub no longer defines one, it is deleted from
 * Supabase instead of being left in place. An emptied operator allowlist must
 * revoke access, not keep the previous operators. Absent on both sides is a
 * no-op, so first-time setup never requires the key.
 */
export const CLEAR_WHEN_UNSET_EDGE_KEYS = ['DFY_OPERATOR_USER_IDS'];

/** Encrypt stored integration tokens; changing them strands existing ciphertext. */
export const IMMUTABLE_EDGE_KEYS = ['TOKEN_ENCRYPTION_KEY', 'KDF_SALT'];

const PLACEHOLDER = /^\s*$|^(test|placeholder|todo|tbd|changeme|replace-me|dummy|none|null)$/i;

/**
 * Mirrors getTokenEncryptionKey() / hasLowEntropy() in
 * supabase/functions/_shared/crypto.ts, so the sync never writes a key the Edge
 * runtime would reject and then refuse to replace it.
 */
const MIN_KEY_LENGTH = 32;
const MIN_UNIQUE_CHAR_RATIO = 0.3;
const WEAK_KEY_PATTERNS = ['abcdefghijklmnopqrstuvwxyz', '0123456789', 'qwertyuiop', 'password', 'secret'];

export function isWeakKey(value) {
  if (value.length < MIN_KEY_LENGTH) return true;
  if (new Set(value).size / value.length < MIN_UNIQUE_CHAR_RATIO) return true;
  const lower = value.toLowerCase();
  return WEAK_KEY_PATTERNS.some((pattern) => lower.includes(pattern));
}

function parseJsonObject(raw, label) {
  if (!raw) return {};
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`${label} is not valid JSON.`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${label} must be a JSON object.`);
  }
  return parsed;
}

/** Variable wins over secret; empty strings count as unset. */
export function resolveGithubValue(name, vars, secrets) {
  for (const source of [vars, secrets]) {
    const value = source[name];
    if (typeof value === 'string' && value.trim() !== '') return value;
  }
  return undefined;
}

/** Prefix for the per-secret env vars a workflow passes explicitly. */
export const SECRET_ENV_PREFIX = 'SYNC_SECRET_';

/**
 * Managed Edge keys stored as GitHub **secrets** (the rest are variables). Every
 * workflow step that runs this script passes exactly these as SYNC_SECRET_<NAME>;
 * sync-deploy-config.test.ts enforces that.
 */
export const GITHUB_SECRET_EDGE_KEYS = [
  ...PRODUCTION_HEARTBEATS,
  'RESEND_API_KEY',
  'TURNSTILE_SECRET_KEY',
  'TOKEN_ENCRYPTION_KEY',
  'KDF_SALT',
  'INTUIT_CLIENT_SECRET',
  'GOOGLE_WORKSPACE_CLIENT_SECRET',
  'GOOGLE_MAPS_SERVER_KEY',
  'GOOGLE_MAPS_BROWSER_KEY',
  'VAPID_PRIVATE_KEY',
  'GITHUB_PAT',
  'GITHUB_WEBHOOK_SECRET',
  'DFY_OPERATOR_USER_IDS',
];

/** Collect the managed Edge secrets from SYNC_SECRET_<NAME> env vars. */
export function readSecretEnv(env) {
  const secrets = {};
  for (const name of [...EDGE_REQUIRED_KEYS, ...EDGE_OPTIONAL_KEYS]) {
    const value = env[`${SECRET_ENV_PREFIX}${name}`];
    if (typeof value === 'string' && value !== '') secrets[name] = value;
  }
  return secrets;
}

/** Browser-visible values come from variables only, never secrets. */
function resolvePublicValue(name, vars) {
  return resolveGithubValue(name, vars, {});
}

export function sha256Hex(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function normalizeDigest(remote) {
  return String(remote ?? '').toLowerCase().replace(/^sha256:/, '');
}

/**
 * Decide Vercel changes for one target.
 * @param {object} p
 * @param {Record<string,string>} p.desired  VITE_ key -> value
 * @param {Array<{id:string,key:string,type?:string,target:string[],gitBranch?:string|null,value?:string|null}>} p.remote
 *   Remote env records (value present when readable).
 * @param {string} p.target  preview | production
 * @param {string} [p.branch]  preview: git branch whose scoped overrides are managed too
 */
export function planVercel({ desired, remote, target, branch = '' }) {
  const actions = [];
  const report = [];
  const shared = remote.filter((env) => !env.gitBranch && (env.target || []).includes(target));

  for (const [key, value] of Object.entries(desired)) {
    const current = shared.find((env) => env.key === key);
    if (!current) {
      actions.push({ type: 'create', key, value, target });
      report.push({ key, status: 'MISSING' });
      continue;
    }
    // Vercel masks write-only values. A placeholder cannot establish drift or a match.
    // Reapply these from GitHub on production releases without changing their visibility.
    if (target === 'production' && current.type === 'sensitive' && current.target.length === 1) {
      actions.push({ type: 'update', key, id: current.id, value });
      report.push({ key, status: 'WRITE_ONLY' });
      continue;
    }
    if (typeof current.value === 'string' && current.value === value) {
      report.push({ key, status: 'MATCH' });
      continue;
    }
    const status = typeof current.value === 'string' ? 'DRIFT' : 'UNVERIFIABLE';
    const otherTargets = (current.target || []).filter((t) => t !== target);
    if (otherTargets.length > 0) {
      // Record is shared with another target — split it so this sync never
      // changes the other environment's value.
      actions.push({ type: 'retarget', key, id: current.id, target: otherTargets });
      actions.push({ type: 'create', key, value, target });
    } else {
      actions.push({ type: 'update', key, id: current.id, value });
    }
    report.push({ key, status });
  }

  // An override scoped to the managed branch wins over the shared Preview value
  // for that branch's deployments, so keep it equal to the GitHub value.
  if (branch) {
    for (const [key, value] of Object.entries(desired)) {
      const override = remote.find(
        (env) => env.key === key && env.gitBranch === branch && (env.target || []).includes(target),
      );
      if (!override) continue;
      const label = `${key}@${branch}`;
      if (typeof override.value === 'string' && override.value === value) {
        report.push({ key: label, status: 'MATCH' });
        continue;
      }
      actions.push({ type: 'update', key: label, id: override.id, value });
      report.push({ key: label, status: typeof override.value === 'string' ? 'DRIFT' : 'UNVERIFIABLE' });
    }
  }

  const managed = new Set(Object.keys(desired));
  const unmanaged = [
    ...new Set(shared.filter((env) => !managed.has(env.key)).map((env) => env.key)),
  ].sort();
  const branchOverrides = [
    ...new Set(
      remote
        .filter(
          (env) =>
            env.gitBranch &&
            env.gitBranch !== branch &&
            managed.has(env.key) &&
            (env.target || []).includes(target),
        )
        .map((env) => `${env.key}@${env.gitBranch}`),
    ),
  ].sort();

  return { actions, report, unmanaged, branchOverrides };
}

/**
 * Decide Supabase Edge secret changes.
 * @param {object} p
 * @param {Record<string,string>} p.desired  name -> value
 * @param {Array<{name:string,value?:string,digest?:string}>} p.remote  digests from the API
 */
export function planEdge({ desired, remote }) {
  const errors = [];
  const report = [];
  const writes = [];
  const deletes = [];
  for (const name of CLEAR_WHEN_UNSET_EDGE_KEYS) {
    if (desired[name] === undefined && remote.some((secret) => secret.name === name)) {
      deletes.push(name);
      report.push({ key: name, status: 'REMOVE' });
    }
  }
  for (const [name, value] of Object.entries(desired)) {
    if (PLACEHOLDER.test(value)) {
      errors.push(`${name} looks like a placeholder.`);
      continue;
    }
    if (IMMUTABLE_EDGE_KEYS.includes(name) && isWeakKey(value)) {
      errors.push(
        `${name} is too weak for the Edge runtime (needs 32+ characters, varied characters, no common patterns). ` +
          'Generate one with: openssl rand -base64 32',
      );
      continue;
    }
    const current = remote.find((secret) => secret.name === name);
    const remoteDigest = current ? normalizeDigest(current.digest ?? current.value) : '';
    if (current && remoteDigest === sha256Hex(value)) {
      report.push({ key: name, status: 'MATCH' });
      continue;
    }
    if (current && IMMUTABLE_EDGE_KEYS.includes(name)) {
      errors.push(
        `${name} differs from the live Supabase value and is never overwritten automatically. ` +
          'Make the GitHub secret match production, or plan a re-encryption before rotating it.',
      );
      continue;
    }
    writes.push({ name, value });
    report.push({ key: name, status: current ? 'DRIFT' : 'MISSING' });
  }
  return { errors, report, writes, deletes };
}

/** Whether this run also syncs Supabase Edge secrets. */
export function shouldSyncEdge(target, vars) {
  return target === 'production' || (target === 'preview' && vars.SYNC_PREVIEW_EDGE === 'true');
}

// Match the sender's accepted URL shape without making a request. A job must
// never keep the other timer alive, even when both secret names are present.
function heartbeatProblems(edge) {
  const problems = [];
  const seen = new Set();
  for (const name of PRODUCTION_HEARTBEATS) {
    const url = edge[name]?.trim();
    if (!url) problems.push(`Missing production heartbeat secret ${name}.`);
    else if (!/^https:\/\/incidents\.betterstack\.com\/api\/v1\/heartbeat\/[A-Za-z0-9_-]+$/.test(url)) {
      problems.push(`Invalid production heartbeat secret ${name}.`);
    } else if (seen.has(url)) {
      problems.push(`Use a distinct job destination for ${name}.`);
    } else seen.add(url);
  }
  return problems;
}

export function collectDesired({ vars, secrets, target }) {
  const vercel = {};
  const skippedVercel = [];
  for (const name of VERCEL_PUBLIC_KEYS) {
    const value = resolvePublicValue(name, vars);
    if (value === undefined) skippedVercel.push(name);
    else vercel[`VITE_${name}`] = value;
  }

  const edge = {};
  const missingEdge = [];
  if (shouldSyncEdge(target, vars)) {
    for (const name of [...EDGE_REQUIRED_KEYS, ...EDGE_OPTIONAL_KEYS]) {
      const heartbeat = PRODUCTION_HEARTBEATS.includes(name);
      if (heartbeat && target !== 'production') continue;
      const value = resolveGithubValue(name, heartbeat ? {} : vars, secrets);
      if (value !== undefined) edge[name] = value;
      else if (EDGE_REQUIRED_KEYS.includes(name)) missingEdge.push(name);
    }
  }
  return { vercel, skippedVercel, edge, missingEdge };
}

async function http(fetchImpl, url, { method = 'GET', token, body } = {}) {
  const res = await fetchImpl(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    // Response bodies can echo request fields; report status only.
    throw new Error(`${method} ${new URL(url).pathname} failed with HTTP ${res.status}.`);
  }
  return text ? JSON.parse(text) : null;
}

function vercelUrl(path, teamId, params = {}) {
  const u = new URL(path, VERCEL_API);
  u.searchParams.set('teamId', teamId);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.toString();
}

async function readVercelEnv({ fetchImpl, token, teamId, projectId, target }) {
  const list = await http(fetchImpl, vercelUrl(`/v10/projects/${projectId}/env`, teamId), { token });
  const envs = Array.isArray(list?.envs) ? list.envs : [];
  const relevant = envs.filter((env) => (env.target || []).includes(target));
  // The list endpoint does not return decrypted values; read each relevant record.
  for (const env of relevant) {
    if (env.type === 'sensitive') continue;
    const detail = await http(
      fetchImpl,
      vercelUrl(`/v1/projects/${projectId}/env/${env.id}`, teamId),
      { token },
    );
    if (typeof detail?.value === 'string') env.value = detail.value;
  }
  return relevant;
}

async function applyVercel({ fetchImpl, token, teamId, projectId, actions }) {
  for (const action of actions) {
    if (action.type === 'create') {
      await http(fetchImpl, vercelUrl(`/v10/projects/${projectId}/env`, teamId), {
        method: 'POST',
        token,
        body: { key: action.key, value: action.value, type: 'encrypted', target: [action.target] },
      });
    } else if (action.type === 'update') {
      await http(fetchImpl, vercelUrl(`/v9/projects/${projectId}/env/${action.id}`, teamId), {
        method: 'PATCH',
        token,
        body: { value: action.value },
      });
    } else if (action.type === 'retarget') {
      await http(fetchImpl, vercelUrl(`/v9/projects/${projectId}/env/${action.id}`, teamId), {
        method: 'PATCH',
        token,
        body: { target: action.target },
      });
    }
  }
}

async function stageProduction({ fetchImpl, token, teamId, projectId, source, output }) {
  // The source may be a Git build with target=null. Stage with production settings,
  // keeping the live domains on the current release until the explicit promote step.
  const created = await http(fetchImpl, vercelUrl('/v13/deployments', teamId), {
    method: 'POST',
    token,
    body: {
      name: source.name,
      project: projectId,
      deploymentId: source.uid || source.id,
      target: 'production',
      autoAssignCustomDomains: false,
    },
  });
  const id = created?.id || created?.uid;
  if (typeof id !== 'string' || !/^dpl_[A-Za-z0-9_-]+$/.test(id) || id === (source.uid || source.id)) {
    throw new Error('Vercel did not return a valid new production deployment ID.');
  }
  if (output) appendFileSync(output, `deployment_id=${id}\n`);
  process.stdout.write(`Staged production build ${id}. Promotion requires this build to be READY.\n`);
}

async function redeployPreview({ fetchImpl, token, teamId, projectId, branch, sha = '' }) {
  const list = await http(
    fetchImpl,
    vercelUrl('/v6/deployments', teamId, {
      projectId,
      limit: '20',
      target: 'preview',
      ...(sha ? { sha } : {}),
    }),
    { token },
  );
  const latest = (list?.deployments || [])
    .filter((d) => {
      const ref = d.meta?.githubCommitRef || '';
      if (ref !== branch && ref !== `refs/heads/${branch}`) return false;
      if (sha && d.meta?.githubCommitSha && d.meta.githubCommitSha !== sha) return false;
      return true;
    })
    .sort((a, b) => (b.createdAt || b.created || 0) - (a.createdAt || a.created || 0))[0];
  if (!latest) return null;
  const created = await http(fetchImpl, vercelUrl('/v13/deployments', teamId), {
    method: 'POST',
    token,
    body: { name: latest.name, deploymentId: latest.uid },
  });
  return created?.url || created?.id || created?.uid || 'requested';
}

const OPERATOR_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function parseOperatorUserIds(raw) {
  if (!raw || typeof raw !== 'string') return [];
  const ids = new Set();
  for (const part of raw.split(',')) {
    const id = part.trim().toLowerCase();
    if (OPERATOR_UUID_RE.test(id)) ids.add(id);
  }
  return [...ids];
}

export function buildReconcileOperatorsQuery(raw) {
  const ids = parseOperatorUserIds(raw);
  const arrayExpr =
    ids.length === 0 ? 'ARRAY[]::uuid[]' : `ARRAY[${ids.map((id) => `'${id}'::uuid`).join(', ')}]`;
  return `SELECT public.reconcile_support_operators(${arrayExpr});`;
}

function printReport(title, rows) {
  if (rows.length === 0) return;
  process.stdout.write(`${title}\n`);
  for (const { key, status } of rows) process.stdout.write(`  ${key}: ${status}\n`);
}

export function validateTurnstileConfig(target, sitekey, edge, vars) {
  if (typeof sitekey !== 'string' || !/^0x[\w-]{22}$/.test(sitekey)) {
    throw new Error(`Set TURNSTILE_SITEKEY to the live public site key in the ${target} environment.`);
  }
  if (!edge) return;
  const secret = edge.TURNSTILE_SECRET_KEY;
  if (typeof secret !== 'string' || secret === vars.TURNSTILE_SECRET_KEY || !/^0x[\w-]{33}$/.test(secret)) {
    throw new Error(`Set TURNSTILE_SECRET_KEY to the private Turnstile secret in ${target} environment secrets.`);
  }
  const expected = target === 'production' ? 'https://equipqr.app' : 'https://preview.equipqr.app';
  if (edge.PUBLIC_SITE_URL !== expected) throw new Error(`Verify PUBLIC_SITE_URL for ${target}.`);
}

export async function run({ env = process.env, fetchImpl = fetch } = {}) {
  const target = env.SYNC_TARGET;
  const mode = env.SYNC_MODE || 'check';
  if (target !== 'preview' && target !== 'production') {
    throw new Error('SYNC_TARGET must be preview or production.');
  }
  if (mode !== 'check' && mode !== 'apply') throw new Error('SYNC_MODE must be check or apply.');

  const vars = parseJsonObject(env.SYNC_VARS_JSON, 'SYNC_VARS_JSON');
  const secrets = readSecretEnv(env);
  const vercelToken = env.VERCEL_TOKEN || '';
  if (!vercelToken) throw new Error('VERCEL_TOKEN is required.');
  const teamId = env.VERCEL_TEAM_ID || DEFAULT_TEAM;
  const projectId = env.VERCEL_PROJECT_ID || DEFAULT_PROJECT;

  const { vercel, skippedVercel, edge, missingEdge } = collectDesired({ vars, secrets, target });
  // Hosted widgets use live keys. Reject the test credentials and the common
  // public/private mix-up before reading or changing any deployment settings.
  validateTurnstileConfig(target, vercel.VITE_TURNSTILE_SITEKEY, shouldSyncEdge(target, vars) ? edge : null, vars);
  const errors = missingEdge.map((name) => `Required ${target} secret ${name} is not set in GitHub.`);

  // Plan everything before writing anything.
  const branch = env.SYNC_REDEPLOY_BRANCH || '';
  const sha = env.GITHUB_SHA || env.VERCEL_COMMIT_SHA || '';
  const remoteVercel = await readVercelEnv({ fetchImpl, token: vercelToken, teamId, projectId, target });
  const vercelPlan = planVercel({ desired: vercel, remote: remoteVercel, target, branch });

  let edgePlan = { errors: [], report: [], writes: [], deletes: [] };
  let supabaseToken = '';
  let projectRef = '';
  if (shouldSyncEdge(target, vars)) {
    supabaseToken = env.SUPABASE_ACCESS_TOKEN || '';
    projectRef = env.SUPABASE_PROJECT_REF || resolveGithubValue('SUPABASE_PROJECT_REF', vars, secrets) || '';
    if (!supabaseToken) errors.push(`SUPABASE_ACCESS_TOKEN is required to sync ${target} Edge secrets.`);
    if ( !projectRef) errors.push(`SUPABASE_PROJECT_REF is required to sync ${target} Edge secrets.`);
    if (target === 'preview' && projectRef === PRODUCTION_PROJECT_REF) {
      errors.push('Preview Edge sync refuses the production Supabase project.');
    }
    if (supabaseToken && projectRef && errors.length === 0) {
      const remoteSecrets = await http(
        fetchImpl,
        `${SUPABASE_API}/v1/projects/${projectRef}/secrets`,
        { token: supabaseToken },
      );
      edgePlan = planEdge({ desired: edge, remote: Array.isArray(remoteSecrets) ? remoteSecrets : [] });
      errors.push(...edgePlan.errors);
      if (target === 'preview') {
        await reportPreviewFunctions({ projectRef, token: supabaseToken, fetchImpl });
      }
    }
  }

  // A dry run must flag missing monitoring. Keep optional pings from
  // interrupting an actual rollout after database migrations have run.
  if (target === 'production') {
    const problems = heartbeatProblems(edge);
    if (mode === 'check') errors.push(...problems);
    else for (const problem of problems) {
      process.stderr.write(`::warning title=Production monitoring::${problem}\n`);
    }
  }

  process.stdout.write(`Deployment configuration (${target}, ${mode})\n`);
  printReport('Vercel', vercelPlan.report);
  if (skippedVercel.length > 0) {
    process.stdout.write(`  Not defined in GitHub (left untouched): ${skippedVercel.map((k) => `VITE_${k}`).join(', ')}\n`);
  }
  if (vercelPlan.unmanaged.length > 0) {
    process.stdout.write(`  In Vercel but not managed from GitHub: ${vercelPlan.unmanaged.join(', ')}\n`);
  }
  if (vercelPlan.branchOverrides.length > 0) {
    process.stdout.write(`  Branch-specific overrides (not synced): ${vercelPlan.branchOverrides.join(', ')}\n`);
  }
  printReport(`Supabase Edge secrets (${projectRef || 'n/a'})`, edgePlan.report);

  if (errors.length > 0) {
    for (const error of errors) process.stderr.write(`::error title=sync-deploy-config::${error}\n`);
    return 1;
  }

  if (mode === 'check') {
    const writeOnly = vercelPlan.report.some((r) => r.status === 'WRITE_ONLY');
    const drift = vercelPlan.report.some((r) => !['MATCH', 'WRITE_ONLY'].includes(r.status))
      || edgePlan.writes.length > 0 || edgePlan.deletes.length > 0;
    if (writeOnly) process.stdout.write('Write-only settings cannot be compared and will be refreshed on apply.\n');
    process.stdout.write(drift ? 'Drift detected. Run with SYNC_MODE=apply to fix.\n' : 'No drift.\n');
    return drift ? 1 : 0;
  }

  const vercelApi = { fetchImpl, token: vercelToken, teamId, projectId };
  let source;
  if (target === 'production' && branch && vercelPlan.actions.length > 0) {
    if (branch !== 'main' || !sha || (env.GITHUB_REF && env.GITHUB_REF !== 'refs/heads/main')) {
      throw new Error('Production staging requires main and its commit SHA.');
    }
    // Check the source before making any writes. A new main build often appears
    // a few seconds after sync starts and does not yet have a production target.
    source = await waitForReadyDeployment({ ...vercelApi, sha, branch });
    if (!source.name || !(source.uid || source.id)) throw new Error('Incomplete main deployment metadata.');
  }

  await applyVercel({ ...vercelApi, actions: vercelPlan.actions });
  if (edgePlan.writes.length > 0) {
    await http(fetchImpl, `${SUPABASE_API}/v1/projects/${projectRef}/secrets`, {
      method: 'POST',
      token: supabaseToken,
      body: edgePlan.writes,
    });
  }
  if (edgePlan.deletes.length > 0) {
    await http(fetchImpl, `${SUPABASE_API}/v1/projects/${projectRef}/secrets`, {
      method: 'DELETE',
      token: supabaseToken,
      body: edgePlan.deletes,
    });
  }
  if (shouldSyncEdge(target, vars) && supabaseToken && projectRef) {
    await http(fetchImpl, `${SUPABASE_API}/v1/projects/${projectRef}/database/query`, {
      method: 'POST',
      token: supabaseToken,
      body: { query: buildReconcileOperatorsQuery(edge.DFY_OPERATOR_USER_IDS) },
    });
  }
  process.stdout.write(
    `Applied ${vercelPlan.report.filter((r) => r.status !== 'MATCH').length} Vercel and ${edgePlan.writes.length + edgePlan.deletes.length} Supabase change(s).\n`,
  );

  if (source) {
    await stageProduction({ ...vercelApi, source, output: env.GITHUB_OUTPUT });
  } else if (target === 'preview' && branch && vercelPlan.actions.length > 0) {
    const redeployed = await redeployPreview({ ...vercelApi, branch, sha });
    process.stdout.write(
      redeployed
        ? `Redeploy of ${branch} requested so the build picks up the new values.\n`
        : `::warning::No ${branch} deployment found to redeploy; the next push will pick up the values.\n`,
    );
  }
  return 0;
}

runAsCliEntry(import.meta.url, run, 'sync-deploy-config');
