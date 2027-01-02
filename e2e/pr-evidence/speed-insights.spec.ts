import { test, expect } from '@playwright/test';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

// Anonymous visitor. No account data or provider requests are needed for this flow.
test.use({ storageState: { cookies: [], origins: [] }, serviceWorkers: 'block' });

test('decline analytics and review the page performance disclosure @pr-evidence', async ({ page }) => {
  const scripts: string[] = [];
  await page.route('**/_vercel/speed-insights/**', async (route) => {
    scripts.push(route.request().url());
    await route.abort();
  });
  await page.goto('/privacy-policy#cookies', { waitUntil: 'domcontentloaded' });
  const notice = page.getByRole('region', { name: /cookie consent/i });
  const decline = notice.getByRole('button', { name: /^(reject|essential only)$/i });
  await expect(decline).toBeVisible();
  await evidencePause(page, 500);
  await evidenceScreenshot(page, '01-storage-choice', { target: decline });
  await decline.click();
  await expect(notice).toHaveCount(0);

  const heading = page.getByRole('heading', { name: 'Page Performance', exact: true });
  await expect(heading).toBeVisible();
  await heading.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  await expect(page.getByText(/25% sample of eligible app pages/)).toBeInViewport();
  await evidencePause(page, 800);
  await evidenceScreenshot(page, '02-page-performance', { target: heading });
  await evidencePause(page, 800);
  expect(scripts).toEqual([]);
});
