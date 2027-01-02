import { test, expect } from '../user/fixtures/equipqr-test';
import { pinContextToOrg } from '../user/shared/auth-helpers';
import { authStatePath, metroOrgId } from '../user/shared/seed-data';
import { evidenceScreenshot } from './shared/evidence-helpers';

test.use({ storageState: authStatePath('metroOwner') });

// In the isolated shop, complete Boom Lift Annual Certification and record
// Invoice sent manually in Office review. Leave the first payment check open.
test('find a delivered invoice and prepare a private payment check @pr-evidence', async ({
  page, context, baseURL, gotoDashboard, assertHealthyShell,
}) => {
  const host = new URL(baseURL ?? 'http://localhost:8080').hostname;
  test.skip(!['localhost', '127.0.0.1'].includes(host), 'Only the isolated seed shop');
  await pinContextToOrg(context, metroOrgId);
  await gotoDashboard('/dashboard/work-orders?view=list&status=assigned');
  const region = page.getByRole('region', { name: 'Payment follow-up' });
  const review = region.getByRole('button', { name: 'Review payments' });
  await expect(review).toBeVisible();
  await evidenceScreenshot(page, '01-payments', { target: review });
  await review.click();
  const job = region.getByRole('link', { name: 'Boom Lift Annual Certification' });
  await expect(region.getByRole('link').first()).toBeVisible();
  if (!await job.count()) {
    await region.getByRole('button', { name: 'Next payment page' }).click();
  }
  await expect(job).toContainText('Check now');
  await expect(job).toContainText('Sent manually');
  await evidenceScreenshot(page, '02-invoice', { target: job });
  const listPage = new URL(page.url()).searchParams.get('payments');
  await job.click();
  const schedule = region.getByRole('button', { name: 'Set next check' });
  await expect(schedule).toBeVisible();
  await evidenceScreenshot(page, '03-actions', { target: schedule });
  await schedule.click();
  await expect(region.getByRole('button', { name: 'Save check' })).toBeDisabled();
  await evidenceScreenshot(page, '04-private', { target: region.getByLabel('Private note') });
  await region.getByRole('button', { name: 'Cancel', exact: true }).click();
  await region.getByRole('button', { name: 'Confirm payment', exact: true }).click();
  await expect(region.getByRole('button', { name: 'Save payment confirmation' })).toBeDisabled();
  await evidenceScreenshot(page, '05-reference', { target: region.getByLabel('Payment reference') });
  await page.goBack();
  await expect(job).toContainText('Check now');
  const params = new URL(page.url()).searchParams;
  expect(params.get('status')).toBe('assigned');
  expect(params.get('payments')).toBe(listPage);
  await assertHealthyShell();
});
