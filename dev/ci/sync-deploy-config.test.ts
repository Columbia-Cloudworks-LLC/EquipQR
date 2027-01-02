import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  EDGE_OPTIONAL_KEYS,
  EDGE_REQUIRED_KEYS,
  GITHUB_SECRET_EDGE_KEYS,
  collectDesired,
  readSecretEnv,
  isWeakKey,
  planEdge,
  planVercel,
  resolveGithubValue,
  run,
  sha256Hex,
} from '@/dev/ci/sync-deploy-config.mjs';

// Passes the Edge runtime entropy rules (32+ chars, varied, no weak patterns).
const STRONG = 'Zq8!vR2#pL9$wX4&mN7^tB3*cH6@yJ1%';
const STRONG_2 = 'gT5&kW9!xD2#rF7$nC4^vB8*hM1@pQ6%';

/** Mirrors how workflows pass each managed secret as SYNC_SECRET_<NAME>. */
function secretEnv(secrets: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(secrets).map(([name, value]) => [`SYNC_SECRET_${name}`, value]));
}

function edgeSecrets(): Record<string, string> {
  return {
    ...Object.fromEntries(EDGE_REQUIRED_KEYS.map((name) => [name, `${name}-${STRONG}`])),
    TURNSTILE_SECRET_KEY: '0x' + 'B'.repeat(33),
    PUBLIC_SITE_URL: 'https://equipqr.app',
  };
}

describe('resolveGithubValue', () => {
  it('prefers variables, falls back to secrets, and ignores blanks', () => {
    expect(resolveGithubValue('A', { A: 'var' }, { A: 'secret' })).toBe('var');
    expect(resolveGithubValue('A', { A: '  ' }, { A: 'secret' })).toBe('secret');
    expect(resolveGithubValue('A', {}, {})).toBeUndefined();
  });
});

describe('collectDesired', () => {
  it('keeps the browser credential separate from the service credential on both deploy targets', () => {
    const vars = { SUPABASE_ANON_KEY: 'public-fixture' };
    const secrets = { SUPABASE_ANON_KEY: 'secret-fixture', SUPABASE_SERVICE_ROLE_KEY: 'private-fixture' };
    for (const target of ['preview', 'production']) {
      expect(collectDesired({ vars, secrets, target }).vercel).toEqual({
        VITE_SUPABASE_ANON_KEY: 'public-fixture',
      });
      expect(collectDesired({ vars: {}, secrets, target }).vercel).toEqual({});
    }
  });

  it('syncs heartbeat URLs from production secrets only, never into the browser or preview', () => {
    const secrets = {
      BETTER_STACK_QUEUE_HEARTBEAT_URL: 'queue-test-only',
      BETTER_STACK_QUICKBOOKS_HEARTBEAT_URL: 'refresh-test-only',
      BETTER_STACK_INVOICE_SYNC_HEARTBEAT_URL: 'invoice-test-only',
    };
    const vars = { SYNC_PREVIEW_EDGE: 'true', BETTER_STACK_QUEUE_HEARTBEAT_URL: 'public' };
    const managed = readSecretEnv(secretEnv(secrets));
    const prod = collectDesired({ vars, secrets: managed, target: 'production' });
    expect(prod.edge).toEqual(secrets);
    expect(prod.vercel).toEqual({});
    expect(collectDesired({ vars, secrets: {}, target: 'production' }).edge).toEqual({});
    expect(collectDesired({ vars, secrets: managed, target: 'preview' }).edge).toEqual({});
  });

  it('maps public names to VITE_ keys and reports names GitHub does not define', () => {
    const { vercel, skippedVercel, edge } = collectDesired({
      vars: { CLARITY_PROJECT_ID: 'abc', SUPABASE_URL: 'https://x.supabase.co' },
      secrets: {},
      target: 'preview',
    });
    expect(vercel).toEqual({
      VITE_SUPABASE_URL: 'https://x.supabase.co',
      VITE_CLARITY_PROJECT_ID: 'abc',
    });
    expect(skippedVercel).toContain('GA_MEASUREMENT_ID');
    // Preview does not touch Supabase Edge secrets unless opted in.
    expect(edge).toEqual({});
  });

  it('lists required production edge secrets that are missing', () => {
    const { missingEdge } = collectDesired({ vars: {}, secrets: {}, target: 'production' });
    expect(missingEdge).toEqual(EDGE_REQUIRED_KEYS);
  });

  it('never publishes a GitHub secret into a browser-visible VITE_ key', () => {
    const { vercel, skippedVercel } = collectDesired({
      vars: {},
      secrets: { SUPABASE_ANON_KEY: 'from-secret', PREVIEW_QUICK_LOGIN: 'true' },
      target: 'preview',
    });
    expect(vercel).toEqual({});
    expect(skippedVercel).toContain('SUPABASE_ANON_KEY');
  });

  it('syncs preview Edge secrets only when SYNC_PREVIEW_EDGE is true', () => {
    const secrets = edgeSecrets();
    expect(collectDesired({ vars: {}, secrets, target: 'preview' }).edge).toEqual({});
    const optedIn = collectDesired({ vars: { SYNC_PREVIEW_EDGE: 'true' }, secrets, target: 'preview' });
    expect(Object.keys(optedIn.edge)).toEqual(EDGE_REQUIRED_KEYS);
  });
});

