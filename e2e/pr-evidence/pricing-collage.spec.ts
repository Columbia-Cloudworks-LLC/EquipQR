import { test, expect } from '../user/fixtures/equipqr-test';
import { evidenceScreenshot } from './shared/evidence-helpers';

test.use({ storageState: { cookies: [], origins: [] } });

for (const width of [390, 1280]) {
  test('self-service pricing at ' + width + 'px @pr-evidence', async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/#pricing', { waitUntil: 'domcontentloaded' });
    const section = page.locator('#pricing');
    await expect(section).toBeVisible();
    const reject = page.getByRole('button', { name: /^(reject|essential only)$/i });
    if (await reject.isVisible()) await reject.click();
    await expect(section).toContainText('$0 / month');
    await expect(section).toContainText('Cancel anytime');
    await expect(section.locator('img')).toHaveCount(0);
    await expect.poll(() => section.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await evidenceScreenshot(page, 'pricing-' + width, { target: section });
    await section.getByRole('link', { name: /pricing and terms/i }).click();
    await expect(page).toHaveURL(/\/pricing$/);
    await expect(section.getByRole('link', { name: /start free/i })).toHaveAttribute('href', '/auth?tab=signup');
  });
}
