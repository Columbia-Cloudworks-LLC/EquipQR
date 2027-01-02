import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  evaluateProductionDeployment,
  isAlreadyProductionPromoteOutput,
  pickProductionDeployment,
  verifyProductionDeployment,
} from '@/dev/release/promote-vercel-production.mjs';
import {
  pickReadyDeployment,
  terminalErrorStates,
  waitForReadyDeployment,
} from '@/dev/release/wait-for-vercel-deployment.mjs';

const CURRENT_SHA = '74caa4bab501458e80117b7eef0a91ed4f79552e';
const PREVIOUS_SHA = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

type DeploymentMetaFixture = Record<string, unknown> & {
  githubCommitSha: string;
  githubCommitRef: string;
};

// Mirrors the Vercel deployment fields exercised by the production verifier helpers.
interface DeploymentFixture extends Record<string, unknown> {
  uid: string;
  url: string;
  createdAt: number;
  target: string | null;
  readyState: string;
  meta: DeploymentMetaFixture;
}

function makeDeployment(overrides: Record<string, unknown> = {}): DeploymentFixture {
  const metaOverrides =
    overrides.meta && typeof overrides.meta === 'object' ? (overrides.meta as Record<string, unknown>) : {};

  return {
    uid: 'dpl_default',
    url: 'equipqr-default.vercel.app',
    createdAt: 100,
    target: 'production',
    readyState: 'READY',
    meta: {
      githubCommitSha: CURRENT_SHA,
      githubCommitRef: 'main',
      ...metaOverrides,
    },
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('pickReadyDeployment and terminalErrorStates', () => {
  it('waits when a newer post-sync redeploy for the same sha is still BUILDING even if the pre-sync deployment is READY', () => {
    const stalePreSync = makeDeployment({
      uid: 'dpl_pre_sync',
      createdAt: 100,
      readyState: 'READY',
    });
    const postSyncRedeploy = makeDeployment({
      uid: 'dpl_post_sync',
      createdAt: 200,
      readyState: 'BUILDING',
    });

    expect(pickReadyDeployment([stalePreSync, postSyncRedeploy], CURRENT_SHA, 'main')).toBeNull();
    expect(terminalErrorStates([stalePreSync, postSyncRedeploy], CURRENT_SHA, 'main')).toEqual([]);

    const readyRedeploy = makeDeployment({
      uid: 'dpl_post_sync',
      createdAt: 200,
      readyState: 'READY',
    });
    expect(pickReadyDeployment([stalePreSync, readyRedeploy], CURRENT_SHA, 'main')).toMatchObject({
      uid: 'dpl_post_sync',
    });
  });

  it('ignores an older CANCELED deployment when superseded by a newer redeploy', () => {
    const canceledPreSync = makeDeployment({
      uid: 'dpl_canceled',
      createdAt: 100,
      readyState: 'CANCELED',
    });
    const buildingRedeploy = makeDeployment({
      uid: 'dpl_redeploy',
      createdAt: 200,
      readyState: 'BUILDING',
    });

    expect(terminalErrorStates([canceledPreSync, buildingRedeploy], CURRENT_SHA, 'main')).toEqual([]);
  });
});

describe('waitForReadyDeployment', () => {
  const options = {
    token: 'test-token', projectId: 'prj_123', teamId: 'team_123', sha: CURRENT_SHA,
    branch: 'main', expectedId: 'dpl_staged',
  };
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('waits through list lag for the exact production rebuild even when the same SHA is already ready', async () => {
    vi.useFakeTimers();
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const stale = makeDeployment({ uid: 'dpl_old' });
    const staged = makeDeployment({ uid: 'dpl_staged' });
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(jsonResponse({}, 429))
      .mockResolvedValueOnce(jsonResponse({ deployments: [stale] }))
      .mockResolvedValueOnce(jsonResponse({ deployments: [stale, { ...staged, target: null }] }))
      .mockResolvedValueOnce(jsonResponse({ deployments: [stale, { ...staged, readyState: 'BUILDING' }] }))
      .mockResolvedValueOnce(jsonResponse({ deployments: [stale, staged] }));
    const result = waitForReadyDeployment({ ...options, fetchImpl });
    await vi.runAllTimersAsync();
    expect(await result).toEqual(staged);
    expect(fetchImpl).toHaveBeenCalledTimes(5);
  });

  it('fails on a canceled rebuild even when another deployment is ready', async () => {
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const fetchImpl = vi.fn().mockResolvedValueOnce(jsonResponse({
      deployments: [makeDeployment(), makeDeployment({ uid: 'dpl_staged', readyState: 'CANCELED' })],
    }));
    await expect(waitForReadyDeployment({ ...options, fetchImpl })).rejects.toThrow('CANCELED');
  });
});

describe('isAlreadyProductionPromoteOutput', () => {
  it('recognises the Vercel 409 for a deployment that is already in production', () => {
    expect(
      isAlreadyProductionPromoteOutput(
        'Error: The provided deploymentId (dpl_69nnjKLsRAErii8r1C3MKJ4UHcDE) is already the current production deployment. (409)',
      ),
    ).toBe(true);
  });

  it('does not treat other promote failures as success', () => {
    expect(isAlreadyProductionPromoteOutput('Error: Deployment not found. (404)')).toBe(false);
    expect(isAlreadyProductionPromoteOutput('')).toBe(false);
  });
});

describe('pickProductionDeployment', () => {
  it('prefers the newest production deployment on the requested branch', () => {
    const previewCandidate = makeDeployment({
      uid: 'dpl_preview',
      target: null,
      createdAt: 300,
    });
    const otherBranchProduction = makeDeployment({
      uid: 'dpl_other_branch',
      createdAt: 200,
      meta: { githubCommitSha: PREVIOUS_SHA, githubCommitRef: 'release/hotfix' },
    });
    const currentProduction = makeDeployment({
      uid: 'dpl_current',
      createdAt: 250,
    });

    expect(
      pickProductionDeployment([previewCandidate, otherBranchProduction, currentProduction], 'main'),
    ).toMatchObject({ uid: 'dpl_current' });
  });
});

describe('evaluateProductionDeployment', () => {
  it('passes when the current production deployment already matches the requested sha', () => {
    const result = evaluateProductionDeployment({
      deployment: makeDeployment({ uid: 'dpl_current' }),
      sha: CURRENT_SHA,
    });

    expect(result).toEqual({ ok: true, detail: '' });
  });

  it('fails when the current production deployment points at the wrong sha', () => {
    const result = evaluateProductionDeployment({
      deployment: makeDeployment({
        uid: 'dpl_old',
        meta: { githubCommitSha: PREVIOUS_SHA, githubCommitRef: 'main' },
      }),
      sha: CURRENT_SHA,
    });

    expect(result.ok).toBe(false);
    expect(result.detail).toContain('commit mismatch');
    expect(result.detail).toContain(CURRENT_SHA.slice(0, 7));
    expect(result.detail).toContain(PREVIOUS_SHA.slice(0, 7));
  });

  it('fails when the production deployment is not ready yet', () => {
    const result = evaluateProductionDeployment({
      deployment: makeDeployment({
        uid: 'dpl_building',
        readyState: 'BUILDING',
      }),
      sha: CURRENT_SHA,
    });

    expect(result.ok).toBe(false);
    expect(result.detail).toContain('not READY');
  });
});

describe('verifyProductionDeployment', () => {
  beforeEach(() => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('verifies the production deployment discovered from the project instead of the pre-promote deployment id', async () => {
    const oldProduction = makeDeployment({
      uid: 'dpl_old',
      createdAt: 100,
      meta: { githubCommitSha: PREVIOUS_SHA, githubCommitRef: 'main' },
    });
    const promotedProduction = makeDeployment({
      uid: 'dpl_promoted',
      url: 'equipqr-promoted.vercel.app',
      createdAt: 200,
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ deployments: [oldProduction] }))
      .mockResolvedValueOnce(jsonResponse({ deployments: [oldProduction, promotedProduction] }))
      .mockResolvedValueOnce(jsonResponse({ deploymentId: 'dpl_old', projectId: 'prj_123' }))
      .mockResolvedValueOnce(jsonResponse({ deployments: [oldProduction, promotedProduction] }))
      .mockResolvedValueOnce(jsonResponse({ deploymentId: 'dpl_promoted', projectId: 'prj_123' }));

    vi.stubGlobal('fetch', fetchMock);

    await expect(
      verifyProductionDeployment({
        token: 'vercel-token',
        teamId: 'team_123',
        projectId: 'prj_123',
        branch: 'main',
        sha: CURRENT_SHA,
        verifyTimeoutMs: 5000,
        fetchTimeoutMs: 100,
        pollIntervalMs: 0,
      }),
    ).resolves.toBe(true);

    expect(fetchMock).toHaveBeenCalledTimes(5);
    const aliasUrl = new URL(String(fetchMock.mock.calls[2][0]));
    expect(aliasUrl.pathname).toBe('/v4/aliases/equipqr.app');
    expect(aliasUrl.searchParams.get('teamId')).toBe('team_123');

    const requestUrl = new URL(String(fetchMock.mock.calls[0][0]));
    expect(requestUrl.pathname).toBe('/v7/deployments');
    expect(requestUrl.searchParams.get('target')).toBe('production');
    expect(requestUrl.searchParams.get('projectId')).toBe('prj_123');
    expect(requestUrl.searchParams.get('teamId')).toBe('team_123');
    expect(requestUrl.searchParams.get('branch')).toBeNull();
  });
});
