import { test, expect } from '../fixtures/equipqr-test';
import { pinContextToApex } from '../shared/auth-helpers';
import { seedDsr } from '../shared/seed-data';

test.describe('DSR case detail @full', () => {
  test('opens a case from the queue and keeps the details within a narrow screen', async ({ context, gotoDashboard, page, assertHealthyShell }) => {
    await pinContextToApex(context);
    await gotoDashboard('/dsr');
    await assertHealthyShell();
    const casePath = `/dashboard/dsr/${seedDsr.processingCase.id}`;
    const request = page.locator(`a[href="${casePath}"]`);
    await expect(request).toBeVisible({ timeout: 60_000 });
    await request.click();
    await expect(page.getByRole('heading', { name: 'Case Details' })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText('Status: processing', { exact: true }).first()).toBeVisible();
    await assertHealthyShell();

    await page.setViewportSize({ width: 320, height: 844 });
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { name: 'Timeline' })).toBeVisible();
    await expect.poll(() => main.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  });
});
