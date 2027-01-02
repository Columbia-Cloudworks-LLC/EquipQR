import { readFile } from 'node:fs/promises';
import { type BrowserContext, type Page } from '@playwright/test';
import { test, expect } from '../user/fixtures/equipqr-test';
import { seedWorkOrders } from '../user/shared/seed-data';
import { evidenceScreenshot, evidencePause } from './shared/evidence-helpers';

const MOBILE_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36';

test.use({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  userAgent: MOBILE_USER_AGENT,
});

test.describe('Full offline field flow @pr-evidence', () => {
  test('offline note and photo sync exactly once after reconnect', async ({
    gotoDashboard,
    assertHealthyShell,
    page,
    context,
  }) => {
    await gotoDashboard(`/dashboard/work-orders/${seedWorkOrders.oilChange.id}`);
    await assertHealthyShell();
    await expect(
      page.getByRole('heading', { name: new RegExp(seedWorkOrders.oilChange.title, 'i') }).first(),
    ).toBeVisible({ timeout: 60_000 });

    await evidencePause(page, 800);
    await evidenceScreenshot(page, '01-online-work-order-detail');

    await setOffline(context, page, true);

    await expect(
      page.getByText(/offline|saved locally|you are currently offline/i).first(),
    ).toBeVisible({ timeout: 15_000 });

    const stamp = Date.now();
    const noteText = `Offline field note ${stamp}`;
    const photoName = `field-${stamp}.png`;
    const [picker] = await Promise.all([
      page.waitForEvent('filechooser', { timeout: 15_000 }),
      page.getByRole('button', { name: /^photo$/i }).first().click(),
    ]);
    await picker.setFiles({
      name: photoName,
      mimeType: 'image/png',
      buffer: await readFile('public/images/brand/icons/EquipQR-Icon-Purple-Small.png'),
    });
    const editor = page.getByRole('textbox', { name: /note content/i });
    const form = page.locator('form').filter({ has: editor });
    await expect(form.getByRole('button', { name: 'Remove image' })).toBeVisible();
    await editor.fill(noteText);
    await evidenceScreenshot(page, '02-attachment-before-submit', { target: form });
    await form.getByRole('button', { name: /^add note$/i }).click();

    // A draft in the editor is not evidence of a queued or synced note.
    const note = page.getByText(noteText, { exact: true }).and(page.locator(':not(textarea)'));
    const pending = page.getByText(/1 item saved locally/i);
    await expect(pending).toBeVisible({ timeout: 15_000 });
    await expect(note).toBeVisible({ timeout: 15_000 });

    await evidencePause(page, 600);
    await evidenceScreenshot(page, '03-offline-note-queued');

    await setOffline(context, page, false);

    await expect(page.getByText(/^synced 1 offline item$/i)).toBeVisible({ timeout: 90_000 });
    await expect(pending).toHaveCount(0);
    await expect(page.getByText(/items? failed to sync/i)).toHaveCount(0);
    await page.reload();
    await expect(note).toBeVisible({ timeout: 30_000 });
    await expect(note).toHaveCount(1);
    const photo = page.getByAltText(photoName, { exact: true });
    await expect(photo).toHaveCount(1);
    await photo.scrollIntoViewIfNeeded();
    await expect.poll(() => photo.evaluate(image => image instanceof HTMLImageElement && image.naturalWidth > 0))
      .toBe(true);

    await evidencePause(page, 1200);
    await evidenceScreenshot(page, '04-online-after-reconnect-sync');
  });
});

async function setOffline(context: BrowserContext, page: Page, offline: boolean): Promise<void> {
  await context.setOffline(offline);
  await page.evaluate((isOffline) => {
    window.dispatchEvent(new Event(isOffline ? 'offline' : 'online'));
  }, offline);
}
