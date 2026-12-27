import { expect, test } from '@playwright/test';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test.use({ storageState: { cookies: [], origins: [] }, reducedMotion: 'reduce' });

// Run locally with CI's public Turnstile test key. No form is submitted.
test('verification fits the form on a narrow phone @pr-evidence', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  for (const [url, action] of [
    ['/auth/reset-password', 'password_reset'],
    ['/privacy-request', 'privacy_request'],
  ]) {
    await page.goto(url);
    if (action === 'password_reset') {
      await page.getByRole('button', { name: /^(Reject|Essential Only)$/ }).click();
    }
    const container = page.locator(`[data-turnstile-action="${action}"]`);
    // Measure the provider's host box without reaching inside its shadow tree.
    const frame = container.locator(':scope > div').first();
    await expect(frame).toBeVisible();
    await frame.scrollIntoViewIfNeeded();
    await expect.poll(() => container.evaluate(element => {
      const parent = element.getBoundingClientRect();
      const widget = element.firstElementChild?.getBoundingClientRect();
      return widget && widget.left >= parent.left && widget.right <= parent.right;
    })).toBe(true);
    await evidencePause(page, 1600);
    await evidenceScreenshot(page, action.replace('_', '-'), { target: frame });
    await evidencePause(page, 1200);
  }
});
