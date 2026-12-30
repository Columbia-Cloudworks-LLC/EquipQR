import { test, expect, type Page } from '../user/fixtures/equipqr-test';
import { pinContextToApex } from '../user/shared/auth-helpers';
import { authStatePath } from '../user/shared/seed-data';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

async function openEquipment(page: Page) {
  await pinContextToApex(page.context());
  await page.goto('/dashboard/equipment');
  await expect(page.getByRole('button', { name: /show qr code for/i }).first()).toBeAttached();
  const phone = await page.getByRole('navigation', { name: 'Bottom navigation' }).isVisible();
  const primary = page.getByRole('navigation', { name: phone ? 'Bottom navigation' : 'Sidebar' });
  const customize = page.getByRole('button', { name: phone ? 'Customize navigation' : 'Customize sidebar' });
  await evidencePause(page, 800);
  return { phone, primary, customize };
}

test('owner previews and saves a device order @pr-evidence', async ({ page }) => {
  const { phone, primary, customize } = await openEquipment(page);
  await expect(primary.getByRole('link', { name: 'Parts' })).toBeVisible();
  await evidenceScreenshot(page, '01-owner-equipment');

  if (phone) {
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await expect(page.getByRole('navigation', { name: 'More destinations' }).getByRole('link'))
      .toHaveText(['Teams', 'Reports']);
  } else {
    await primary.getByRole('button', { name: 'Forms & checklists' }).click();
  }
  await evidencePause(page, 800);
  await evidenceScreenshot(page, '02-owner-navigation', { target: customize });
  await customize.click();

  const editor = page.getByRole('dialog');
  const up = editor.getByRole('button', { name: 'Move Parts up' });
  await expect(up).toBeEnabled();
  await evidencePause(page, 900);
  for (let step = 0; step < 3; step++) {
    await up.click();
    await evidencePause(page, 550);
  }
  await expect(up).toBeDisabled();
  await evidenceScreenshot(page, '03-owner-preview');
  await evidencePause(page, 750);
  await editor.getByRole('button', { name: 'Save order' }).click();
  await expect(primary.getByRole('link').first()).toHaveText('Parts');
  if (phone) await expect(primary.getByRole('link').nth(2)).toHaveText('Scan');
  const message = page.getByText('Order saved on this device', { exact: true });
  await expect(message).toBeVisible();
  await evidencePause(page, 900);
  const toast = await page.locator('[data-sonner-toast]').filter({ has: message }).boundingBox();
  const footer = await (phone ? primary : page.locator('.device-shell footer')).boundingBox();
  if (!toast || !footer) throw new Error('Saved order and navigation must both be visible');
  expect(toast.y + toast.height).toBeLessThanOrEqual(footer.y);
  await evidenceScreenshot(page, '04-owner-saved');
  await evidencePause(page, 900);
});

test.describe('technician navigation @pr-evidence', () => {
  test.use({ storageState: authStatePath('technician') });

  test('Teams replaces Parts when the technician lacks Parts access', async ({ page }) => {
    const { phone, primary, customize } = await openEquipment(page);
    await expect(primary.getByRole('link').last()).toHaveText('Teams');
    if (phone) {
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      await expect(page.locator('#workspace-menu').getByRole('link')).toHaveText(['Settings']);
    }
    await evidenceScreenshot(page, '05-technician-navigation', { target: customize });
    await customize.click();
    const editor = page.getByRole('dialog');
    await editor.getByRole('button', { name: 'Move Work orders up' }).click();
    await expect(editor.getByRole('button', { name: 'Move Work orders up' })).toBeDisabled();
    await evidencePause(page, 700);
    await evidenceScreenshot(page, '06-technician-preview');
  });
});
