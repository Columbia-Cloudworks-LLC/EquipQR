import { test, expect } from '../user/fixtures/equipqr-test';
import { evidenceScreenshot } from './shared/evidence-helpers';

test.use({ storageState: { cookies: [], origins: [] } });

test('the landing hero stays in place during a cold load @pr-evidence', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const hero = page.getByRole('region', { name: /ditch the paper work orders/i });
  await expect(hero).toBeVisible({ timeout: 30_000 });
  await expect(hero.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(hero.getByRole('img')).toHaveAttribute('fetchpriority', 'high');
  await expect(hero.getByRole('tablist')).toHaveCount(0);
  await evidenceScreenshot(page, '01-landing-hero-cold-load', { target: hero });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(hero).toBeVisible();
  await expect(page.getByTestId('static-hero-composite')).toHaveCount(0);
  await evidenceScreenshot(page, '02-landing-hero-reduced-motion', { target: hero });
});
