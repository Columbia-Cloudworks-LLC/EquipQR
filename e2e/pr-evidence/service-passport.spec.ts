import { test, expect } from '../user/fixtures/equipqr-test';
import { seedEquipment } from '../user/shared/seed-data';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test.describe('Service passport @pr-evidence', () => {
  test('sets a future release and keeps custody when pickup is delayed', async ({ page, gotoDashboard }) => {
    const base = new URL(process.env.PR_EVIDENCE_BASE_URL ?? 'http://localhost:8080');
    test.skip(!['localhost', '127.0.0.1'].includes(base.hostname), 'Local demo equipment only');
    await gotoDashboard('/dashboard/equipment/' + seedEquipment.cat320.id);
    await page.getByRole('button', { name: 'Release tag' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/Release time/).fill('2099-12-18T17:00');
    const customer = dialog.getByLabel(/customer authorized/);
    if (await customer.count()) await customer.check();
    await dialog.getByLabel(/I have permission/).check();
    await evidencePause(page, 550);
    await evidenceScreenshot(page, '01-release', { target: dialog });
    await dialog.getByRole('button', { name: 'Schedule release' }).click();
    const panel = page.getByRole('region', { name: 'QR tag and history' });
    await expect(panel.getByText(/Release scheduled for/)).toBeVisible();
    try {
      await evidencePause(page, 650);
      await evidenceScreenshot(page, '02-scheduled', { target: panel });
      await panel.getByRole('button', { name: 'Reschedule' }).click();
      await dialog.getByLabel(/Release time/).fill('2099-12-20T15:00');
      await dialog.getByLabel(/I have permission/).check();
      if (await customer.count()) await customer.check();
      await dialog.getByRole('button', { name: 'Save new time' }).click();
      await expect(panel.getByText(/12\/20\/2099/)).toBeVisible();
      await evidencePause(page, 650);
    } finally {
      if (await dialog.isVisible()) await page.keyboard.press('Escape');
      await panel.getByRole('button', { name: 'Cancel release' }).click();
      await evidencePause(page, 550);
      await evidenceScreenshot(page, '03-cancel', { target: dialog });
      await dialog.getByRole('button', { name: 'Cancel release' }).click();
      await expect(page.getByRole('button', { name: 'Release tag' })).toBeVisible();
    }
  });
});