describe('isWeakKey', () => {
  it('matches the Edge runtime entropy rules', () => {
    expect(isWeakKey(STRONG)).toBe(false);
    expect(isWeakKey('a'.repeat(32))).toBe(true);
    expect(isWeakKey('short')).toBe(true);
    expect(isWeakKey(`${STRONG}password`)).toBe(true);
    expect(isWeakKey(`x0123456789${STRONG}`)).toBe(true);
  });
});

describe('planVercel', () => {
  it('creates missing keys, updates drifted ones, and leaves matches alone', () => {
    const plan = planVercel({
      target: 'preview',
      desired: { VITE_A: '1', VITE_B: '2', VITE_C: '3' },
      remote: [
        { id: 'a', key: 'VITE_A', target: ['preview'], value: '1' },
        { id: 'b', key: 'VITE_B', target: ['preview'], value: 'old' },
        { id: 'x', key: 'VITE_LEGACY', target: ['preview'], value: 'z' },
      ],
    });
    expect(plan.actions).toEqual([
      { type: 'update', key: 'VITE_B', id: 'b', value: '2' },
      { type: 'create', key: 'VITE_C', value: '3', target: 'preview' },
    ]);
    expect(plan.report).toEqual([
      { key: 'VITE_A', status: 'MATCH' },
      { key: 'VITE_B', status: 'DRIFT' },
      { key: 'VITE_C', status: 'MISSING' },
    ]);
    expect(plan.unmanaged).toEqual(['VITE_LEGACY']);
  });

  it('splits a record shared with production instead of changing both targets', () => {
    const plan = planVercel({
      target: 'preview',
      desired: { VITE_A: 'preview-value' },
      remote: [{ id: 'a', key: 'VITE_A', target: ['preview', 'production'], value: 'prod-value' }],
    });
    expect(plan.actions).toEqual([
      { type: 'retarget', key: 'VITE_A', id: 'a', target: ['production'] },
      { type: 'create', key: 'VITE_A', value: 'preview-value', target: 'preview' },
    ]);
  });

  it('ignores overrides for other branches but reports them', () => {
    const plan = planVercel({
      target: 'preview',
      branch: 'preview',
      desired: { VITE_A: '1' },
      remote: [{ id: 'a', key: 'VITE_A', target: ['preview'], gitBranch: 'feature', value: '9' }],
    });
    expect(plan.actions).toEqual([{ type: 'create', key: 'VITE_A', value: '1', target: 'preview' }]);
    expect(plan.branchOverrides).toEqual(['VITE_A@feature']);
  });

  it('keeps the managed branch override equal to the GitHub value', () => {
    const plan = planVercel({
      target: 'preview',
      branch: 'preview',
      desired: { VITE_A: 'github', VITE_B: 'same' },
      remote: [
        { id: 'a', key: 'VITE_A', target: ['preview'], value: 'github' },
        { id: 'a-br', key: 'VITE_A', target: ['preview'], gitBranch: 'preview', value: 'stale' },
        { id: 'b', key: 'VITE_B', target: ['preview'], value: 'same' },
        { id: 'b-br', key: 'VITE_B', target: ['preview'], gitBranch: 'preview', value: 'same' },
      ],
    });
    expect(plan.actions).toEqual([{ type: 'update', key: 'VITE_A@preview', id: 'a-br', value: 'github' }]);
    expect(plan.report).toContainEqual({ key: 'VITE_A@preview', status: 'DRIFT' });
    expect(plan.report).toContainEqual({ key: 'VITE_B@preview', status: 'MATCH' });
    expect(plan.branchOverrides).toEqual([]);
  });
});

describe('planEdge', () => {
  it('writes only missing or drifted secrets, compared by digest', () => {
    const plan = planEdge({
      desired: { RESEND_API_KEY: 'same', TURNSTILE_SECRET_KEY: 'new' },
      remote: [
        { name: 'RESEND_API_KEY', value: sha256Hex('same') },
        { name: 'TURNSTILE_SECRET_KEY', value: sha256Hex('old') },
      ],
    });
    expect(plan.errors).toEqual([]);
    expect(plan.writes).toEqual([{ name: 'TURNSTILE_SECRET_KEY', value: 'new' }]);
  });

  it('deletes the operator allowlist from Supabase when GitHub no longer defines it', () => {
    const plan = planEdge({
      desired: { RESEND_API_KEY: 'same' },
      remote: [
        { name: 'RESEND_API_KEY', value: sha256Hex('same') },
        { name: 'DFY_OPERATOR_USER_IDS', value: sha256Hex('old-operator') },
      ],
    });
    expect(plan.deletes).toEqual(['DFY_OPERATOR_USER_IDS']);
    expect(plan.report).toContainEqual({ key: 'DFY_OPERATOR_USER_IDS', status: 'REMOVE' });
    expect(plan.writes).toEqual([]);
  });

  it('does nothing when the operator allowlist was never configured anywhere', () => {
    const plan = planEdge({ desired: {}, remote: [] });
    expect(plan.deletes).toEqual([]);
    expect(plan.errors).toEqual([]);
  });

  it('keeps a configured operator allowlist and only writes changes', () => {
    const plan = planEdge({
      desired: { DFY_OPERATOR_USER_IDS: 'new-operator' },
      remote: [{ name: 'DFY_OPERATOR_USER_IDS', value: sha256Hex('old-operator') }],
    });
    expect(plan.deletes).toEqual([]);
    expect(plan.writes).toEqual([{ name: 'DFY_OPERATOR_USER_IDS', value: 'new-operator' }]);
  });

  it('never deletes keys outside the access-granting list', () => {
    const plan = planEdge({ desired: {}, remote: [{ name: 'GITHUB_PAT', value: sha256Hex('x') }] });
    expect(plan.deletes).toEqual([]);
  });

  it('refuses to overwrite an existing encryption key or salt', () => {
    const plan = planEdge({
      desired: { TOKEN_ENCRYPTION_KEY: STRONG },
      remote: [{ name: 'TOKEN_ENCRYPTION_KEY', value: sha256Hex(STRONG_2) }],
    });
    expect(plan.writes).toEqual([]);
    expect(plan.errors[0]).toMatch(/TOKEN_ENCRYPTION_KEY differs/);
  });

  it('rejects placeholders and keys the Edge runtime would refuse', () => {
    const plan = planEdge({
      desired: {
        RESEND_API_KEY: 'changeme',
        KDF_SALT: 'short',
        TOKEN_ENCRYPTION_KEY: 'a'.repeat(32),
      },
      remote: [],
    });
    expect(plan.errors).toHaveLength(3);
    expect(plan.errors[2]).toMatch(/TOKEN_ENCRYPTION_KEY is too weak/);
    expect(plan.writes).toEqual([]);
  });
});

