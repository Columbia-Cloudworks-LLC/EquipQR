import { test, expect } from '../user/fixtures/equipqr-test';
import { newPersonaPage, pinContextToApex } from '../user/shared/auth-helpers';
import { apexOrgId, seedEquipment } from '../user/shared/seed-data';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test('a PM submission refreshes the open review and count together @pr-evidence', async ({
  page, browser, context, gotoDashboard, assertHealthyShell, baseURL,
}) => {
  const base = new URL(baseURL ?? 'http://localhost:8080');
  test.skip(!['localhost', '127.0.0.1'].includes(base.hostname), 'Local seeded equipment only');
  await pinContextToApex(context);
  const office = await newPersonaPage(browser, 'admin');
  try {
    const title = '[PM request] Service at 500 hours ' + Date.now().toString().slice(-5);
    await office.page.goto(new URL('/qr/equipment/' + seedEquipment.cat320.id + '?org=' + apexOrgId, base).href);
    await office.page.getByRole('button', { name: 'Report Issue / New WO' }).click();
    await office.page.locator('#qr-work-order-title').fill(title);
    await office.page.locator('#qr-work-order-description').fill('Check filters and fluids. Meter reads 498 hours.');

    await gotoDashboard('/dashboard/work-orders?view=list&team=all');
    await page.getByRole('button', { name: 'Review submitted' }).click();
    const list = page.getByRole('region', { name: 'Submitted requests' });
    await expect(list.getByText('Submitted', { exact: true }).first()).toBeVisible();
    const cue = page.getByRole('status').filter({ hasText: /submitted request/ });
    const initial = await cue.innerText();
    const total = Number.parseInt(initial, 10);
    const pm = Number(initial.match(/(\d+) PM/)?.[1] ?? '0');
    const url = page.url();
    await evidencePause(page, 900);
    await evidenceScreenshot(page, '01-open-review', { target: cue });

    // The owner stays on the same page. Both checks finish well before the one-minute poll.
    const start = Date.now();
    await office.page.getByRole('button', { name: 'Create Work Order', exact: true }).click();
    const incoming = list.getByText(title).first();
    await Promise.all([
      expect(cue).toHaveText((total + 1) + ' submitted requests · ' + (pm + 1) + ' PM', { timeout: 12_000 }),
      expect(incoming).toBeVisible({ timeout: 12_000 }),
    ]);
    console.log('Live count and row updated in ' + (Date.now() - start) + ' ms');
    expect(page.url()).toBe(url);
    await evidencePause(page, 750);
    await evidenceScreenshot(page, '02-live-pm-count', { target: cue });
    await evidenceScreenshot(page, '03-incoming-request', { target: incoming });
    await evidencePause(page, 1100);
    await assertHealthyShell();
  } finally {
    await office.context.close();
  }
});
