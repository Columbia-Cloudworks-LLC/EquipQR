import { test, expect } from '@playwright/test';
import { evidenceScreenshot, evidencePause } from './shared/evidence-helpers';
import { startDocsDistCspServer, type DocsCspServer } from './shared/docs-csp-server';

/**
 * Issue #1147 — equipqr.info served a front page whose links, theme toggle,
 * and hero button did nothing because the production CSP (script-src 'self')
 * blocked the inline scripts VitePress needs to hydrate. The site also had no
 * EquipQR branding (no nav logo, no hero logo, favicon 404).
 *
 * Issue #1158 — the sha256-hash CSP from #1147 drifted as soon as any doc page
 * changed (VitePress regenerates its inline __VP_HASH_MAP__ bootstrap), because
 * Vercel serves headers from the committed vercel.json, not the build output.
 * The build now externalizes all inline scripts to /assets/inline.*.js
 * (dev/docs/externalize-docs-inline-scripts.mjs) so the CSP stays a static
 * script-src 'self' that can never drift.
 *
 * Issue #1358 — VitePress theme mirrors shop tokens from the app,
 * force-dark appearance (no light toggle), EquipQR (+ Help) wordmark, and
 * Open App as a primary CTA so the help center reads as the same product family.
 *
 * This spec serves the built docs through the exact CSP shipped in
 * docs/vercel.json and proves hydration, navigation, branding assets, and
 * #1358 design-system alignment under that policy.
 */
