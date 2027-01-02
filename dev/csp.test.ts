import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { buildCsp, buildCandidateCsp, buildReportOnlyCsp, extractCspFromVercelConfig } from './csp';

describe('csp', () => {
  it('tests external scripts without sending invitation or QR URLs to a collector', () => {
    const config = JSON.parse(readFileSync(join(process.cwd(), 'vercel.json'), 'utf8'));
    const headers = config.headers.find((h: { source: string }) => h.source === '/(.*)').headers;
    const trial = headers.find((h: { key: string }) => h.key === 'Content-Security-Policy-Report-Only').value;
    expect(trial).toBe(buildReportOnlyCsp());
    expect(trial.split('; ')).toEqual([
      "script-src 'self' 'wasm-unsafe-eval' https://challenges.cloudflare.com https://maps.googleapis.com https://apis.google.com https://accounts.google.com https://*.gstatic.com https://*.clarity.ms https://www.googletagmanager.com",
      "worker-src 'self' blob:",
      'report-to csp-local',
    ]);
    const [scripts, workers] = trial.split('; ');
    const candidate = buildCandidateCsp().split('; ');
    expect(candidate).toContain(workers);
    expect(candidate).toEqual(buildCsp().split('; ').map((rule) =>
      rule.startsWith('script-src ') ? scripts : rule
    ));
    expect(trial).not.toContain("'unsafe-inline'");
    expect(trial).not.toContain('report-uri');
    expect(trial).not.toContain('https://*.googleapis.com');
    for (const origin of ['https://maps.googleapis.com', 'https://accounts.google.com', 'https://challenges.cloudflare.com']) {
      expect(trial).toContain(origin);
    }
    expect(buildCsp()).toContain("object-src 'none'");
    expect(buildCsp()).toContain("script-src-attr 'none'");
  });

  it('vercel.json Content-Security-Policy matches buildCsp() production output', () => {
    const vercelPath = join(process.cwd(), 'vercel.json');
    const config = JSON.parse(readFileSync(vercelPath, 'utf-8')) as {
      headers?: { source: string; headers: { key: string; value: string }[] }[];
    };

    const vercelCsp = extractCspFromVercelConfig(config);
    expect(vercelCsp).toBeDefined();
    expect(vercelCsp).toBe(buildCsp());
  });

  it('buildCsp({ dev: true }) adds localhost allowances for the Vite dev server', () => {
    const devCsp = buildCsp({ dev: true });

    expect(devCsp).toContain('http://localhost:*');
    expect(devCsp).toContain('http://127.0.0.1:*');
    expect(devCsp).toContain('ws://localhost:*');
    expect(devCsp).toContain('wss://localhost:*');
    expect(devCsp).not.toBe(buildCsp());
  });

  it('production CSP omits unsafe-eval while dev CSP includes it for Vite HMR', () => {
    const productionCsp = buildCsp();
    const devCsp = buildCsp({ dev: true });

    expect(productionCsp).not.toContain(" 'unsafe-eval'");
    expect(devCsp).toContain(" 'unsafe-eval'");
  });

  it('production and dev CSP allow WASM compilation for Google Maps vector basemap', () => {
    const productionCsp = buildCsp();
    const devCsp = buildCsp({ dev: true });

    expect(productionCsp).toContain("'wasm-unsafe-eval'");
    expect(devCsp).toContain("'wasm-unsafe-eval'");
  });

  it('production and dev CSP allow HIBP password range checks', () => {
    const productionCsp = buildCsp();
    const devCsp = buildCsp({ dev: true });

    expect(productionCsp).toContain('https://api.pwnedpasswords.com');
    expect(devCsp).toContain('https://api.pwnedpasswords.com');
  });

  it('production CSP allows the Google Analytics 4 tag and collection endpoints', () => {
    const directives = buildCsp().split('; ');
    const scriptSrc = directives.find((d) => d.startsWith('script-src '));
    const connectSrc = directives.find((d) => d.startsWith('connect-src '));

    expect(scriptSrc).toContain('https://www.googletagmanager.com');
    expect(connectSrc).toContain('https://www.google-analytics.com');
    expect(connectSrc).toContain('https://*.google-analytics.com');
    expect(connectSrc).toContain('https://*.analytics.google.com');
  });

  it('production CSP sets frame-ancestors self', () => {
    expect(buildCsp()).toContain("frame-ancestors 'self'");
  });
});
