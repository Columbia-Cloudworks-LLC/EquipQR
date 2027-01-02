import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hasServerMaterial, verifyClientBuild } from '../../dev/ci/check-client-build.mjs';

test('only browser authority can appear in a build', () => {
  const synthetic = role => 'eyJ0eXAiOiJ0ZXN0In0.' + Buffer.from(JSON.stringify({ role })).toString('base64url') + '.inert';
  assert.equal(hasServerMaterial(synthetic('anon')), false);
  assert.equal(hasServerMaterial(synthetic('service_role')), true);
  assert.equal(hasServerMaterial('sb_secret_' + 'x'.repeat(32)), true);
});

test('a nested source map blocks publishing without disclosing its contents', t => {
  const root = mkdtempSync(join(tmpdir(), 'client-artifact-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.throws(() => verifyClientBuild(root), /Missing client/);
  writeFileSync(join(root, 'index.html'), 'shell');
  mkdirSync(join(root, 'assets'));
  verifyClientBuild(root);
  writeFileSync(join(root, 'assets', 'chunk.js.map'), 'EQUIPQR_BUILD_ONLY_SENTINEL');
  assert.throws(() => verifyClientBuild(root), { message: 'Server-only material in client build. Deployment blocked.' });
});
