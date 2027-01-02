import { test, expect } from '../user/fixtures/equipqr-test';
import { apexOrgId, seedEquipment, seedWorkOrders } from '../user/shared/seed-data';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test.describe('Daily maintenance @pr-evidence', () => {
  test('reviews timed labor, checks related work and configures a second PM limit', async ({ page, gotoDashboard }) => {
    const base = new URL(process.env.PR_EVIDENCE_BASE_URL ?? 'http://localhost:8080');
    test.skip(!['localhost', '127.0.0.1'].includes(base.hostname), 'Local demo equipment only');
    await gotoDashboard('/dashboard/work-orders/' + seedWorkOrders.oilChange.id);
    const timer = page.getByRole('region', { name: 'Labor timer' });
    const dialog = page.getByRole('dialog');
    await timer.getByRole('button', { name: 'Start timer' }).click();
    await evidencePause(page, 1350);
    await timer.getByRole('button', { name: 'Pause timer' }).click();
    await expect(timer.getByRole('button', { name: 'Resume timer' })).toBeVisible();
    await evidenceScreenshot(page, '01-paused', { target: timer });
    await timer.getByRole('button', { name: 'Resume timer' }).click();
    await evidencePause(page, 1200);
    await timer.getByRole('button', { name: 'Log labor' }).click();
    await dialog.getByLabel('Hours', { exact: true }).fill('1.25');
    await dialog.getByLabel('Hourly rate (USD)').fill('96');
    await evidencePause(page, 650);
    await evidenceScreenshot(page, '02-hours', { target: dialog });
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await timer.getByRole('button', { name: 'Log labor' }).click();
    await expect(dialog.getByLabel('Hours', { exact: true })).toHaveValue('1.25');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await timer.getByRole('button', { name: 'Discard', exact: true }).click();
    await timer.getByRole('button', { name: 'Discard time' }).click();
    await expect(timer.getByRole('button', { name: 'Start timer' })).toBeVisible();

    await page.goto('/qr/equipment/' + seedEquipment.cat320.id + '?org=' + apexOrgId);
    const openWork = page.getByTestId('qr-open-work-orders');
    await expect(openWork.getByText(seedWorkOrders.oilChange.title)).toBeVisible();
    await evidencePause(page, 700);
    await evidenceScreenshot(page, '03-repairs', { target: openWork });
    await gotoDashboard('/dashboard/equipment/' + seedEquipment.cat320.id);
    const panel = page.getByRole('region', { name: 'Automatic PM drafts' });
    await panel.getByRole('button', { name: /Set up drafts|Edit automation/ }).click();
    await dialog.getByLabel(/Also due after/).fill('90');
    await evidencePause(page, 800);
    await evidenceScreenshot(page, '04-limits', { target: dialog });
    await dialog.getByRole('button', { name: 'Cancel' }).click();
  });
});
