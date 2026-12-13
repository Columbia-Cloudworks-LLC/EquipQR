import { test, expect } from '@playwright/test';
import { evidenceScreenshot } from './shared/evidence-helpers';

test.use({ storageState: { cookies: [], origins: [] } });

test('shop walkthrough and product images lead to signup @pr-evidence', async ({ page }) => {
  const failures: string[] = [];
  page.on('response', response => {
    if (response.url().includes('/images/landing/') && response.status() >= 400) {
      failures.push(response.url());
    }
  });
  await page.goto('/');
  const hero = page.getByRole('region', { name: /ditch the paper work orders/i });
  await expect(hero).toBeVisible();
  const reject = page.getByRole('button', { name: /^(reject|essential only)$/i });
  if (await reject.isVisible()) await reject.click();
  await hero.getByRole('button', { name: 'View app screens' }).click();
  const dialog = page.getByRole('dialog');
  const images = dialog.getByRole('img');
  await expect(images).toHaveCount(2);
  await expect.poll(() => images.evaluateAll(nodes =>
    nodes.every(img => img instanceof HTMLImageElement && img.naturalWidth > 0)
  )).toBe(true);
  await evidenceScreenshot(page, '01-product-screens', { target: dialog });
  await page.keyboard.press('Escape');
  await hero.getByRole('link', { name: /see how it works/i }).click();
  await page.getByRole('button', { name: /scan sample tag/i }).click();
  await page.getByLabel('Labor (hours)').selectOption('2');
  await page.getByLabel('Hoses used').selectOption('3');
  await page.getByRole('button', { name: /log labor and parts/i }).click();
  await expect(page.getByText('Qty 3')).toBeVisible();
  await expect(page.getByText('2 hr', { exact: true })).toBeVisible();
  await evidenceScreenshot(page, '02-repair-walkthrough', { target: page.locator('#how-it-works') });
  await page.goto('/solutions/repair-shops');
  await page.getByRole('main').getByRole('link', { name: /start free/i }).first().click();
  await expect(page).toHaveURL(/\/auth\?tab=signup/);
  await expect(page.getByRole('button', { name: 'Sign up with email', exact: true })).toBeVisible();
  await page.goto('/features/inventory');
  const workbench = page.getByRole('img', { name: /sockets, a ratchet/i });
  await workbench.scrollIntoViewIfNeeded();
  await expect(workbench).toBeVisible();
  await expect(page.locator('img[src*="inventory-list-2026-04.webp"]').first()).toBeVisible();
  await page.getByRole('link', { name: 'Add the first parts', exact: true }).last().click();
  await expect(page).toHaveURL(/\/auth\?tab=signup/);
  expect(failures).toEqual([]);
});