test.describe.serial('Help Center CSP hydration and branding @pr-evidence', () => {
  const isPreview = process.env.VERCEL_GIT_COMMIT_REF === 'preview';
  const appOrigin = isPreview ? 'https://preview.equipqr.app' : 'https://equipqr.app';
  let docsServer: DocsCspServer;
  const cspViolations: string[] = [];

  test.beforeAll(async () => {
    docsServer = await startDocsDistCspServer();
  });

  test.afterAll(async () => {
    await docsServer?.close();
  });

  test('homepage hydrates under production CSP with EquipQR branding', async ({ page }) => {
    page.on('console', (message) => {
      if (message.type() === 'error' && /content security policy/i.test(message.text())) {
        cspViolations.push(message.text());
      }
    });

    await page.goto(`${docsServer.baseUrl}/`);

    // Hydration proof: VitePress site data (an inline script the old CSP
    // blocked) must be present and the Vue app must have mounted.
    await page.waitForFunction(() => {
      const app = document.querySelector('#app') as (Element & { __vue_app__?: unknown }) | null;
      return Boolean(app?.__vue_app__);
    });

    // Branding proof: nav logo + hero logo render from /eqr-logo/icon.svg.
    const navLogo = page.locator('.VPNavBarTitle img.logo');
    await expect(navLogo).toBeVisible();
    await expect(navLogo).toHaveAttribute('src', /eqr-logo\/icon\.svg/);
    await expect(page.locator('.help-hero img').first()).toBeVisible();

    // #1358 — product wordmark (EquipQR), not "EquipQR Help" as primary title.
    await expect(page.locator('.VPNavBarTitle .title')).toContainText('EquipQR');
    await expect(page.locator('.help-hero .eyebrow')).toHaveText(/EquipQR/i);
    await expect(page.locator('html')).toHaveClass(/dark/);

    // Assert the source shop token (stable HSL components).
    const eqrPrimary = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--eqr-primary').trim(),
    );
    expect(eqrPrimary).toBe('43.3 100% 54.9%');

    // Brand button resolves --vp-c-brand-1 / --eqr-primary (browser HSL→RGB may vary slightly).
    const brandColors = await page.locator('.VPButton.brand').first().evaluate((el) => {
      const actual = getComputedStyle(el).backgroundColor;
      const primary = getComputedStyle(document.documentElement)
        .getPropertyValue('--eqr-primary')
        .trim();
      const probe = document.createElement('div');
      probe.style.backgroundColor = `hsl(${primary})`;
      document.body.appendChild(probe);
      const expected = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return { actual, expected };
    });
    expect(brandColors.actual).toBe(brandColors.expected);

    // Open App CTA uses primary button treatment (desktop menu or mobile screen).
    const openAppDesktop = page.locator(`.VPNavBarMenuLink[href="${appOrigin}"]`);
    const openAppMobile = page.locator(`.VPNavScreenMenuLink[href="${appOrigin}"]`);
    await expect(page.locator('.help-home .support a').first()).toHaveAttribute('href', appOrigin + '/dashboard/support');
    if (isPreview) {
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    }
    if (await openAppDesktop.isVisible()) {
      await expect(openAppDesktop).toHaveCSS('font-weight', /^(600|bold)$/);
    } else {
      await page.locator('.VPNavBarHamburger').click();
      await expect(openAppMobile).toBeVisible();
      await expect(openAppMobile).toHaveCSS('font-weight', /^(600|bold)$/);
      // Close the screen so later homepage screenshots stay clean.
      await page.locator('.VPNavBarHamburger').click();
    }

    await evidencePause(page, 600);
    const brand = page.getByRole('link', { name: /equipqr/i }).first();
    await expect(brand).toBeVisible();
    await evidenceScreenshot(page, '01-homepage-branded-and-hydrated', { target: navLogo });

    expect(cspViolations).toEqual([]);
  });

  test('favicon and logo assets are served', async ({ request }) => {
    const favicon = await request.get(`${docsServer.baseUrl}/favicon.ico`);
    expect(favicon.status()).toBe(200);

    const logo = await request.get(`${docsServer.baseUrl}/eqr-logo/icon.svg`);
    expect(logo.status()).toBe(200);
    expect(logo.headers()['content-type']).toContain('image/svg+xml');
  });

  test('feature cards, hero button, and force-dark chrome work under production CSP', async ({
    page,
  }) => {
    await page.goto(`${docsServer.baseUrl}/`);

    // "Get oriented" feature card — the exact dead link from issue #1147.
    // Check the category destination directly.
    await page.locator('a.topic-link[href="/product/how-to/get-started/"]').click();
    await expect(page).toHaveURL(/\/product\/how-to\/get-started\/$/);
    await expect(page.getByRole('heading', { name: /get started/i }).first()).toBeVisible();
    await evidencePause(page, 600);
    await evidenceScreenshot(page, '02-get-oriented-card-navigates', {
      target: page.getByRole('heading', { name: /get started/i }).first(),
    });

    // Hero call-to-action from the homepage.
    await page.goto(`${docsServer.baseUrl}/`);
    await page.getByRole('link', { name: 'Browse Help Center' }).click();
    await expect(page).toHaveURL(/\/product\/$/);
    await expect(page.locator('.vp-doc a', { hasText: 'Open EquipQR' })).toHaveAttribute('href', appOrigin);
    await expect(
      page.getByRole('heading', { name: /equipqr help center/i }).first(),
    ).toBeVisible();
    await evidencePause(page, 600);
    await evidenceScreenshot(page, '03-browse-help-center-navigates', {
      target: page.getByRole('heading', { name: /equipqr help center/i }).first(),
    });

    // force-dark: appearance switch is not offered (shop is dark-only).
    await expect(page.locator('.VPSwitchAppearance')).toHaveCount(0);
    await expect(page.locator('html')).toHaveClass(/dark/);
    const helpCenterHeading = page
      .getByRole('heading', { name: /equipqr help center/i })
      .first();
    await expect(helpCenterHeading).toBeVisible();
    await evidencePause(page, 600);
    await evidenceScreenshot(page, '04-force-dark-no-appearance-toggle', {
      target: helpCenterHeading,
    });

    // #1358 — article chrome (sidebar + doc) under shop tokens.
    await page.goto(`${docsServer.baseUrl}/product/how-to/get-started/`);
    const startHereHeading = page.getByRole('heading', { name: /get started/i }).first();
    await expect(startHereHeading).toBeVisible();
    await expect(page.locator('.VPSidebar')).toBeVisible();
    await evidencePause(page, 600);
    await evidenceScreenshot(page, '05-article-chrome-mission-control', {
      target: startHereHeading,
    });
  });

  test('walkthroughs open the correct article, screenshots and video', async ({ page }) => {
    test.setTimeout(240_000);
    for (const [device, width, expected] of [['Mobile', 390, 24], ['Desktop', 1366, 26]] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(docsServer.baseUrl);
      await page.waitForFunction(() => Boolean((document.querySelector('#app') as Element & { __vue_app__?: unknown })?.__vue_app__));
      await page.getByRole('button', { name: device, exact: true }).click();
      const links = page.locator('.guide-list a');
      await expect(links).toHaveCount(expected);
      for (const href of await links.evaluateAll(items => items.map(item => item.getAttribute('href')))) {
        if (!href) throw new Error('Missing walkthrough destination');
        await page.goto(docsServer.baseUrl + href);
        const hash = new URL(page.url()).hash;
        const player = page.locator(hash).locator('xpath=ancestor-or-self::section[1]');
        await expect(player.locator('.eyebrow').first()).toContainText(device);
        await expect(player.locator('img')).toHaveAttribute('src', '/walkthroughs/' + hash.slice(7) + '/01.png');
        await expect(player).toBeVisible();
        await expect(player.locator('video')).toHaveCount(0);
        const next = player.getByRole('button', { name: 'Next' });
        const steps = await player.locator('li').count();
        expect(steps).toBeGreaterThan(1);
        for (let i = 0; i < steps; i++) {
          const image = player.locator('img');
          await image.scrollIntoViewIfNeeded();
          await expect(image).toHaveAttribute('src', new RegExp('/0' + (i + 1) + '[.]png$'));
          await expect.poll(() => image.evaluate(el => el instanceof HTMLImageElement ? el.naturalWidth : 0)).toBeGreaterThan(0);
          if (i + 1 < steps) await next.click();
        }
        await expect(next).toBeDisabled();
        await player.getByRole('button', { name: /Video/ }).click();
        await expect.poll(() => player.locator('video').evaluate(el => el instanceof HTMLVideoElement ? el.duration : 0)).toBeGreaterThan(0);
        if (await player.getByRole('group', { name: 'Guide device' }).count()) {
          const other = device === 'Desktop' ? 'Mobile' : 'Desktop';
          await player.getByRole('button', { name: other, exact: true }).click();
          await expect(player.locator('video')).toHaveCount(0);
          await expect(player.locator('.eyebrow').first()).toContainText(other);
          await expect(player.locator('img')).toHaveAttribute('src', /[/]01[.]png$/);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      }
    }
  });
});
