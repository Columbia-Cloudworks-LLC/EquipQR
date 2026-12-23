// Exercise the built SPA with the proposed script restriction in a fresh browser.
// All requests are intercepted. Vendor scripts are inert fixtures. Real connected
// account checks are a separate release requirement.
import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from '@playwright/test';
import { buildCandidateCsp } from './csp.ts';

const origin = 'https://equipqr.invalid';
const policy = buildCandidateCsp();
const providers = [
  'js.hcaptcha.com', 'maps.googleapis.com', 'maps.gstatic.com', 'apis.google.com',
  'accounts.google.com', 'www.clarity.ms', 'www.googletagmanager.com',
];
const denied = ['js.sentry-cdn.com', 'docs.googleapis.com'];

async function check(engine) {
  const browser = await engine.launch({
    executablePath: engine === webkit ? process.env.PLAYWRIGHT_WEBKIT_EXECUTABLE_PATH : undefined,
  });
  try {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const errors = [];
    let googleHandoff = false;
    const isCaptchaSdk = request => {
      const url = new URL(request.url());
      return request.resourceType() === 'script' && url.origin === 'https://js.hcaptcha.com'
        && url.pathname === '/1/api.js';
    };
    await context.routeWebSocket('**/*', socket => socket.close());
    await context.route('**/*', route => {
      const request = route.request();
      const url = new URL(request.url());
      if (isCaptchaSdk(request)) {
        return route.fulfill({ contentType: 'text/javascript', body: '/* hCaptcha fixture */' });
      }
      if (request.isNavigationRequest() && url.pathname === '/auth/v1/authorize') {
        googleHandoff = url.searchParams.get('provider') === 'google'
          && url.searchParams.get('redirect_to') === origin + '/auth';
        return route.fulfill({ contentType: 'text/html', body: 'OAuth handoff' });
      }
      if (url.origin === origin) {
        if (url.protocol === 'blob:') return route.continue();
        if (request.isNavigationRequest()) {
          return route.fulfill({
            path: url.pathname === '/' ? 'dist/index.html' : 'dist/app-shell.html',
            headers: { 'Content-Security-Policy': policy },
          });
        }
        if (/^\/assets\/[\w.-]+$/.test(url.pathname)) {
          return route.fulfill({ path: 'dist' + url.pathname });
        }
      }
      // Serve identical successful scripts even for the removed origins. The
      // browser's own policy must prevent them from loading.
      if (request.resourceType() === 'script' && url.pathname === '/fixture.js') {
        return route.fulfill({ contentType: 'text/javascript', body: '/* fixture */' });
      }
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', () => errors.push('uncaught browser error'));
    await page.exposeFunction('reportDirective', name => errors.push(name));
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', event => {
        // Avoid logging blocked URLs, query strings or source samples.
        if (event.effectiveDirective.startsWith('script-src') || event.effectiveDirective === 'worker-src') {
          void window.reportDirective(event.effectiveDirective);
        }
      });
    });

    const button = name => page.getByRole('button', { name, exact: true });
    await page.goto(origin + '/');
    const decline = page.getByRole('button', { name: /^(Essential Only|Reject)$/ });
    await decline.click();
    await decline.waitFor({ state: 'hidden' });
    await page.goto(origin + '/auth?tab=signin');
    await button('Login with Email & Password').click();
    await page.locator('#signin-email').waitFor();
    await button('Back to Google login').click();
    await button('Create an account').click();
    // CI supplies the vendor's test key. Require each form to request the SDK
    // from a fresh document, with no real challenge or form submission.
    const requireCaptcha = process.argv.includes('--require-hcaptcha');
    await Promise.all([
      requireCaptcha && page.waitForRequest(isCaptchaSdk),
      button('Sign up with email').click(),
    ]);
    await page.locator('#signup-email').waitFor();
    if (requireCaptcha) {
      await Promise.all([
        page.waitForRequest(isCaptchaSdk),
        page.goto(origin + '/privacy-request'),
      ]);
      console.log(engine.name(), 'requested hCaptcha for signup and privacy requests');
    }
    await page.goto(origin + '/auth?tab=signin');
    await button('Login with Google').click();
    await page.getByText('OAuth handoff', { exact: true }).waitFor();
    assert(googleHandoff, 'Expected Google authorization with a same-origin return');
    assert.deepEqual(errors, [], 'Unexpected auth script or worker violations');

    // Use a separate document for intentional negative checks.
    const probe = await context.newPage();
    await probe.goto(origin + '/auth');
    await probe.getByRole('button', { name: 'Login with Google' }).waitFor();
    const results = await probe.evaluate(async hosts => {
      const loaded = await Promise.all(hosts.map(host => new Promise(resolve => {
        const script = document.createElement('script');
        script.onload = () => resolve(true);
        script.onerror = () => resolve(false);
        script.src = 'https://' + host + '/fixture.js';
        document.head.append(script);
      })));
      const marker = document.createElement('script');
      marker.textContent = 'document.documentElement.dataset.inlineRan = "true"';
      document.head.append(marker);
      const url = URL.createObjectURL(new Blob(['postMessage(true)'], { type: 'text/javascript' }));
      const worker = new Worker(url);
      const workerRan = await new Promise(resolve => {
        worker.onmessage = event => resolve(event.data);
        worker.onerror = () => resolve(false);
        setTimeout(() => resolve(false), 5000);
      });
      worker.terminate();
      URL.revokeObjectURL(url);
      return { loaded, inline: !!document.documentElement.dataset.inlineRan, workerRan };
    }, [...providers, ...denied]);
    assert.deepEqual(results.loaded, [...providers.map(() => true), ...denied.map(() => false)]);
    assert.equal(results.inline, false);
    assert.equal(results.workerRan, true);
    console.log(engine.name(), 'passed auth UI, Google handoff, script restrictions and blob worker');
  } finally {
    await browser.close();
  }
}

for (const engine of process.argv.includes('--all') ? [chromium, firefox, webkit] : [chromium]) {
  await check(engine);
}
