import { test, expect } from '../fixtures/equipqr-test';
import { waitForTurnstileTestToken } from '../shared/turnstile-helpers';

test.describe('signup success UX @full', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('shows check-email success view after signup submit', async ({ page }) => {
    const uniqueSuffix = Date.now();
    const uniqueEmail = `e2e-signup-${uniqueSuffix}@example.com`;
    const uniquePassword = `E2e-Signup-${uniqueSuffix}-Zx9!Qk7#mN`;

    await page.goto('/auth');
    await page.getByRole('button', { name: /create an account/i }).click();
    await page.getByRole('button', { name: /sign up with email/i }).click();

    await page.getByLabel(/^full name|^name/i).fill('E2E Signup User');
    await page.getByLabel(/^email/i).fill(uniqueEmail);
    await page.getByLabel(/^password/i).first().fill(uniquePassword);
    await page.getByLabel(/confirm password/i).fill(uniquePassword);
    await page.getByLabel(/organization name/i).fill(`E2E Org ${Date.now()}`);

    const terms = page.getByRole('checkbox', { name: /terms|privacy/i }).first();
    if (await terms.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await terms.check();
    }

    const captchaState = await waitForTurnstileTestToken(page);
    test.skip(captchaState === 'manual', 'Real Turnstile sitekey configured; signup requires manual captcha.');

    await page
      .getByRole('button', { name: /^Create Account & Organization$/i })
      .click();

    await expect(page.getByTestId('signup-success-page')).toBeVisible({ timeout: 90_000 });
    const success = page.getByTestId('signup-success-page');
    await expect(success.getByRole('heading', { name: 'Check your email', exact: true })).toBeVisible({
      timeout: 30_000,
    });
    await expect(success.getByText(uniqueEmail, { exact: true })).toBeVisible();
    await expect(success.getByRole('alert')).toContainText('Signup was accepted');
    await expect(success.getByRole('button', { name: 'I verified my email - sign in', exact: true })).toBeVisible();
    await expect(page.getByLabel(/^email/i)).toHaveCount(0);
  });
});
