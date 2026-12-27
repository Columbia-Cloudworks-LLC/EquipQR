// Exercise the built SPA with the proposed script restriction in a fresh browser.
// All requests are intercepted. Vendor scripts are inert fixtures. Real connected
// account checks are a separate release requirement.
import { formFixtures, fixtureScript, fillFixture } from './turnstile-fixtures.mjs';
import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from '@playwright/test';
import { buildCandidateCsp } from './csp.ts';

const origin = 'https://equipqr.invalid';
const policy = buildCandidateCsp();
const providers = [
  'challenges.cloudflare.com', 'maps.googleapis.com', 'maps.gstatic.com', 'apis.google.com',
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
    const submissions = [];
    let googleHandoff = false;
    const isCaptchaSdk = request => {
      const url = new URL(request.url());
      return request.resourceType() === 'script' && url.origin === 'https://challenges.cloudflare.com'
        && url.pathname === '/turnstile/v0/api.js';
    };
    await context.routeWebSocket('**/*', socket => socket.close());
    await context.route('**/*', route => {
      const request = route.request();
      const url = new URL(request.url());
      if (isCaptchaSdk(request)) {
        return route.fulfill({ contentType: 'text/javascript', body: fixtureScript });
      }
      // No test submission is allowed to reach a live backend.
      const endpoint = url.pathname.split('/').pop();
      if (url.hostname === 'api.pwnedpasswords.com') {
        return route.fulfill({ body: '00000000000000000000000000000000000:0', headers: { 'Access-Control-Allow-Origin': '*' } });
      }
      if (url.pathname.startsWith('/functions/v1/') || (url.pathname.startsWith('/auth/v1/') && endpoint !== 'authorize')) {
        const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
        if (request.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 });
        if (request.method() !== 'POST') return route.abort();
        const body = request.postDataJSON();
        if (body.action === 'load' && Object.hasOwn(formFixtures, endpoint)) {
          return route.fulfill({ headers, json: formFixtures[endpoint] });
        }
        if (Object.hasOwn(formFixtures, endpoint)) {
          assert.equal(body.revision, formFixtures[endpoint].revision, endpoint + ' must submit the displayed revision');
        }
        const token = body.gotrue_meta_security?.captcha_token ?? body.captchaToken;
        submissions.push({ endpoint, token });
        return route.fulfill({ status: 400, headers, json: { error: 'Simulated rejection', message: 'Simulated rejection' } });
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
    context.setDefaultTimeout(15000);
    const monitor = async page => {
      page.on('pageerror', () => errors.push('uncaught browser error'));
      await page.exposeFunction('reportDirective', name => errors.push(name));
      await page.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', event => {
          // Avoid logging blocked URLs, query strings or source samples.
          if (event.effectiveDirective.startsWith('script-src') || event.effectiveDirective === 'worker-src' ||
              event.effectiveDirective === 'frame-src') {
            void window.reportDirective(event.effectiveDirective);
          }
        });
      });
    };
    // Keep the landing page's startup navigation separate from the auth checks.
    const landing = await context.newPage();
    await monitor(landing);
    await landing.goto(origin + '/');
    const decline = landing.getByRole('button', { name: /^(Essential Only|Reject)$/ });
    await decline.click();
    await decline.waitFor({ state: 'hidden' });
    await landing.close();
    const page = await context.newPage();
    await monitor(page);

    const button = name => page.getByRole('button', { name, exact: true });
    const requireTurnstile = process.argv.includes('--require-turnstile');
    const navigate = async action => {
      if (action === 'signup' || action === 'login') {
        await page.goto(origin + '/auth?tab=signin');
        if (action === 'login') return button('Login with Email & Password').click();
        await button('Create an account').click();
        return button('Sign up with email').click();
      }
      const path = action === 'privacy_request' ? 'privacy-request' : 'qr/' + action.replaceAll('_', '-') + '/' + 'a'.repeat(64);
      await page.goto(origin + '/' + path);
    };
    if (requireTurnstile) {
      const surfaces = {
        login: 'token', signup: 'signup', privacy_request: 'submit-privacy-request',
        operator_check_in: 'operator-check-in', quick_form: 'quick-form',
      };
      for (const [action, endpoint] of Object.entries(surfaces)) {
        console.log(engine.name(), 'checking', action);
        await Promise.all([page.waitForRequest(isCaptchaSdk), navigate(action)]);
        const verify = button('Verify ' + action);
        await verify.waitFor();
        const submit = await fillFixture(page, action);
        assert(await submit.isDisabled(), action + ' must require a challenge');
        await verify.click();
        // Resizing across Turnstile's minimum width must replace the challenge
        // without carrying the previous widget's token into the new layout.
        await page.setViewportSize({ width: 320, height: 800 });
        await page.locator('[data-fixture-size="compact"]').waitFor();
        assert(await submit.isDisabled(), action + ' must clear the replaced challenge');
        await verify.click();
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.locator('[data-fixture-size="flexible"]').waitFor();
        assert(await submit.isDisabled(), action + ' must clear the compact challenge');
        await verify.click();
        await button('Expire ' + action).click();
        assert(await submit.isDisabled(), action + ' must reject an expired token');
        await verify.click();
        await button('Reject ' + action).click();
        assert(await submit.isDisabled(), action + ' must invalidate a failed challenge');
        await button('Retry verification').click();
        assert.equal(await page.locator('html').getAttribute('data-challenge-reset'), 'true');
        await verify.click();
        const original = await verify.elementHandle();
        await Promise.all([
          page.waitForRequest(req => req.method() === 'POST' && new URL(req.url()).pathname.endsWith('/' + endpoint)),
          submit.click(),
        ]);
        await original.waitForElementState('hidden');
        if (action === 'login') {
          const reopen = button('Login with Email & Password');
          await verify.or(reopen).first().waitFor();
          if (await reopen.isVisible()) await reopen.click();
        }
        await verify.waitFor();
        assert.deepEqual(submissions.shift(), { endpoint, token: 'fixture-' + action });
        assert(await submit.isDisabled(), action + ' must clear a consumed token');
      }
      assert.equal(submissions.length, 0);
    } else {
      await navigate('login');
      await page.locator('#signin-email').waitFor();
      await button('Back to Google login').click();
      await button('Create an account').click();
      await button('Sign up with email').click();
      await page.locator('#signup-email').waitFor();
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
