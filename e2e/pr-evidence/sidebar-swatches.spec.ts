import { test, expect } from '../user/fixtures/equipqr-test';
import { pinContextToApex } from '../user/shared/auth-helpers';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test('personal sidebar color survives reload @pr-evidence', async ({ page, context, gotoDashboard }) => {
  await pinContextToApex(context);
  await gotoDashboard('/dashboard/settings');
  const picker = page.getByRole('group', { name: 'Sidebar color' });
  const header = page.locator('.settings-nav a[aria-current="page"]:visible');
  await expect(picker).toBeVisible();
  const previous = await picker.locator('input:checked').inputValue();
  const select = async (id: string) => {
    const radio = picker.locator('input[value="' + id + '"]');
    if (await radio.isChecked()) return;
    await radio.locator('..').click();
    await expect(picker).toHaveAttribute('aria-busy', 'false');
    await expect(radio).toBeChecked();
  };
  try {
    await select('yellow');
    await expect(header).toHaveCSS('background-color', 'rgb(255, 191, 25)');
    await evidenceScreenshot(page, '01-equipment-yellow', { target: picker });
    await evidencePause(page, 800);
    await select('blue');
    await expect(header).toHaveCSS('background-color', 'rgb(59, 130, 246)');
    await evidencePause(page, 800);
    await page.reload();
    await expect(header).toHaveCSS('background-color', 'rgb(59, 130, 246)');
    await expect(picker.getByRole('radio', { name: 'Industrial Blue' })).toBeChecked();
    await evidenceScreenshot(page, '02-blue-after-reload', { target: picker });
    await evidencePause(page, 900);
  } finally {
    await select(previous);
  }
});
