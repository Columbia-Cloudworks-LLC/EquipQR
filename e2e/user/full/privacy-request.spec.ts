import { test, expect } from '../fixtures/equipqr-test';
import { waitForTurnstileTestToken } from '../shared/turnstile-helpers';

test.describe('privacy request intake @full', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('shows validation errors for empty submit', async ({ page }) => {
    await page.goto('/privacy-request');
    await expect(page.getByRole('heading', { name: /privacy request/i })).toBeVisible({
      timeout: 30_000,
    });

    const submit = page.getByRole('button', { name: /submit request/i });
    await expect(submit).toBeDisabled();
  });

  test('submits privacy request and shows success state', async ({ page }) => {
    await page.goto('/privacy-request');

    await page.getByLabel(/full name/i).fill('E2E Privacy User');
    await page.getByLabel(/^email/i).fill(`e2e-privacy-${Date.now()}@example.com`);
    await page.getByRole('combobox').click();
    await page.getByRole('option', { name: /access my data/i }).click();
    await page.getByLabel(/additional details/i).fill('Playwright automated privacy request');

    const captchaState = await waitForTurnstileTestToken(page);
    test.skip(captchaState === 'manual', 'Real Turnstile sitekey configured; submit requires manual captcha.');

    await page.getByRole('button', { name: /submit request/i }).click();

    const confirmation = page.getByRole('status').filter({ hasText: /we received your request/i });
    await expect(confirmation).toBeFocused({ timeout: 60_000 });
    await expect(confirmation).toBeInViewport();
    await expect(confirmation).toContainText('reviews requests manually');
    await page.getByRole('button', { name: /submit another request/i }).click();
    await expect(page.getByLabel(/full name/i)).toBeFocused();
  });
});
