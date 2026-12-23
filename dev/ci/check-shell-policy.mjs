import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';

export function checkShell(html) {
  const document = new JSDOM(html).window.document;
  let entry = false;
  for (const script of document.scripts) {
    if (script.type === 'application/ld+json' && !script.src) {
      JSON.parse(script.textContent);
      continue;
    }
    if (!/^\/assets\/[\w.-]+\.js$/.test(script.getAttribute('src') ?? '') || script.textContent.trim()) {
      throw new Error('Only bundled application scripts are allowed in the HTML shell');
    }
    entry ||= script.type === 'module';
  }
  if (!entry || Array.from(document.querySelectorAll('*')).some(el =>
    el.getAttributeNames().some(name => /^on/i.test(name)))) throw new Error('Invalid application shell');
}

// Inspect browser-local securitypolicyviolation events during provider smoke tests.
// No remote report collector. Page URLs can contain invitation and check-in tokens.
export async function checkRoutes(origin, request = fetch) {
  for (const path of ['/dashboard', '/auth', '/invitation/probe', '/qr/equipment/probe']) {
    const response = await request(new URL(path, origin), { redirect: 'error' });
    const get = key => response.headers.get(key) ?? '';
    const trial = get('content-security-policy-report-only');
    if (!response.ok || !get('content-security-policy').includes("script-src-attr 'none'") ||
      !get('permissions-policy').includes('camera=(self)') ||
      !trial.includes("script-src 'self'") || trial.includes("'unsafe-inline'")) {
      throw new Error('Unexpected browser security headers on ' + path);
    }
    checkShell(await response.text());
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const file of ['dist/index.html', 'dist/app-shell.html']) checkShell(readFileSync(file, 'utf8'));
  if (process.argv[2]) await checkRoutes(process.argv[2]);
  console.log('Application script policy passed');
}
