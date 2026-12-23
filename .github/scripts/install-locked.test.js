import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const runner = resolve('dev/ci/install-locked.sh');
const workflow = name => readFileSync('.github/workflows/' + name + '.yml', 'utf8');

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'equipqr-lock-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const put = (file, value) => writeFileSync(join(cwd, file), value, { mode: 0o700 });
  const git = (...args) => execFileSync('git', args, { cwd });
  git('init', '-q');
  put('package.json', '{"name":"fixture","version":"1.0.0"}');
  put('package-lock.json', '{"lockfileVersion":3,"packages":{}}');
  git('add', 'package.json', 'package-lock.json');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'fixture');
  put('sleep', '#!/bin/sh\nexit 0\n');
  return {
    run(script) {
      put('npm', '#!/bin/sh\necho "$*" >> calls\n' + script);
      const result = spawnSync('bash', [runner], {
        cwd, env: { ...process.env, PATH: cwd + ':' + process.env.PATH }, encoding: 'utf8',
      });
      const calls = readFileSync(join(cwd, 'calls'), 'utf8').trim().split('\n');
      assert.ok(calls.every(call => call === 'ci --prefer-offline --no-audit'));
      return [result.status, calls.length];
    },
  };
}

test('retries a transient error with the same npm ci inputs', t => {
  assert.deepEqual(fixture(t).run('test "$(wc -l < calls)" -gt 1'), [0, 2]);
});

test('never regenerates the lockfile on repeated install failure', t => {
  assert.deepEqual(fixture(t).run('exit 27'), [27, 3]);
});

test('a changed lockfile stops the job before another attempt', t => {
  assert.deepEqual(fixture(t).run('echo changed >> package-lock.json\nexit 27'), [1, 1]);
});

test('all install jobs and the release use the lockfile, and the audit blocks release', () => {
  const ci = workflow('ci');
  assert.equal(ci.match(/run: bash dev\/ci\/install-locked\.sh/g)?.length, 7);
  assert.doesNotMatch(ci, /--package-lock-only|rm .*package-lock\.json|npx npm-audit-ci/);
  const scriptJob = ci.split('  edge-and-script-tests:\n')[1].split('\n  test:\n')[0];
  assert.match(scriptJob, /install-locked\.sh --ignore-scripts[\s\S]+npm run test:gh-scripts/);
  const production = workflow('production-release-readiness');
  assert.match(production, /production-release-readiness:\s+needs: locked-dependencies/);
  const verify = production.split('  locked-dependencies:\n')[1].split('  production-release-readiness:\n')[0];
  assert.match(verify, /install-locked\.sh --ignore-scripts/);
  assert.match(verify, /npm audit --audit-level=moderate/);
  assert.doesNotMatch(verify, /continue-on-error|secrets\.|environment: production/);
});

test('pinned OSV workflows compare PRs and preserve blocking results plus SARIF', () => {
  const osv = workflow('osv-scanner');
  assert.doesNotMatch(osv, /continue-on-error/);
  assert.match(osv, /osv-scanner-reusable-pr\.yml@[a-f0-9]{40}/);
  assert.match(osv, /osv-scanner-reusable\.yml@[a-f0-9]{40}/);
  for (const option of ['upload-sarif', 'fail-on-vuln']) {
    assert.equal(osv.split(option + ': true').length - 1, 2);
  }
});
