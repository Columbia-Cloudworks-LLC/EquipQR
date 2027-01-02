import { test, expect } from '@playwright/test';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test.use({ storageState: { cookies: [], origins: [] }, reducedMotion: 'reduce' });

test('a visitor can try a repair and find the matching work order guide @pr-evidence', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^(Reject|Essential Only)$/ }).click();
  await page.evaluate(() => document.fonts.ready);
  const how = page.getByRole('link', { name: 'Try a sample repair', exact: true }).first();
  await evidenceScreenshot(page, '01-home', { target: how });
  await evidencePause(page, 950);

  await how.click();
  await page.getByRole('button', { name: 'Open sample ticket' }).click();
  await page.getByLabel('Labor (hours)').selectOption('2.5');
  await page.getByLabel('Hoses used').selectOption('3');
  const log = page.getByRole('button', { name: 'Log labor and parts' });
  await expect(log).toBeInViewport({ ratio: 1 });
  await evidenceScreenshot(page, '02-sample-repair');
  await evidencePause(page, 1200);

  await log.click();
  await expect(page.getByText('Qty 3')).toBeVisible();
  await expect(page.getByText('2.5 hr')).toBeVisible();
  await evidencePause(page, 1000);

  await page.goto('/#features');
  const guides = page.getByRole('navigation', { name: 'Feature guides' });
  await expect(guides.getByRole('link')).toHaveCount(11);
  const workOrders = guides.getByRole('link', { name: 'Work Orders', exact: true });
  await expect(workOrders).toBeInViewport({ ratio: 1 });
  await evidenceScreenshot(page, '03-shop-tools');
  await evidencePause(page, 1200);

  await workOrders.click();
  await page.getByRole('link', { name: 'See steps', exact: true }).first().click();
  const steps = page.locator('#steps');
  await expect(steps).toBeInViewport();
  await evidenceScreenshot(page, '04-work-order-steps');
  await evidencePause(page, 1300);
});
