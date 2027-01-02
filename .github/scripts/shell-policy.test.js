import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkRoutes, checkShell } from '../../dev/ci/check-shell-policy.mjs';

const shell = '<script type="module" src="/assets/app.js"></script>';
test('shell rejects unexpected executable content', () => {
  checkShell(shell);
  assert.throws(() => checkShell(shell + '<script>/* placeholder */</script>'));
  assert.throws(() => checkShell(shell + '<div onload=""></div>'));
});
test('four entry routes require camera access and both policies', async () => {
  const config = JSON.parse(readFileSync('vercel.json', 'utf8'));
  const headers = config.headers.find(h => h.source === '/(.*)').headers.map(h => [h.key, h.value]);
  const seen = [];
  await checkRoutes('https://example.invalid', async url => {
    seen.push(url.pathname);
    return new Response(shell, { headers });
  });
  assert.equal(new Set(seen).size, 4);
  for (const [key, source] of [
    ['Content-Security-Policy', " 'unsafe-eval'"],
    ['Content-Security-Policy-Report-Only', ' https://*.googleapis.com'],
  ]) {
    const drift = new Headers(headers);
    drift.set(key, drift.get(key).replace("script-src 'self'", "script-src 'self'" + source));
    await assert.rejects(checkRoutes('https://example.invalid', async () =>
      new Response(shell, { headers: drift })), /Unexpected browser security headers/);
  }
  await assert.rejects(checkRoutes('https://example.invalid', async () => new Response(shell)));
});