type Call = { method: string; path: string; body?: unknown };

function fakeApi(handlers: Record<string, (body?: unknown) => unknown>) {
  const calls: Call[] = [];
  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const method = init?.method || 'GET';
    const path = new URL(input instanceof Request ? input.url : input).pathname;
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body });
    const handler = handlers[`${method} ${path}`];
    if (!handler) return new Response('not found', { status: 404 });
    return new Response(JSON.stringify(handler(body) ?? {}), { status: 200 });
  });
  return { calls, fetchImpl };
}

describe('run', () => {
  let stdout: ReturnType<typeof vi.spyOn>;
  let stderr: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  });

  afterEach(() => {
    stdout.mockRestore();
    stderr.mockRestore();
  });

  const project = 'prj_P9hRun4B2OdGy8ACCnb0f7jNG6UA';
  const sitekey = '0x' + 'A'.repeat(22);
  const configuredCaptcha = {
    id: 'captcha', key: 'VITE_TURNSTILE_SITEKEY', target: ['preview', 'production'],
  };
  const existingCaptcha = {
    [`GET /v10/projects/${project}/env`]: () => ({ envs: [configuredCaptcha] }),
    [`GET /v1/projects/${project}/env/captcha`]: () => ({ value: sitekey }),
  };
  const syncVars = (vars: Record<string, string>) => JSON.stringify({ TURNSTILE_SITEKEY: sitekey, ...vars });

  it.each(['production', 'preview'])('rejects missing or test %s site keys before any API call', async target => {
    for (const key of [
      undefined, ' ', 'invalid', '00000000-0000-0000-0000-000000000000',
      '1x00000000000000000000AA', '2x00000000000000000000AB', '3x00000000000000000000FF',
      '0x' + 'B'.repeat(33),
    ]) {
      const { calls, fetchImpl } = fakeApi(existingCaptcha);
      await expect(run({
        env: {
          SYNC_TARGET: target,
          SYNC_MODE: 'apply',
          VERCEL_TOKEN: 't',
          SYNC_VARS_JSON: JSON.stringify({ TURNSTILE_SITEKEY: key }),
          SYNC_SECRET_TURNSTILE_SECRET_KEY: 'server-only',
        },
        fetchImpl,
      })).rejects.toThrow('TURNSTILE_SITEKEY');
      expect(calls).toHaveLength(0);
    }
  });

  it.each(['production', 'preview'])('rejects wrong %s server settings before any API call', async target => {
    const origin = target === 'preview' ? 'https://preview.equipqr.app' : 'https://equipqr.app';
    const secret = edgeSecrets().TURNSTILE_SECRET_KEY;
    for (const mode of ['check', 'apply']) {
      for (const [value, override] of [
        [sitekey, {}], [sitekey.toUpperCase(), {}], [' ' + secret, {}], [secret + ' ', {}],
        ['', {}], ['1x0000000000000000000000000000000AA', {}],
        [secret, { TURNSTILE_SECRET_KEY: secret }],
        [secret, { TURNSTILE_SECRET_KEY: '0x' + 'C'.repeat(33) }],
        [secret, { PUBLIC_SITE_URL: 'http://localhost' }],
      ] as const) {
        const { calls, fetchImpl } = fakeApi(existingCaptcha);
        await expect(run({
          env: {
            SYNC_TARGET: target, SYNC_MODE: mode, VERCEL_TOKEN: 't',
            SYNC_VARS_JSON: syncVars({ SYNC_PREVIEW_EDGE: 'true', PUBLIC_SITE_URL: origin, ...override }),
            ...secretEnv({ ...edgeSecrets(), TURNSTILE_SECRET_KEY: value }),
          },
          fetchImpl,
        })).rejects.toThrow(new Error('PUBLIC_SITE_URL' in override
          ? `Verify PUBLIC_SITE_URL for ${target}.`
          : `Set TURNSTILE_SECRET_KEY to the private Turnstile secret in ${target} environment secrets.`));
        expect(calls).toHaveLength(0);
        expect(stdout).not.toHaveBeenCalled();
        expect(stderr).not.toHaveBeenCalled();
      }
    }
  });

  it('check mode reports drift without writing', async () => {
    const { calls, fetchImpl } = fakeApi({
      ...existingCaptcha,
    });
    const code = await run({
      env: {
        SYNC_TARGET: 'preview',
        SYNC_MODE: 'check',
        VERCEL_TOKEN: 't',
        SYNC_VARS_JSON: syncVars({ CLARITY_PROJECT_ID: 'abc' }),
      },
      fetchImpl,
    });
    expect(code).toBe(1);
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
  });

  it('apply mode writes Vercel values and redeploys the branch', async () => {
    const { calls, fetchImpl } = fakeApi({
      ...existingCaptcha,
      [`POST /v10/projects/${project}/env`]: () => ({}),
      'GET /v6/deployments': () => ({
        deployments: [
          { uid: 'dpl_old', name: 'equipqr', createdAt: 1, meta: { githubCommitRef: 'preview' } },
          { uid: 'dpl_new', name: 'equipqr', createdAt: 2, meta: { githubCommitRef: 'preview' } },
          { uid: 'dpl_pr', name: 'equipqr', createdAt: 3, meta: { githubCommitRef: 'feat/x' } },
        ],
      }),
      'POST /v13/deployments': () => ({ url: 'equipqr-redeploy.vercel.app' }),
    });
    const code = await run({
      env: {
        SYNC_TARGET: 'preview',
        SYNC_MODE: 'apply',
        VERCEL_TOKEN: 't',
        SYNC_REDEPLOY_BRANCH: 'preview',
        SYNC_VARS_JSON: syncVars({ CLARITY_PROJECT_ID: 'abc' }),
      },
      fetchImpl,
    });
    expect(code).toBe(0);
    expect(calls).toContainEqual({
      method: 'POST',
      path: `/v10/projects/${project}/env`,
      body: { key: 'VITE_CLARITY_PROJECT_ID', value: 'abc', type: 'encrypted', target: ['preview'] },
    });
    expect(calls).toContainEqual({
      method: 'POST',
      path: '/v13/deployments',
      body: { name: 'equipqr', deploymentId: 'dpl_new' },
    });
  });

  it.each([
    ['missing', '', '', '', 1],
    ['missing refresh', 'first', '', 'third', 1],
    ['missing invoice', 'first', 'second', '', 1],
    ['duplicated', 'first', 'first', 'third', 1],
    ['shared invoice and refresh', 'first', 'second', 'second', 1],
    ['shared invoice and queue', 'first', 'second', 'first', 1],
    ['malformed', 'first', 'not/valid', 'third', 1],
    ['malformed invoice', 'first', 'second', 'not/valid', 1],
    ['distinct', 'first', 'second', 'third', 0],
  ] as const)('checks %s heartbeat destinations without printing or calling them', async (_label, first, second, third, expected) => {
    const url = (id: string) => id ? `https://incidents.betterstack.com/api/v1/heartbeat/test-${id}` : '';
    const keys = {
      BETTER_STACK_QUEUE_HEARTBEAT_URL: url(first),
      BETTER_STACK_QUICKBOOKS_HEARTBEAT_URL: url(second),
      BETTER_STACK_INVOICE_SYNC_HEARTBEAT_URL: url(third),
    };
    const secrets = { ...edgeSecrets(), ...keys };
    const remote = Object.entries(secrets).filter(([, value]) => value).map(([name, value]) => ({
      name, value: sha256Hex(value),
    }));
    const { calls, fetchImpl } = fakeApi({
      ...existingCaptcha,
      'GET /v1/projects/ref123/secrets': () => remote,
    });
    const code = await run({
      env: {
        SYNC_TARGET: 'production', SYNC_MODE: 'check', VERCEL_TOKEN: 't', SUPABASE_ACCESS_TOKEN: 's',
        SYNC_VARS_JSON: syncVars({ SUPABASE_PROJECT_REF: 'ref123' }),
        ...secretEnv(secrets),
      },
      fetchImpl,
    });
    expect(code).toBe(expected);
    expect(calls.every(c => c.method === 'GET' && !c.path.includes('heartbeat'))).toBe(true);
    const output = [...stdout.mock.calls, ...stderr.mock.calls].flat().join('');
    expect(output).not.toContain('incidents.betterstack.com');
    if (expected) expect(output).toContain('BETTER_STACK_');
  });

  it.each(['extra', 'unreadable', 'bad-name'] as const)(
    'checks the preview inventory with a read-only request (%s)', async scenario => {
      const ref = 'uzvtxxvgjzstndbyrwxg';
      const secrets = { ...edgeSecrets(), PUBLIC_SITE_URL: 'https://preview.equipqr.app' };
      const remote = Object.entries(secrets).map(([name, value]) => ({ name, value: sha256Hex(value) }));
      const functions = `/v1/projects/${ref}/functions`;
      const { calls, fetchImpl } = fakeApi({
        ...existingCaptcha,
        [`GET /v1/projects/${ref}/secrets`]: () => remote,
        [`GET ${functions}`]: () => {
          if (scenario === 'unreadable') throw new Error('private-error-detail');
          return [
            { slug: scenario === 'extra' ? 'retired-example' : 'bad\n::warning::example', status: 'ACTIVE' },
            { slug: 'stopped-example', status: 'REMOVED' },
            { slug: 'queue-worker', status: 'ACTIVE', id: 'private-metadata' },
          ];
        },
      });
      const code = await run({
        env: {
          SYNC_TARGET: 'preview', SYNC_MODE: 'check', VERCEL_TOKEN: 't', SUPABASE_ACCESS_TOKEN: 's',
          SYNC_VARS_JSON: syncVars({ SUPABASE_PROJECT_REF: ref, SYNC_PREVIEW_EDGE: 'true' }),
          ...secretEnv(secrets),
        },
        fetchImpl,
      });
      expect(code).toBe(0);
      expect(calls.filter(call => call.path.endsWith('/functions'))).toEqual([{ method: 'GET', path: functions }]);
      expect(calls.every(call => call.method === 'GET')).toBe(true);
      const output = stderr.mock.calls.flat().join('');
      expect(output).toContain('::warning title=Preview Edge Functions::');
      expect(output).not.toMatch(/stopped-example|queue-worker|private-metadata|private-error-detail|::warning::example/);
      if (scenario === 'extra') {
        expect(output).toContain('1 active without a source entry point');
        expect(output).toContain('retired-example');
        expect(output).toContain('source entries without an active deployment');
      } else {
        expect(output).toContain('Could not compare');
      }
    },
  );

  it('production fails before any write when a required secret is missing', async () => {
    const secrets = edgeSecrets();
    delete secrets.RESEND_API_KEY;
    const { calls, fetchImpl } = fakeApi({
      ...existingCaptcha,
      'GET /v1/projects/ref123/secrets': () => [],
    });
    const code = await run({
      env: {
        SYNC_TARGET: 'production',
        SYNC_MODE: 'apply',
        VERCEL_TOKEN: 't',
        SUPABASE_ACCESS_TOKEN: 's',
        SYNC_VARS_JSON: syncVars({ SUPABASE_PROJECT_REF: 'ref123', CLARITY_PROJECT_ID: 'abc' }),
        ...secretEnv(secrets),
      },
      fetchImpl,
    });
    expect(code).toBe(1);
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
  });

  it('production apply deletes an operator allowlist that GitHub emptied and reconciles live support memberships', async () => {
    const secrets = edgeSecrets();
    const remote = [
      ...Object.entries(secrets).map(([name, value]) => ({ name, value: sha256Hex(value) })),
      { name: 'DFY_OPERATOR_USER_IDS', value: sha256Hex('old-operator') },
    ];
    const { calls, fetchImpl } = fakeApi({
      ...existingCaptcha,
      [`POST /v10/projects/${project}/env`]: () => ({}),
      'GET /v1/projects/ref123/secrets': () => remote,
      'DELETE /v1/projects/ref123/secrets': () => ({}),
      'POST /v1/projects/ref123/database/query': () => [],
    });
    const code = await run({
      env: {
        SYNC_TARGET: 'production',
        SYNC_MODE: 'apply',
        VERCEL_TOKEN: 't',
        SUPABASE_ACCESS_TOKEN: 's',
        SYNC_VARS_JSON: syncVars({ SUPABASE_PROJECT_REF: 'ref123' }),
        ...secretEnv({ ...secrets, DFY_OPERATOR_USER_IDS: '' }),
      },
      fetchImpl,
    });
    expect(code).toBe(0);
    expect(calls).toContainEqual({
      method: 'DELETE',
      path: '/v1/projects/ref123/secrets',
      body: ['DFY_OPERATOR_USER_IDS'],
    });
    expect(calls).toContainEqual({
      method: 'POST',
      path: '/v1/projects/ref123/database/query',
      body: { query: 'SELECT public.reconcile_support_operators(ARRAY[]::uuid[]);' },
    });
  });

  it('production apply reconciles live support memberships when DFY_OPERATOR_USER_IDS shrinks', async () => {
    const secrets = edgeSecrets();
    const opKeep = '00000000-0000-4000-8000-000000000011';
    const opRemove = '00000000-0000-4000-8000-000000000022';
    const remote = [
      ...Object.entries(secrets).map(([name, value]) => ({ name, value: sha256Hex(value) })),
      { name: 'DFY_OPERATOR_USER_IDS', value: sha256Hex(`${opKeep},${opRemove}`) },
    ];
    const { calls, fetchImpl } = fakeApi({
      ...existingCaptcha,
      'GET /v1/projects/ref123/secrets': () => remote,
      'POST /v1/projects/ref123/secrets': () => ({}),
      'POST /v1/projects/ref123/database/query': () => [],
    });
    const code = await run({
      env: {
        SYNC_TARGET: 'production',
        SYNC_MODE: 'apply',
        VERCEL_TOKEN: 't',
        SUPABASE_ACCESS_TOKEN: 's',
        SYNC_VARS_JSON: syncVars({ SUPABASE_PROJECT_REF: 'ref123' }),
        ...secretEnv({ ...secrets, DFY_OPERATOR_USER_IDS: opKeep }),
      },
      fetchImpl,
    });
    expect(code).toBe(0);
    expect(calls).toContainEqual({
      method: 'POST',
      path: '/v1/projects/ref123/secrets',
      body: [{ name: 'DFY_OPERATOR_USER_IDS', value: opKeep }],
    });
    expect(calls).toContainEqual({
      method: 'POST',
      path: '/v1/projects/ref123/database/query',
      body: {
        query: `SELECT public.reconcile_support_operators(ARRAY['${opKeep}'::uuid]);`,
      },
    });
  });

  it('production apply reconciles operators idempotently even when DFY_OPERATOR_USER_IDS already matches the remote secret digest', async () => {
    const secrets = edgeSecrets();
    const opKeep = '00000000-0000-4000-8000-000000000011';
    const remote = [
      ...Object.entries(secrets).map(([name, value]) => ({ name, value: sha256Hex(value) })),
      { name: 'DFY_OPERATOR_USER_IDS', value: sha256Hex(opKeep) },
    ];
    const { calls, fetchImpl } = fakeApi({
      ...existingCaptcha,
      'GET /v1/projects/ref123/secrets': () => remote,
      'POST /v1/projects/ref123/database/query': () => [],
    });
    const code = await run({
      env: {
        SYNC_TARGET: 'production',
        SYNC_MODE: 'apply',
        VERCEL_TOKEN: 't',
        SUPABASE_ACCESS_TOKEN: 's',
        SYNC_VARS_JSON: syncVars({ SUPABASE_PROJECT_REF: 'ref123' }),
        ...secretEnv({ ...secrets, DFY_OPERATOR_USER_IDS: opKeep }),
      },
      fetchImpl,
    });
    expect(code).toBe(0);
    expect(calls.some((c) => c.method === 'POST' && c.path === '/v1/projects/ref123/secrets')).toBe(
      false,
    );
    expect(calls).toContainEqual({
      method: 'POST',
      path: '/v1/projects/ref123/database/query',
      body: {
        query: `SELECT public.reconcile_support_operators(ARRAY['${opKeep}'::uuid]);`,
      },
    });
  });

  it('production apply sends only changed edge secrets to Supabase', async () => {
    const secrets = edgeSecrets();
    const remote = Object.entries(secrets).map(([name, value]) => ({ name, value: sha256Hex(value) }));
    secrets.RESEND_API_KEY = `rotated-${STRONG}`;
    // Public client IDs are GitHub variables; Edge reads them too.
    const vars = {
      SUPABASE_PROJECT_REF: 'ref123',
      INTUIT_CLIENT_ID: secrets.INTUIT_CLIENT_ID,
    };
    delete secrets.INTUIT_CLIENT_ID;
    const { calls, fetchImpl } = fakeApi({
      ...existingCaptcha,
      [`POST /v10/projects/${project}/env`]: () => ({}),
      'GET /v1/projects/ref123/secrets': () => remote,
      'POST /v1/projects/ref123/secrets': () => ({}),
      'POST /v1/projects/ref123/database/query': () => [],
    });
    const code = await run({
      env: {
        SYNC_TARGET: 'production',
        SYNC_MODE: 'apply',
        VERCEL_TOKEN: 't',
        SUPABASE_ACCESS_TOKEN: 's',
        SYNC_VARS_JSON: syncVars(vars),
        ...secretEnv(secrets),
      },
      fetchImpl,
    });
    expect(code).toBe(0);
    expect(stderr.mock.calls.flat().join('')).toContain('::warning title=Production monitoring::');
    expect(calls.some(call => call.path.endsWith('/functions'))).toBe(false);
    // Only the variable reaches Vercel; GOOGLE_WORKSPACE_CLIENT_ID is a secret here.
    const vercelWrites = calls.filter((c) => c.method === 'POST' && c.path === `/v10/projects/${project}/env`);
    expect(vercelWrites).toEqual([
      {
        method: 'POST',
        path: `/v10/projects/${project}/env`,
        body: {
          key: 'VITE_INTUIT_CLIENT_ID',
          value: vars.INTUIT_CLIENT_ID,
          type: 'encrypted',
          target: ['production'],
        },
      },
    ]);
    expect(calls).toContainEqual({
      method: 'POST',
      path: '/v1/projects/ref123/secrets',
      body: [{ name: 'RESEND_API_KEY', value: secrets.RESEND_API_KEY }],
    });
  });

  // Reproduce the main push where GitHub starts sync before Vercel lists the
  // build, and Vercel only exposes a masked value for the production client ID.
  const source = {
    uid: 'dpl_source', name: 'equipqr', target: null, state: 'READY', createdAt: 1,
    meta: { githubCommitRef: 'refs/heads/main', githubCommitSha: 'sha123' },
  };

  function productionSync(opts: {
    builds?: () => unknown[];
    createdId?: string;
    includeMissing?: boolean;
  } = {}) {
    const secrets: Record<string, string> = {
      ...edgeSecrets(),
      BETTER_STACK_QUEUE_HEARTBEAT_URL: 'https://incidents.betterstack.com/api/v1/heartbeat/test-queue',
      BETTER_STACK_QUICKBOOKS_HEARTBEAT_URL: 'https://incidents.betterstack.com/api/v1/heartbeat/test-refresh',
      BETTER_STACK_INVOICE_SYNC_HEARTBEAT_URL: 'https://incidents.betterstack.com/api/v1/heartbeat/test-invoice',
    };
    const remote = Object.entries(secrets).map(([name, value]) => ({ name, value: sha256Hex(value) }));
    const vars = {
      SUPABASE_PROJECT_REF: 'ref123',
      INTUIT_CLIENT_ID: secrets.INTUIT_CLIENT_ID,
      ...(opts.includeMissing ? { CLARITY_PROJECT_ID: 'prod-id' } : {}),
    };
    const api = fakeApi({
      ...existingCaptcha,
      [`GET /v10/projects/${project}/env`]: () => ({
        envs: [...(opts.includeMissing ? [] : [configuredCaptcha]), {
          id: 'client', key: 'VITE_INTUIT_CLIENT_ID', type: 'sensitive',
          target: ['production'], value: '',
        }],
      }),
      [`PATCH /v9/projects/${project}/env/client`]: () => ({}),
      [`POST /v10/projects/${project}/env`]: () => ({}),
      'GET /v1/projects/ref123/secrets': () => remote,
      'POST /v1/projects/ref123/database/query': () => [],
      'GET /v6/deployments': () => ({ deployments: opts.builds ? opts.builds() : [source] }),
      'POST /v13/deployments': () => ({ id: opts.createdId ?? 'dpl_staged' }),
    });
    const env = {
      SYNC_TARGET: 'production',
      SYNC_MODE: 'apply',
      SYNC_REDEPLOY_BRANCH: 'main',
      GITHUB_REF: 'refs/heads/main',
      GITHUB_SHA: 'sha123',
      VERCEL_TOKEN: 't',
      SUPABASE_ACCESS_TOKEN: 's',
      SYNC_VARS_JSON: syncVars(vars),
      ...secretEnv(secrets),
    };
    return { ...api, env, vars };
  }

  it.each([false, true])('distinguishes a write-only setting from real drift (missing key: %s)', async (includeMissing) => {
    const { calls, fetchImpl, env, vars } = productionSync({ includeMissing });
    const result = await run({ env: { ...env, SYNC_MODE: 'check' }, fetchImpl });
    expect(result).toBe(includeMissing ? 1 : 0);
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
    const log = stdout.mock.calls.flat().join('');
    expect(log).toContain('VITE_INTUIT_CLIENT_ID: WRITE_ONLY');
    expect(log).not.toContain(vars.INTUIT_CLIENT_ID);
  });

  it('waits for the exact main Git build, refreshes production and stages without changing domains', async () => {
    const other = { ...source, createdAt: 3, meta: { ...source.meta, githubCommitRef: 'preview' } };
    const builds = vi.fn()
      .mockReturnValueOnce([other])
      .mockReturnValueOnce([{ ...source, state: 'BUILDING' }])
      .mockReturnValue([source, other]);
    const { calls, fetchImpl, env, vars } = productionSync({ builds, includeMissing: true });
    const dir = mkdtempSync(join(tmpdir(), 'sync-vercel-'));
    const output = join(dir, 'output');
    vi.useFakeTimers();
    try {
      const result = run({ env: { ...env, GITHUB_OUTPUT: output }, fetchImpl });
      await vi.runAllTimersAsync();
      expect(await result).toBe(0);
      expect(builds).toHaveBeenCalledTimes(3);
      const lists = fetchImpl.mock.calls.map(([url]) => new URL(String(url))).filter((u) => u.pathname === '/v6/deployments');
      expect(lists[0].searchParams.has('target')).toBe(false);
      expect(lists[0].searchParams.get('sha')).toBe(env.GITHUB_SHA);
      expect(lists[0].searchParams.get('projectId')).toBe(project);
      expect(calls).toContainEqual({
        method: 'PATCH', path: `/v9/projects/${project}/env/client`, body: { value: vars.INTUIT_CLIENT_ID },
      });
      expect(calls).toContainEqual({
        method: 'POST', path: `/v10/projects/${project}/env`,
        body: { key: 'VITE_CLARITY_PROJECT_ID', value: 'prod-id', type: 'encrypted', target: ['production'] },
      });
      expect(calls).toContainEqual({
        method: 'POST', path: `/v10/projects/${project}/env`,
        body: { key: 'VITE_TURNSTILE_SITEKEY', value: sitekey, type: 'encrypted', target: ['production'] },
      });
      expect(calls.at(-1)).toEqual({
        method: 'POST', path: '/v13/deployments',
        body: {
          name: 'equipqr', project, deploymentId: 'dpl_source',
          target: 'production', autoAssignCustomDomains: false,
        },
      });
      expect(readFileSync(output, 'utf8')).toBe('deployment_id=dpl_staged\n');
    } finally {
      vi.useRealTimers();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('honors the configured wait for a slow initial build beyond five minutes', async () => {
    vi.useFakeTimers();
    vi.stubEnv('VERCEL_POLL_INTERVAL_SEC', '60');
    vi.stubEnv('VERCEL_WAIT_TIMEOUT_MINUTES', '10');
    try {
      const started = Date.now();
      const { env, fetchImpl, calls } = productionSync({
        builds: () => Date.now() - started < 360_000 ? [{ ...source, state: 'BUILDING' }] : [source],
      });
      const result = run({ env, fetchImpl });
      await vi.advanceTimersByTimeAsync(300_000);
      expect(calls.every((call) => call.method === 'GET')).toBe(true);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(await result).toBe(0);
      expect(calls.at(-1)?.path).toBe('/v13/deployments');
    } finally {
      vi.unstubAllEnvs();
      vi.useRealTimers();
    }
  });

  it('times out without writing if only wrong or unverifiable sources appear', async () => {
    const { calls, fetchImpl, env } = productionSync({
      builds: () => [
        { ...source, meta: { githubCommitRef: 'main' } },
        { ...source, meta: { ...source.meta, githubCommitSha: 'old' } },
        { ...source, meta: { ...source.meta, githubCommitRef: 'preview' } },
      ],
    });
    vi.useFakeTimers();
    try {
      const result = expect(run({ env, fetchImpl })).rejects.toThrow('Timed out');
      await vi.runAllTimersAsync();
      await result;
      expect(calls.every((c) => c.method === 'GET')).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([{ GITHUB_SHA: '' }, { GITHUB_REF: 'refs/heads/preview' }, { SYNC_REDEPLOY_BRANCH: 'preview' }])(
    'refuses unsafe production source metadata %o before writing',
    async (overrides) => {
      const { calls, fetchImpl, env } = productionSync();
      await expect(run({ env: { ...env, ...overrides }, fetchImpl })).rejects.toThrow('requires main');
      expect(calls.every((c) => c.method === 'GET')).toBe(true);
    },
  );

  it.each(['', 'dpl_source', 'dpl_fake\nother=value'])('rejects invalid or stale stage ID %s', async (createdId) => {
    const { env, fetchImpl } = productionSync({ createdId });
    await expect(run({ env, fetchImpl })).rejects.toThrow('new production deployment ID');
  });

  it('preview Edge sync refuses the production Supabase project', async () => {
    const { calls, fetchImpl } = fakeApi({
      ...existingCaptcha,
    });
    const code = await run({
      env: {
        SYNC_TARGET: 'preview',
        SYNC_MODE: 'apply',
        VERCEL_TOKEN: 't',
        SUPABASE_ACCESS_TOKEN: 's',
        SYNC_VARS_JSON: syncVars({
          SYNC_PREVIEW_EDGE: 'true',
          PUBLIC_SITE_URL: 'https://preview.equipqr.app',
          SUPABASE_PROJECT_REF: 'ymxkzronkhwxzcdcbnwq',
        }),
        ...secretEnv(edgeSecrets()),
      },
      fetchImpl,
    });
    expect(code).toBe(1);
    expect(calls.every((c) => c.method === 'GET' && !c.path.includes('/secrets'))).toBe(true);
  });

  it('never prints secret values', async () => {
    const secrets = edgeSecrets();
    const { fetchImpl } = fakeApi({
      ...existingCaptcha,
      'GET /v1/projects/ref123/secrets': () => [],
    });
    await run({
      env: {
        SYNC_TARGET: 'production',
        SYNC_MODE: 'check',
        VERCEL_TOKEN: 't',
        SUPABASE_ACCESS_TOKEN: 's',
        SYNC_VARS_JSON: syncVars({ SUPABASE_PROJECT_REF: 'ref123' }),
        ...secretEnv(secrets),
      },
      fetchImpl,
    });
    const printed = [...stdout.mock.calls, ...stderr.mock.calls].map((c) => String(c[0])).join('');
    for (const value of Object.values(secrets)) expect(printed).not.toContain(value);
  });
});

describe('workflow secret wiring', () => {
  const workflows = [
    '.github/workflows/sync-deploy-config.yml',
    '.github/workflows/production-release-readiness.yml',
  ];

  it('never hands a step every secret via toJSON(secrets)', () => {
    for (const file of workflows) {
      const text = readFileSync(join(process.cwd(), file), 'utf-8');
      const code = text
        .split('\n')
        .filter((line) => !line.trim().startsWith('#'))
        .join('\n');
      expect(code, file).not.toMatch(/toJSON\(\s*secrets\s*\)/);
    }
  });

  it('keeps the operator allowlist optional so a missing secret never blocks a sync', () => {
    expect(EDGE_OPTIONAL_KEYS).toContain('DFY_OPERATOR_USER_IDS');
    expect(EDGE_REQUIRED_KEYS).not.toContain('DFY_OPERATOR_USER_IDS');
    expect(GITHUB_SECRET_EDGE_KEYS).toContain('DFY_OPERATOR_USER_IDS');
  });

  it('lists only managed Edge keys as secret-backed', () => {
    const managed = new Set([...EDGE_REQUIRED_KEYS, ...EDGE_OPTIONAL_KEYS]);
    for (const name of GITHUB_SECRET_EDGE_KEYS) expect(managed.has(name), name).toBe(true);
  });

  // Each step that runs the sync must pass exactly GITHUB_SECRET_EDGE_KEYS,
  // each under its own name, so dropping one assignment fails here.
  it.each([
    ['.github/workflows/sync-deploy-config.yml', 1],
    ['.github/workflows/production-release-readiness.yml', 2],
  ])('%s passes exactly the managed secrets in each of its %i sync step(s)', (file, stepCount) => {
    const text = readFileSync(join(process.cwd(), file), 'utf-8');
    const syncSteps = text
      .split(/\n\s*- name: /)
      .filter((step) => step.includes('node dev/ci/sync-deploy-config.mjs'));
    expect(syncSteps).toHaveLength(stepCount);
    const expected = [...GITHUB_SECRET_EDGE_KEYS].sort();
    for (const step of syncSteps) {
      const pairs = [...step.matchAll(/SYNC_SECRET_([A-Z0-9_]+): \$\{\{ secrets\.([A-Z0-9_]+) \}\}/g)];
      for (const [, envName, secretName] of pairs) expect(envName).toBe(secretName);
      expect(pairs.map(([, envName]) => envName).sort()).toEqual(expected);
    }
  });

  it('readSecretEnv ignores unrelated and empty env vars', () => {
    expect(
      readSecretEnv({
        SYNC_SECRET_RESEND_API_KEY: 'r',
        SYNC_SECRET_KDF_SALT: '',
        SYNC_SECRET_UNRELATED: 'x',
        RESEND_API_KEY: 'plain',
      }),
    ).toEqual({ RESEND_API_KEY: 'r' });
  });
});
