import { test, expect } from '../user/fixtures/equipqr-test';
import { pinContextToOrg } from '../user/shared/auth-helpers';
import { authStatePath, metroOrgId, seedWorkOrders } from '../user/shared/seed-data';
import { evidenceScreenshot } from './shared/evidence-helpers';

test.use({ storageState: authStatePath('metroOwner') });

// Start with Metro's assigned skid steer inspection completed by its
// technician, and with no office decision. No invoice or email is created.
test('find a completed repair even when the list shows only assigned jobs @pr-evidence', async ({
  page, context, baseURL, gotoDashboard, assertHealthyShell,
}) => {
  const host = new URL(baseURL ?? 'http://localhost:8080').hostname;
  test.skip(!['localhost', '127.0.0.1'].includes(host), 'Only the isolated seed shop');
  await pinContextToOrg(context, metroOrgId);
  await gotoDashboard('/dashboard/work-orders?view=list&status=assigned');
  const queue = page.getByRole('region', { name: 'Completed work' });
  const review = queue.getByRole('button', { name: 'Review completed work' });
  await expect(review).toBeVisible();
  await expect(queue).toContainText('awaiting invoice delivery');
  await evidenceScreenshot(page, '01-office', { target: review });
  await review.click();
  const job = queue.getByRole('link', { name: seedWorkOrders.assigned.title });
  await expect(queue.getByRole('link').first()).toBeVisible();
  if (!await job.count()) {
    await queue.getByRole('button', { name: 'Next billing page' }).click();
  }
  await expect(job).toContainText('Needs review');
  await expect(job).toContainText('Invoice needed');
  await evidenceScreenshot(page, '02-completed', { target: job });
  await job.click();
  const office = page.getByRole('region', { name: 'Office review' });
  const pending = office.getByRole('radio', { name: /Invoice still needed/ });
  await expect(pending).toBeVisible();
  await pending.check();
  const save = office.getByRole('button', { name: 'Save review' });
  await expect(save).toBeEnabled();
  await evidenceScreenshot(page, '03-review', { target: save });
  await office.getByRole('radio', { name: 'Invoice sent manually' }).check();
  await expect(save).toBeDisabled();
  await evidenceScreenshot(page, '04-reference', { target: office.getByLabel(/Invoice reference/) });
  await page.goBack();
  await expect(job).toContainText('Needs review');
  expect(new URL(page.url()).searchParams.get('status')).toBe('assigned');
  await assertHealthyShell();
});
