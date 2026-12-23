import { expect, type Page } from '@playwright/test';

/** Wait only for Cloudflare's official noninteractive test widget. */
export async function waitForTurnstileTestToken(page: Page): Promise<'absent' | 'solved' | 'manual'> {
  const widget = page.locator('[data-turnstile-action]').first();
  if (!await widget.count()) return 'absent';
  if (await widget.getAttribute('data-sitekey') !== '1x00000000000000000000AA') return 'manual';
  await expect.poll(() => page.evaluate(() => Boolean((window as Window & { turnstile?: { getResponse: () => string } }).turnstile?.getResponse())), {
    timeout: 20_000,
  }).toBe(true);
  return 'solved';
}
