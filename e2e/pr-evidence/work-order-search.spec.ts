import { test, expect } from '../user/fixtures/equipqr-test';
import { pinContextToApex } from '../user/shared/auth-helpers';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test('work order search before an offline download finishes @pr-evidence', async ({
  page, context, gotoDashboard,
}) => {
  await pinContextToApex(context);
  // Delay the bulk download but allow the smaller interactive list requests.
  let releaseDownload: () => void = () => {};
  const download = new Promise<void>(resolve => { releaseDownload = resolve; });
  await page.route('**/rest/v1/work_orders?*', async route => {
    if (new URL(route.request().url()).searchParams.get('limit') === '200') {
      await download;
    }
    await route.fallback();
  });

  try {
    await gotoDashboard('/dashboard/work-orders');
    const search = page.getByRole('textbox', { name: 'Search work orders' });
    const match = page.getByRole('heading', { name: /Replace Hydraulic Filter/i }).first();
    await expect(search).toBeVisible();
    await search.pressSequentially('Hydraulic', { delay: 100 });
    await expect(match).toBeVisible();
    await expect(page.getByText('Updating work orders…')).toHaveCount(0);
    await evidencePause(page, 650);
    await evidenceScreenshot(page, '01-online-search', { target: search });

    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await search.fill('Crane inspection');
    await expect(match).toBeHidden();
    await expect(page.getByText(/No matches in available offline records/)).toBeVisible();
    await evidencePause(page, 1000);
    await evidenceScreenshot(page, '02-offline-no-match', { target: search });

    await search.fill('Hydraulic');
    await expect(match).toBeVisible();
    await expect(page.getByText(/Showing available work orders/)).toBeVisible();
    await evidencePause(page, 900);
    await evidenceScreenshot(page, '03-offline-match', { target: search });
  } finally {
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    releaseDownload();
  }
  await expect(page.getByText(/Showing available work orders/)).toHaveCount(0);
  await evidencePause(page, 600);
});
